import { Router } from 'express';
import { Types, type FilterQuery } from 'mongoose';
import { z } from 'zod';
import { requireAuth, requireRole, userId } from '../middleware/auth.js';
import { idParam, parse } from '../middleware/validate.js';
import { AUCTION_STATUSES, Auction, type IAuction } from '../models/Auction.js';
import { Bid } from '../models/Bid.js';
import { Category } from '../models/Category.js';
import { Payment } from '../models/Payment.js';
import { Report, type IReport } from '../models/Report.js';
import { User, type IUser } from '../models/User.js';
import { cancelAuction } from '../services/auction.service.js';
import { revokeAllForUser } from '../services/auth.service.js';
import { presentAuctionCard, presentUser, type AuctionDocLike } from '../services/presenters.js';
import { categoriesWithCounts } from './categories.routes.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';

const router = Router();
router.use(requireAuth, requireRole('admin'));

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pageQuery = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

router.get('/stats', async (_req, res) => {
  const now = new Date();
  const since = new Date(now.getTime() - 14 * 86_400_000);
  const [users, suspended, statusCounts, gmv, bidsByDay, openReports, totalBids] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ status: 'suspended' }),
    Auction.aggregate<{ _id: string; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Payment.aggregate<{ _id: null; amount: number; count: number }>([{ $match: { status: 'paid' } }, { $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    Bid.aggregate<{ _id: string; bids: number }>([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } }, bids: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Report.countDocuments({ status: 'open' }),
    Bid.estimatedDocumentCount(),
  ]);
  const byDay = new Map(bidsByDay.map((b) => [b._id, b.bids]));
  const series = [];
  for (let i = 13; i >= 0; i -= 1) {
    const key = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now.getTime() - i * 86_400_000));
    series.push({ date: key, bids: byDay.get(key) ?? 0 });
  }
  res.json({
    users,
    suspendedUsers: suspended,
    auctionsByStatus: Object.fromEntries(AUCTION_STATUSES.map((s) => [s, statusCounts.find((c) => c._id === s)?.count ?? 0])),
    gmv: gmv[0]?.amount ?? 0,
    paidOrders: gmv[0]?.count ?? 0,
    totalBids,
    openReports,
    bidsByDay: series,
  });
});

router.get('/users', async (req, res) => {
  const q = parse(pageQuery.extend({ status: z.enum(['active', 'suspended']).optional() }), req.query);
  const filter: FilterQuery<IUser> = {};
  if (q.q) filter.$or = [{ name: new RegExp(escapeRegex(q.q), 'i') }, { email: new RegExp(escapeRegex(q.q), 'i') }];
  if (q.status) filter.status = q.status;
  const [items, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
    User.countDocuments(filter),
  ]);
  res.json({ items: items.map((u) => ({ ...presentUser(u), ratingAvg: u.ratingAvg, ratingCount: u.ratingCount })), total, page: q.page, pages: Math.ceil(total / q.limit) });
});

router.patch('/users/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(z.object({ status: z.enum(['active', 'suspended']).optional(), role: z.enum(['user', 'admin']).optional() }), req.body);
  if (id === userId(req)) throw badRequest('You cannot change your own account here.');
  const user = await User.findByIdAndUpdate(id, { $set: body }, { new: true }).lean();
  if (!user) throw notFound('User');
  if (body.status === 'suspended') await revokeAllForUser(id);
  res.json({ user: presentUser(user) });
});

router.get('/auctions', async (req, res) => {
  const q = parse(pageQuery.extend({ status: z.enum(AUCTION_STATUSES).optional() }), req.query);
  const filter: FilterQuery<IAuction> = {};
  if (q.q) filter.title = new RegExp(escapeRegex(q.q), 'i');
  if (q.status) filter.status = q.status;
  const [docs, total, reportCounts] = await Promise.all([
    Auction.find(filter)
      .sort({ createdAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate([{ path: 'category', select: 'name slug' }, { path: 'seller', select: 'name' }, { path: 'leader', select: 'name' }])
      .lean<AuctionDocLike[]>(),
    Auction.countDocuments(filter),
    Report.aggregate<{ _id: Types.ObjectId; count: number }>([{ $match: { status: 'open' } }, { $group: { _id: '$auction', count: { $sum: 1 } } }]),
  ]);
  const reports = new Map(reportCounts.map((r) => [String(r._id), r.count]));
  res.json({
    items: docs.map((d) => ({ ...presentAuctionCard(d), rawStatus: d.status, openReports: reports.get(String(d._id)) ?? 0 })),
    total,
    page: q.page,
    pages: Math.ceil(total / q.limit),
  });
});

router.post('/auctions/:id/cancel', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().max(300).optional() }), req.body ?? {});
  res.json(await cancelAuction(id, { id: userId(req), role: 'admin' }, reason));
});

const categoryBody = z.object({
  name: z.string().trim().min(2).max(40),
  slug: z.string().trim().min(2).max(50).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers and dashes'),
  description: z.string().trim().max(200).default(''),
  icon: z.string().trim().max(40).regex(/^[a-z-]+$/).default('tag'),
  sortOrder: z.number().int().min(0).max(1000).default(0),
  active: z.boolean().default(true),
});

router.get('/categories', async (_req, res) => {
  res.json({ categories: await categoriesWithCounts(true) });
});

router.post('/categories', async (req, res) => {
  const body = parse(categoryBody, req.body);
  if (await Category.exists({ slug: body.slug })) throw conflict('A category with this slug already exists.');
  const c = await Category.create(body);
  res.status(201).json({ id: String(c._id) });
});

router.patch('/categories/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(categoryBody.partial(), req.body);
  if (body.slug && (await Category.exists({ slug: body.slug, _id: { $ne: id } }))) throw conflict('A category with this slug already exists.');
  const c = await Category.findByIdAndUpdate(id, { $set: body }, { new: true }).lean();
  if (!c) throw notFound('Category');
  res.json({ ok: true });
});

router.delete('/categories/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  if (await Auction.exists({ category: id })) throw conflict('This category has auctions. Deactivate it instead of deleting.');
  const r = await Category.deleteOne({ _id: id });
  if (r.deletedCount === 0) throw notFound('Category');
  res.status(204).end();
});

router.get('/reports', async (req, res) => {
  const q = parse(pageQuery.extend({ status: z.enum(['open', 'resolved', 'dismissed']).optional() }), req.query);
  const filter: FilterQuery<IReport> = {};
  if (q.status) filter.status = q.status;
  const [items, total] = await Promise.all([
    Report.find(filter)
      .sort({ createdAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate('auction', 'title status')
      .populate('reporter', 'name email')
      .lean(),
    Report.countDocuments(filter),
  ]);
  res.json({
    items: items.map((r) => {
      const auction = r.auction as unknown as { _id: Types.ObjectId; title: string; status: string } | null;
      const reporter = r.reporter as unknown as { _id: Types.ObjectId; name: string; email: string } | null;
      return {
        id: String(r._id),
        reason: r.reason,
        details: r.details,
        status: r.status,
        resolutionNote: r.resolutionNote ?? null,
        auction: auction ? { id: String(auction._id), title: auction.title, status: auction.status } : null,
        reporter: reporter ? { id: String(reporter._id), name: reporter.name, email: reporter.email } : null,
        createdAt: r.createdAt.toISOString(),
      };
    }),
    total,
    page: q.page,
    pages: Math.ceil(total / q.limit),
  });
});

router.patch('/reports/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(z.object({ status: z.enum(['resolved', 'dismissed', 'open']), resolutionNote: z.string().trim().max(500).optional() }), req.body);
  const r = await Report.findByIdAndUpdate(id, { $set: { ...body, resolvedBy: userId(req) } }, { new: true }).lean();
  if (!r) throw notFound('Report');
  res.json({ ok: true });
});

export default router;
