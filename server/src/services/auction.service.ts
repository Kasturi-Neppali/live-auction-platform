import mongoose, { Types, type FilterQuery, type SortOrder } from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { Auction, CONDITIONS, type IAuction } from '../models/Auction.js';
import { AutoBid } from '../models/AutoBid.js';
import { Bid } from '../models/Bid.js';
import { Category } from '../models/Category.js';
import { Watch } from '../models/Watch.js';
import { objectId } from '../middleware/validate.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { MAX_PAISE } from '../utils/money.js';
import { bus } from './events.js';
import { createNotifications, publishNotifications } from './notification.service.js';
import { presentAuction, presentAuctionCard, presentBid, type AuctionDocLike } from './presenters.js';

const paise = z.number().int('Amounts must be whole paise').min(100, 'Minimum is ₹1').max(MAX_PAISE);

/** Images must come from our own upload pipeline (local or Cloudinary) — never arbitrary hotlinks. */
export function isAllowedImageUrl(url: string): boolean {
  if (url.startsWith('/seed-images/') || url.startsWith('/uploads/')) return /^\/[\w\-./]+$/.test(url) && !url.includes('..');
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.hostname === 'res.cloudinary.com') return true;
    const own = new URL(env.PUBLIC_SERVER_URL);
    return u.host === own.host && (u.pathname.startsWith('/uploads/') || u.pathname.startsWith('/seed-images/'));
  } catch {
    return false;
  }
}

const imageSchema = z.object({
  url: z.string().max(500).refine(isAllowedImageUrl, 'Images must be uploaded through the platform'),
  publicId: z.string().max(200).optional(),
});

const baseAuctionFields = {
  title: z.string().trim().min(5, 'Title must be at least 5 characters').max(120),
  description: z.string().trim().min(20, 'Description must be at least 20 characters').max(5000),
  categoryId: objectId,
  condition: z.enum(CONDITIONS),
  images: z.array(imageSchema).min(1, 'Add at least one image').max(8, 'Up to 8 images'),
  startingPrice: paise,
  minIncrement: paise,
  reservePrice: paise.nullable().optional(),
  startTime: z.coerce.date().optional(),
  endTime: z.coerce.date(),
};

export const createAuctionSchema = z.object({ ...baseAuctionFields, publish: z.boolean().default(true) });
export const updateAuctionSchema = z.object(baseAuctionFields).partial();

const MIN_DURATION_MS = 2 * 60_000;
const MAX_DURATION_MS = 30 * 86_400_000;

function validateTimesAndPrices(input: {
  startTime: Date;
  endTime: Date;
  startingPrice: number;
  reservePrice?: number | null;
  minIncrement: number;
  checkStartInFuture: boolean;
}) {
  const now = Date.now();
  if (input.checkStartInFuture && input.startTime.getTime() < now - 60_000) throw badRequest('Start time cannot be in the past.');
  if (input.startTime.getTime() > now + 60 * 86_400_000) throw badRequest('Start time must be within 60 days.');
  const duration = input.endTime.getTime() - input.startTime.getTime();
  if (duration < MIN_DURATION_MS) throw badRequest('Auctions must run for at least 2 minutes.');
  if (duration > MAX_DURATION_MS) throw badRequest('Auctions can run for at most 30 days.');
  if (input.endTime.getTime() <= now + 60_000) throw badRequest('End time must be at least a minute from now.');
  if (input.reservePrice != null && input.reservePrice < input.startingPrice) throw badRequest('Reserve price cannot be below the starting price.');
  if (input.minIncrement > input.startingPrice * 10 && input.startingPrice > 0) throw badRequest('Minimum increment is unreasonably large.');
}

async function assertCategory(id: string) {
  const cat = await Category.findOne({ _id: id, active: true }).lean();
  if (!cat) throw badRequest('Choose a valid category.');
}

const populateCard = [
  { path: 'category', select: 'name slug' },
  { path: 'seller', select: 'name' },
  { path: 'leader', select: 'name' },
];
const populateFull = [
  { path: 'category', select: 'name slug' },
  { path: 'seller', select: 'name city ratingAvg ratingCount' },
  { path: 'leader', select: 'name' },
  { path: 'winner', select: 'name' },
];

export async function createAuction(sellerId: string, input: z.infer<typeof createAuctionSchema>) {
  await assertCategory(input.categoryId);
  const now = new Date();
  const startTime = input.startTime && input.startTime.getTime() > now.getTime() ? input.startTime : now;
  validateTimesAndPrices({ ...input, startTime, checkStartInFuture: true });
  const status = !input.publish ? 'draft' : startTime.getTime() <= now.getTime() ? 'live' : 'scheduled';
  const doc = await Auction.create({
    title: input.title,
    description: input.description,
    category: input.categoryId,
    condition: input.condition,
    images: input.images,
    seller: sellerId,
    startingPrice: input.startingPrice,
    minIncrement: input.minIncrement,
    reservePrice: input.reservePrice ?? null,
    currentPrice: input.startingPrice,
    startTime,
    endTime: input.endTime,
    originalEndTime: input.endTime,
    status,
  });
  return getAuctionDetail(String(doc._id), sellerId);
}

async function loadOwned(auctionId: string, actor: { id: string; role: string }) {
  const a = await Auction.findById(auctionId).lean<IAuction>();
  if (!a) throw notFound('Auction');
  if (String(a.seller) !== actor.id && actor.role !== 'admin') throw forbidden('Only the seller can change this auction.');
  return a;
}

export async function updateAuction(auctionId: string, actor: { id: string; role: string }, input: z.infer<typeof updateAuctionSchema>) {
  const a = await loadOwned(auctionId, actor);
  if (!['draft', 'scheduled', 'live'].includes(a.status)) throw conflict('Only open auctions can be edited.');
  if (a.bidCount > 0) throw conflict('This auction already has bids and can no longer be edited.');
  if (input.categoryId) await assertCategory(input.categoryId);

  const startTime = a.status === 'live' ? a.startTime : (input.startTime ?? a.startTime);
  const merged = {
    startTime,
    endTime: input.endTime ?? a.endTime,
    startingPrice: input.startingPrice ?? a.startingPrice,
    minIncrement: input.minIncrement ?? a.minIncrement,
    reservePrice: input.reservePrice === undefined ? a.reservePrice : input.reservePrice,
  };
  validateTimesAndPrices({ ...merged, checkStartInFuture: a.status !== 'live' && input.startTime !== undefined });
  const now = Date.now();
  const status = a.status === 'draft' ? 'draft' : merged.startTime.getTime() <= now ? 'live' : 'scheduled';

  // Conditional on bidCount 0 + version: a bid that lands mid-edit makes this fail cleanly.
  const res = await Auction.updateOne(
    { _id: a._id, version: a.version, bidCount: 0 },
    {
      $set: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.categoryId !== undefined ? { category: input.categoryId } : {}),
        ...(input.condition !== undefined ? { condition: input.condition } : {}),
        ...(input.images !== undefined ? { images: input.images } : {}),
        startingPrice: merged.startingPrice,
        currentPrice: merged.startingPrice,
        minIncrement: merged.minIncrement,
        reservePrice: merged.reservePrice ?? null,
        startTime: merged.startTime,
        endTime: merged.endTime,
        originalEndTime: merged.endTime,
        status,
        endingSoonNotified: false,
      },
      $inc: { version: 1 },
    },
  );
  if (res.matchedCount !== 1) throw conflict('The auction changed while you were editing (a bid may have been placed). Reload and try again.');
  bus.emit('auction:changed', { auctionId, reason: 'edited' });
  return getAuctionDetail(auctionId, actor.id);
}

export async function publishAuction(auctionId: string, actor: { id: string; role: string }) {
  const a = await loadOwned(auctionId, actor);
  if (a.status !== 'draft') throw conflict('Only drafts can be published.');
  const now = new Date();
  const startTime = a.startTime.getTime() > now.getTime() ? a.startTime : now;
  validateTimesAndPrices({ ...a, startTime, checkStartInFuture: false });
  const status = startTime.getTime() <= now.getTime() ? 'live' : 'scheduled';
  const res = await Auction.updateOne({ _id: a._id, version: a.version, status: 'draft' }, { $set: { status, startTime }, $inc: { version: 1 } });
  if (res.matchedCount !== 1) throw conflict('The auction changed. Reload and try again.');
  return getAuctionDetail(auctionId, actor.id);
}

export async function cancelAuction(auctionId: string, actor: { id: string; role: string }, reason?: string) {
  const a = await loadOwned(auctionId, actor);
  if (!['draft', 'scheduled', 'live'].includes(a.status)) throw conflict('This auction can no longer be cancelled.');
  const isAdmin = actor.role === 'admin';
  if (!isAdmin && a.bidCount > 0) throw conflict('Auctions with bids cannot be cancelled.');

  const session = await mongoose.startSession();
  let notified: Awaited<ReturnType<typeof createNotifications>> = [];
  try {
    await session.withTransaction(async () => {
      // Non-admins: the bidCount:0 condition closes the race with a first bid arriving now.
      const filter: FilterQuery<IAuction> = { _id: a._id, version: a.version, status: a.status };
      if (!isAdmin) filter.bidCount = 0;
      const res = await Auction.updateOne(
        filter,
        { $set: { status: 'cancelled', closedAt: new Date(), cancelledReason: reason ?? (isAdmin ? 'Removed by an administrator' : 'Cancelled by the seller') }, $inc: { version: 1 } },
        { session },
      );
      if (res.matchedCount !== 1) throw conflict('The auction changed (a bid may have been placed). Reload and try again.');
      await AutoBid.updateMany({ auction: a._id, active: true }, { $set: { active: false } }, { session });
      const bidders = await Bid.distinct('bidder', { auction: a._id }, { session });
      notified = await createNotifications(
        bidders.map((b) => ({
          user: b as Types.ObjectId,
          type: 'auction_cancelled' as const,
          title: 'Auction cancelled',
          body: `"${a.title}" was cancelled. Your bids are void.`,
          auction: a._id,
          dedupeKey: `cancelled:${String(a._id)}:${String(b)}`,
        })),
        session,
      );
    });
  } finally {
    await session.endSession();
  }
  publishNotifications(notified);
  bus.emit('auction:changed', { auctionId, reason: 'cancelled' });
  return getAuctionDetail(auctionId, actor.id);
}

export async function getAuctionDetail(auctionId: string, viewerId?: string) {
  if (!Types.ObjectId.isValid(auctionId)) throw notFound('Auction');
  const a = await Auction.findById(auctionId).populate(populateFull).lean<AuctionDocLike>();
  if (!a) throw notFound('Auction');
  const isSeller = viewerId !== undefined && String((a.seller as { _id: Types.ObjectId })._id ?? a.seller) === viewerId;
  if (a.status === 'draft' && !isSeller) throw notFound('Auction');

  const recent = await Bid.find({ auction: a._id }).sort({ seq: -1 }).limit(30).populate('bidder', 'name').lean();
  const auction = presentAuction(a);
  let viewer = null;
  if (viewerId) {
    const [auto, watching, hasBid] = await Promise.all([
      AutoBid.findOne({ auction: a._id, user: viewerId }, { maxAmount: 1, active: 1 }).lean(),
      Watch.exists({ auction: a._id, user: viewerId }),
      Bid.exists({ auction: a._id, bidder: viewerId }),
    ]);
    viewer = {
      isSeller,
      isLeader: auction.leader?.id === viewerId,
      isWinner: auction.winner?.id === viewerId,
      watching: Boolean(watching),
      hasBid: Boolean(hasBid),
      // The ONLY place a maximum is ever returned: to its owner.
      myAutoBid: auto ? { maxAmount: auto.maxAmount, active: auto.active } : null,
      // The reserve amount is private to the seller (bidders only see whether it is met).
      reservePrice: isSeller ? a.reservePrice : null,
    };
  }
  return {
    auction,
    bids: recent.map((b) => presentBid(b as unknown as Parameters<typeof presentBid>[0])),
    viewer,
    serverTime: new Date().toISOString(),
  };
}

export async function getBidHistory(auctionId: string, beforeSeq: number | undefined, limit: number) {
  const filter: FilterQuery<unknown> = { auction: new Types.ObjectId(auctionId) };
  if (beforeSeq) filter.seq = { $lt: beforeSeq };
  const bids = await Bid.find(filter).sort({ seq: -1 }).limit(limit).populate('bidder', 'name').lean();
  return bids.map((b) => presentBid(b as unknown as Parameters<typeof presentBid>[0]));
}

export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(50).regex(/^[a-z0-9-]*$/).optional(),
  status: z.enum(['live', 'upcoming', 'ended', 'all']).default('live'),
  condition: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter((c): c is (typeof CONDITIONS)[number] => (CONDITIONS as readonly string[]).includes(c)) : [])),
  minPrice: z.coerce.number().int().min(0).max(MAX_PAISE).optional(),
  maxPrice: z.coerce.number().int().min(0).max(MAX_PAISE).optional(),
  sort: z.enum(['ending_soon', 'newest', 'price_asc', 'price_desc', 'most_bids']).default('ending_soon'),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
  seller: objectId.optional(),
});

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function listAuctions(query: z.infer<typeof listQuerySchema>) {
  const now = new Date();
  const filter: FilterQuery<IAuction> = {};
  if (query.status === 'live') Object.assign(filter, { status: { $in: ['live', 'scheduled'] }, startTime: { $lte: now }, endTime: { $gt: now } });
  else if (query.status === 'upcoming') Object.assign(filter, { status: 'scheduled', startTime: { $gt: now } });
  else if (query.status === 'ended') Object.assign(filter, { status: { $in: ['ended', 'sold', 'unsold'] } });
  else filter.status = { $nin: ['draft', 'cancelled'] };

  if (query.category) {
    const cat = await Category.findOne({ slug: query.category }, { _id: 1 }).lean();
    if (!cat) return { items: [], total: 0, page: query.page, pages: 0, limit: query.limit };
    filter.category = cat._id;
  }
  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ title: rx }, { description: rx }];
  }
  if (query.condition.length > 0) filter.condition = { $in: query.condition };
  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filter.currentPrice = {
      ...(query.minPrice !== undefined ? { $gte: query.minPrice } : {}),
      ...(query.maxPrice !== undefined ? { $lte: query.maxPrice } : {}),
    };
  }
  if (query.seller) filter.seller = new Types.ObjectId(query.seller);

  const sorts: Record<typeof query.sort, Record<string, SortOrder>> = {
    ending_soon: query.status === 'ended' ? { endTime: -1 } : query.status === 'upcoming' ? { startTime: 1 } : { endTime: 1 },
    newest: { createdAt: -1 },
    price_asc: { currentPrice: 1 },
    price_desc: { currentPrice: -1 },
    most_bids: { bidCount: -1, endTime: 1 },
  };
  const [docs, total] = await Promise.all([
    Auction.find(filter)
      .sort({ ...sorts[query.sort], _id: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate(populateCard)
      .lean<AuctionDocLike[]>(),
    Auction.countDocuments(filter),
  ]);
  return {
    items: docs.map((d) => presentAuctionCard(d, now.getTime())),
    total,
    page: query.page,
    pages: Math.ceil(total / query.limit),
    limit: query.limit,
  };
}

export async function cardsByIds(ids: Types.ObjectId[]) {
  const docs = await Auction.find({ _id: { $in: ids } }).populate(populateCard).lean<AuctionDocLike[]>();
  const map = new Map(docs.map((d) => [String(d._id), presentAuctionCard(d)]));
  return ids.map((id) => map.get(String(id))).filter((x): x is NonNullable<typeof x> => Boolean(x));
}

export async function setWatch(auctionId: string, userId: string, watching: boolean) {
  const auction = await Auction.exists({ _id: auctionId, status: { $ne: 'draft' } });
  if (!auction) throw notFound('Auction');
  if (watching) {
    const res = await Watch.updateOne({ user: userId, auction: auctionId }, { $setOnInsert: { user: userId, auction: auctionId } }, { upsert: true });
    if (res.upsertedCount === 1) await Auction.updateOne({ _id: auctionId }, { $inc: { watchCount: 1 } });
  } else {
    const res = await Watch.deleteOne({ user: userId, auction: auctionId });
    if (res.deletedCount === 1) await Auction.updateOne({ _id: auctionId, watchCount: { $gt: 0 } }, { $inc: { watchCount: -1 } });
  }
  return { watching };
}

