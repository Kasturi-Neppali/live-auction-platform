import mongoose, { Types } from 'mongoose';
import { Auction } from '../models/Auction.js';
import { AutoBid } from '../models/AutoBid.js';
import { Bid } from '../models/Bid.js';
import { Category } from '../models/Category.js';
import { Notification } from '../models/Notification.js';
import { Payment } from '../models/Payment.js';
import { Rating } from '../models/Rating.js';
import { Report } from '../models/Report.js';
import { User } from '../models/User.js';
import { Watch } from '../models/Watch.js';
import { hashPassword } from '../services/auth.service.js';
import { formatINR } from '../utils/money.js';
import { logger } from '../utils/logger.js';
import { AUCTIONS, CATEGORIES, DEMO_ACCOUNTS, EXTRA_BIDDERS, RATINGS, type SeedAuction } from './data.js';

const MIN = 60_000;

/** Deterministic PRNG so every fresh seed looks the same (easier demos and screenshots). */
function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function isDatabaseEmpty(): Promise<boolean> {
  const [users, auctions] = await Promise.all([User.estimatedDocumentCount(), Auction.estimatedDocumentCount()]);
  return users === 0 && auctions === 0;
}

/** Seeds only when the database has no users and no auctions. Returns true if it seeded. */
export async function seedIfEmpty(): Promise<boolean> {
  if (!(await isDatabaseEmpty())) return false;
  await seedDatabase();
  return true;
}

export async function resetDatabase() {
  await Promise.all(Object.values(mongoose.models).map((m) => m.collection.deleteMany({})));
}

interface Bidder {
  _id: Types.ObjectId;
  name: string;
}

/** Generates a strictly increasing, alternating manual-bid history. `forced` pins specific bidders to positions. */
function buildHistory(a: SeedAuction, pool: Bidder[], count: number, from: number, to: number, rand: () => number, forced: Map<number, Bidder>) {
  const out: { bidder: Bidder; amount: number; at: Date }[] = [];
  let price = a.startingPrice;
  let last: Bidder | null = null;
  for (let i = 0; i < count; i += 1) {
    let bidder = forced.get(i);
    if (!bidder) {
      const next = forced.get(i + 1);
      const options = pool.filter((b) => (!last || !b._id.equals(last._id)) && (!next || !b._id.equals(next._id)));
      bidder = options[Math.floor(rand() * options.length)];
    }
    const amount = i === 0 ? a.startingPrice : price + a.minIncrement * (1 + Math.floor(rand() * 3));
    price = amount;
    // Spread bids over the window with a denser tail, like real auctions.
    const frac = Math.pow((i + 1) / (count + 1), 0.7);
    out.push({ bidder, amount, at: new Date(from + (to - from) * frac) });
    last = bidder;
  }
  return out;
}

export async function seedDatabase() {
  const rand = prng(20261230);
  const now = Date.now();
  logger.info('Seeding demo data...');

  const allAccounts = [...DEMO_ACCOUNTS, ...EXTRA_BIDDERS];
  const users = new Map<string, Bidder & { role: string }>();
  for (const acc of allAccounts) {
    const u = await User.create({
      name: acc.name,
      email: acc.email,
      passwordHash: await hashPassword(acc.password),
      role: acc.role === 'admin' ? 'admin' : 'user',
      city: acc.city,
      bio: acc.bio,
      createdAt: new Date(now - (120 + Math.floor(rand() * 200)) * 86_400_000),
    });
    users.set(acc.key, { _id: u._id, name: u.name, role: u.role });
  }
  const buyer = users.get('buyer')!;
  const bidderPool = [...users.entries()].filter(([k]) => !['admin', 'seller', 'seller2'].includes(k)).map(([, u]) => u);

  const categoryIds = new Map<string, Types.ObjectId>();
  for (const [i, c] of CATEGORIES.entries()) {
    const doc = await Category.create({ ...c, sortOrder: i, imageUrl: `/seed-images/${c.image}` });
    categoryIds.set(c.slug, doc._id);
  }

  let auctionsCreated = 0;
  let bidsCreated = 0;
  for (const a of AUCTIONS) {
    const seller = users.get(a.seller)!;
    const p = a.plan;
    let startTime: Date;
    let endTime: Date;
    switch (p.kind) {
      case 'live':
        startTime = new Date(now - p.startedMinAgo * MIN);
        endTime = new Date(now + p.endsInMin * MIN);
        break;
      case 'scheduled':
      case 'draft':
        startTime = new Date(now + p.startsInMin * MIN);
        endTime = new Date(startTime.getTime() + p.durationMin * MIN);
        break;
      default:
        endTime = new Date(now - p.endedMinAgo * MIN);
        startTime = new Date(endTime.getTime() - p.durationMin * MIN);
    }
    const bidCount = 'bids' in p ? p.bids : 0;
    const forced = new Map<number, Bidder>();
    if ('leader' in p && p.leader) forced.set(bidCount - 1, users.get(p.leader)!);
    else if (p.kind === 'live' && p.buyerBids && bidCount >= 2) {
      forced.set(bidCount - 2, buyer);
      forced.set(bidCount - 1, users.get('priya')!);
    }
    const pool = bidderPool;
    const historyEnd = Math.min(now - 2 * MIN, endTime.getTime() - MIN);
    const history = bidCount > 0 ? buildHistory(a, pool, bidCount, startTime.getTime() + 5 * MIN, historyEnd, rand, forced) : [];
    const top = history[history.length - 1];
    const price = top ? top.amount : a.startingPrice;

    let status: string = p.kind;
    let winner: Types.ObjectId | null = null;
    let paymentStatus = 'none';
    if (p.kind === 'closed') {
      const reserveMet = a.reservePrice == null || price >= a.reservePrice;
      if (top && reserveMet) {
        winner = top.bidder._id;
        status = p.paid ? 'sold' : 'ended';
        paymentStatus = p.paid ? 'paid' : 'pending';
      } else status = 'unsold';
    }

    const auction = await Auction.create({
      title: a.title,
      description: a.description,
      category: categoryIds.get(a.category),
      condition: a.condition,
      images: a.images.map((f) => ({ url: `/seed-images/${f}` })),
      seller: seller._id,
      startingPrice: a.startingPrice,
      minIncrement: a.minIncrement,
      reservePrice: a.reservePrice ?? null,
      currentPrice: price,
      startTime,
      endTime,
      originalEndTime: endTime,
      status,
      leader: top ? top.bidder._id : null,
      leaderPriorityAt: top ? top.at : null,
      bidCount: history.length,
      lastBidAt: top ? top.at : null,
      winner,
      finalPrice: winner ? price : null,
      closedAt: p.kind === 'closed' || p.kind === 'cancelled' ? endTime : null,
      paymentStatus,
      endingSoonNotified: p.kind !== 'live',
      cancelledReason: p.kind === 'cancelled' ? 'Cancelled by the seller' : undefined,
      createdAt: new Date(startTime.getTime() - 2 * 86_400_000),
    });
    auctionsCreated += 1;

    if (history.length > 0) {
      await Bid.insertMany(
        history.map((h, i) => ({ auction: auction._id, bidder: h.bidder._id, amount: h.amount, kind: 'manual', seq: i + 1, createdAt: h.at })),
      );
      bidsCreated += history.length;
    }

    // The demo buyer holds a secret auto-bid maximum on one live auction they lead.
    if (p.kind === 'live' && p.buyerAutoBidMax && top && top.bidder._id.equals(buyer._id)) {
      await AutoBid.create({ auction: auction._id, user: buyer._id, maxAmount: p.buyerAutoBidMax, priorityAt: top.at, active: true });
    }

    if (p.kind === 'live' && p.buyerWatches) {
      await Watch.create({ user: buyer._id, auction: auction._id });
      await Auction.updateOne({ _id: auction._id }, { $inc: { watchCount: 1 } });
    }
    const extraWatchers = Math.floor(rand() * 9);
    if (extraWatchers) await Auction.updateOne({ _id: auction._id }, { $inc: { watchCount: extraWatchers } });

    if (winner) {
      const paidAt = new Date(endTime.getTime() + (20 + Math.floor(rand() * 600)) * MIN);
      await Payment.create({
        auction: auction._id,
        buyer: winner,
        seller: seller._id,
        amount: price,
        provider: 'demo',
        status: p.kind === 'closed' && p.paid ? 'paid' : 'created',
        orderId: `demo_order_seed_${String(auction._id)}`,
        paymentId: p.kind === 'closed' && p.paid ? `demo_pay_seed_${String(auction._id)}` : undefined,
        paidAt: p.kind === 'closed' && p.paid ? paidAt : undefined,
      });
      const winnerName = top!.bidder.name;
      await Notification.insertMany([
        {
          user: winner,
          type: 'won',
          title: 'You won!',
          body: `You won "${a.title}" for ${formatINR(price)}.${p.kind === 'closed' && p.paid ? '' : ' Complete payment to secure it.'}`,
          auction: auction._id,
          read: p.kind === 'closed' && p.paid,
          dedupeKey: `won:${String(auction._id)}`,
          createdAt: endTime,
        },
        {
          user: seller._id,
          type: 'sold',
          title: 'Your item sold',
          body: `"${a.title}" sold to ${winnerName.split(' ')[0]} for ${formatINR(price)}.`,
          auction: auction._id,
          read: true,
          dedupeKey: `sold:${String(auction._id)}`,
          createdAt: endTime,
        },
        ...(p.kind === 'closed' && p.paid
          ? [
              {
                user: seller._id,
                type: 'payment_received',
                title: 'Payment received',
                body: `The buyer paid ${formatINR(price)} for "${a.title}".`,
                auction: auction._id,
                read: false,
                dedupeKey: `paid-seller:${String(auction._id)}`,
                createdAt: paidAt,
              },
            ]
          : []),
      ]);
      const rating = RATINGS[a.title];
      if (rating && p.kind === 'closed' && p.paid) {
        await Rating.create({ auction: auction._id, seller: seller._id, buyer: winner, score: rating.score, comment: rating.comment, createdAt: new Date(paidAt.getTime() + 86_400_000) });
      }
    }

    // A realistic "you were outbid" trail for the demo buyer.
    if (p.kind === 'live' && history.some((h) => h.bidder._id.equals(buyer._id)) && top && !top.bidder._id.equals(buyer._id)) {
      await Notification.create({
        user: buyer._id,
        type: 'outbid',
        title: 'You have been outbid',
        body: `Someone bid ${formatINR(price)} on "${a.title}". Bid again to stay in the lead.`,
        auction: auction._id,
        createdAt: top.at,
      });
    }
  }

  // Seller rating aggregates from real rating rows.
  const agg = await Rating.aggregate<{ _id: Types.ObjectId; avg: number; count: number }>([{ $group: { _id: '$seller', avg: { $avg: '$score' }, count: { $sum: 1 } } }]);
  for (const r of agg) await User.updateOne({ _id: r._id }, { $set: { ratingAvg: Math.round(r.avg * 10) / 10, ratingCount: r.count } });

  // One open report so the admin queue is not empty on first look.
  const reported = await Auction.findOne({ status: 'live' }).sort({ endTime: -1 }).lean();
  if (reported) {
    await Report.create({ auction: reported._id, reporter: users.get('priya')!._id, reason: 'misleading', details: 'The listing photos look different from the description of the strap. Could an admin check with the seller?' });
  }

  logger.info(`Seeded ${users.size} users, ${CATEGORIES.length} categories, ${auctionsCreated} auctions, ${bidsCreated} bids.`);
  return { users: users.size, categories: CATEGORIES.length, auctions: auctionsCreated, bids: bidsCreated };
}
