import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { requireAuth, userId } from '../middleware/auth.js';
import { parse } from '../middleware/validate.js';
import { Auction } from '../models/Auction.js';
import { AutoBid } from '../models/AutoBid.js';
import { Bid } from '../models/Bid.js';
import { Payment } from '../models/Payment.js';
import { User } from '../models/User.js';
import { Watch } from '../models/Watch.js';
import { cardsByIds } from '../services/auction.service.js';
import { presentAuctionCard, presentUser, type AuctionDocLike } from '../services/presenters.js';

const router = Router();
router.use(requireAuth);

router.patch('/profile', async (req, res) => {
  const body = parse(
    z.object({ name: z.string().trim().min(2).max(60).optional(), city: z.string().trim().max(60).optional(), bio: z.string().trim().max(400).optional() }),
    req.body,
  );
  const user = await User.findByIdAndUpdate(userId(req), { $set: body }, { new: true }).lean();
  res.json({ user: user ? presentUser(user) : null });
});

/** Buyer view: every auction the user has bid on, with their own top bid and status. */
router.get('/bids', async (req, res) => {
  const me = new Types.ObjectId(userId(req));
  const rows = await Bid.aggregate<{ _id: Types.ObjectId; myTopBid: number; myBidCount: number; lastBidAt: Date }>([
    { $match: { bidder: me } },
    { $group: { _id: '$auction', myTopBid: { $max: '$amount' }, myBidCount: { $sum: 1 }, lastBidAt: { $max: '$createdAt' } } },
    { $sort: { lastBidAt: -1 } },
    { $limit: 200 },
  ]);
  const cards = await cardsByIds(rows.map((r) => r._id));
  const autos = await AutoBid.find({ user: me, auction: { $in: rows.map((r) => r._id) } }, { auction: 1, maxAmount: 1, active: 1 }).lean();
  const autoBy = new Map(autos.map((a) => [String(a.auction), a]));
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  const winners = await Auction.find({ _id: { $in: rows.map((r) => r._id) } }, { winner: 1 }).lean();
  const winnerBy = new Map(winners.map((w) => [String(w._id), w.winner ? String(w.winner) : null]));
  const items = cards.map((c) => {
    const r = byId.get(c.id);
    const auto = autoBy.get(c.id);
    return {
      auction: c,
      myTopBid: r?.myTopBid ?? 0,
      myBidCount: r?.myBidCount ?? 0,
      isLeader: c.leader?.id === String(me),
      isWinner: winnerBy.get(c.id) === String(me),
      myAutoBid: auto ? { maxAmount: auto.maxAmount, active: auto.active } : null,
    };
  });
  res.json({ items });
});

router.get('/won', async (req, res) => {
  const me = userId(req);
  const docs = await Auction.find({ winner: me, status: { $in: ['ended', 'sold'] } })
    .sort({ closedAt: -1 })
    .populate([{ path: 'category', select: 'name slug' }, { path: 'seller', select: 'name' }, { path: 'leader', select: 'name' }])
    .lean<AuctionDocLike[]>();
  res.json({
    items: docs.map((d) => ({ auction: presentAuctionCard(d), finalPrice: d.finalPrice, paymentStatus: d.paymentStatus, closedAt: d.closedAt?.toISOString() ?? null })),
  });
});

router.get('/watchlist', async (req, res) => {
  const watches = await Watch.find({ user: userId(req) }).sort({ createdAt: -1 }).limit(200).lean();
  res.json({ items: await cardsByIds(watches.map((w) => w.auction)) });
});

router.get('/watchlist/ids', async (req, res) => {
  const watches = await Watch.find({ user: userId(req) }, { auction: 1 }).lean();
  res.json({ ids: watches.map((w) => String(w.auction)) });
});

/** Seller view: listings with counts by status. */
router.get('/listings', async (req, res) => {
  const docs = await Auction.find({ seller: userId(req) })
    .sort({ createdAt: -1 })
    .limit(200)
    .populate([{ path: 'category', select: 'name slug' }, { path: 'seller', select: 'name' }, { path: 'leader', select: 'name' }])
    .lean<AuctionDocLike[]>();
  res.json({
    items: docs.map((d) => ({ ...presentAuctionCard(d), rawStatus: d.status, paymentStatus: d.paymentStatus, finalPrice: d.finalPrice, reservePrice: d.reservePrice })),
  });
});

/** Seller analytics, computed from real payments and bids. */
router.get('/seller-stats', async (req, res) => {
  const me = new Types.ObjectId(userId(req));
  const days = parse(z.object({ days: z.coerce.number().int().min(7).max(90).default(30) }), req.query).days;
  const since = new Date(Date.now() - days * 86_400_000);
  const myAuctionIds = (await Auction.find({ seller: me }, { _id: 1 }).lean()).map((a) => a._id);
  const [revenueByDay, bidsByDay, totals, statusCounts] = await Promise.all([
    Payment.aggregate<{ _id: string; revenue: number; count: number }>([
      { $match: { seller: me, status: 'paid', paidAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt', timezone: 'Asia/Kolkata' } }, revenue: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Bid.aggregate<{ _id: string; bids: number }>([
      { $match: { auction: { $in: myAuctionIds }, createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } }, bids: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Payment.aggregate<{ _id: null; revenue: number; count: number }>([
      { $match: { seller: me, status: 'paid' } },
      { $group: { _id: null, revenue: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Auction.aggregate<{ _id: string; count: number }>([{ $match: { seller: me } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  const pending = await Auction.aggregate<{ _id: null; amount: number }>([
    { $match: { seller: me, status: 'ended', paymentStatus: 'pending' } },
    { $group: { _id: null, amount: { $sum: '$finalPrice' } } },
  ]);
  // Fill every day so the chart has a continuous x-axis.
  const series: { date: string; revenue: number; bids: number }[] = [];
  const rev = new Map(revenueByDay.map((r) => [r._id, r.revenue]));
  const bid = new Map(bidsByDay.map((r) => [r._id, r.bids]));
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 86_400_000);
    const key = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    series.push({ date: key, revenue: rev.get(key) ?? 0, bids: bid.get(key) ?? 0 });
  }
  res.json({
    days,
    series,
    totals: {
      revenue: totals[0]?.revenue ?? 0,
      paidOrders: totals[0]?.count ?? 0,
      pendingRevenue: pending[0]?.amount ?? 0,
      bidsInPeriod: bidsByDay.reduce((s, r) => s + r.bids, 0),
    },
    statusCounts: Object.fromEntries(statusCounts.map((s) => [s._id, s.count])),
  });
});

export default router;
