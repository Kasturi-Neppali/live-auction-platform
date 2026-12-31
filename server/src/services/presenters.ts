import type { Types } from 'mongoose';
import type { AuctionStatus, IAuction, IAuctionImage } from '../models/Auction.js';
import type { BidKind } from '../models/Bid.js';
import { bidderAlias } from '../utils/alias.js';
import { minNextBid } from './bidding/engine.js';

export interface PublicBid {
  id: string;
  seq: number;
  amount: number;
  kind: BidKind;
  bidder: { id: string; alias: string };
  createdAt: string;
}

type Ref = Types.ObjectId | { _id: Types.ObjectId; name?: string } | null | undefined;

export function refId(ref: Ref): string | null {
  if (!ref) return null;
  if (typeof ref === 'object' && '_id' in ref) return String(ref._id);
  return String(ref);
}

/** The status a client should show, even if the worker has not persisted a transition yet. */
export function effectiveStatus(a: Pick<IAuction, 'status' | 'startTime' | 'endTime'>, now = Date.now()): AuctionStatus {
  if (a.status === 'scheduled' && a.startTime.getTime() <= now) return a.endTime.getTime() <= now ? 'ended' : 'live';
  if (a.status === 'live' && a.endTime.getTime() <= now) return 'ended';
  return a.status;
}

interface PopulatedUser {
  _id: Types.ObjectId;
  name: string;
  ratingAvg?: number;
  ratingCount?: number;
  city?: string;
}
interface PopulatedCategory {
  _id: Types.ObjectId;
  name: string;
  slug: string;
}

export type AuctionDocLike = Omit<IAuction, 'seller' | 'category' | 'leader' | 'winner'> & {
  seller: Types.ObjectId | PopulatedUser;
  category: Types.ObjectId | PopulatedCategory;
  leader: Types.ObjectId | PopulatedUser | null;
  winner: Types.ObjectId | PopulatedUser | null;
};

const asUser = (v: unknown): PopulatedUser | null => (v && typeof v === 'object' && 'name' in v ? (v as PopulatedUser) : null);
const asCategory = (v: unknown): PopulatedCategory | null =>
  v && typeof v === 'object' && 'slug' in v ? (v as PopulatedCategory) : null;

export function presentAuctionCard(a: AuctionDocLike, now = Date.now()) {
  const seller = asUser(a.seller);
  const category = asCategory(a.category);
  const leader = asUser(a.leader);
  return {
    id: String(a._id),
    title: a.title,
    image: (a.images[0] as IAuctionImage | undefined)?.url ?? null,
    category: category ? { id: String(category._id), name: category.name, slug: category.slug } : null,
    condition: a.condition,
    seller: seller ? { id: String(seller._id), name: seller.name } : { id: refId(a.seller as Ref), name: '' },
    currentPrice: a.currentPrice,
    startingPrice: a.startingPrice,
    bidCount: a.bidCount,
    watchCount: a.watchCount,
    hasReserve: a.reservePrice !== null,
    reserveMet: a.reservePrice === null ? null : a.bidCount > 0 && a.currentPrice >= a.reservePrice,
    leader: leader ? { id: String(leader._id), alias: bidderAlias(leader.name) } : null,
    startTime: a.startTime.toISOString(),
    endTime: a.endTime.toISOString(),
    status: effectiveStatus(a, now),
    extensionCount: a.extensionCount,
  };
}

export function presentAuction(a: AuctionDocLike, now = Date.now()) {
  const seller = asUser(a.seller);
  const winner = asUser(a.winner);
  return {
    ...presentAuctionCard(a, now),
    description: a.description,
    images: a.images.map((i) => ({ url: i.url })),
    seller: seller
      ? { id: String(seller._id), name: seller.name, city: seller.city ?? null, ratingAvg: seller.ratingAvg ?? 0, ratingCount: seller.ratingCount ?? 0 }
      : { id: refId(a.seller as Ref), name: '', city: null, ratingAvg: 0, ratingCount: 0 },
    minIncrement: a.minIncrement,
    minNextBid: minNextBid(a),
    originalEndTime: a.originalEndTime.toISOString(),
    winner: winner ? { id: String(winner._id), alias: bidderAlias(winner.name) } : null,
    finalPrice: a.finalPrice,
    closedAt: a.closedAt ? a.closedAt.toISOString() : null,
    paymentStatus: a.paymentStatus,
    cancelledReason: a.cancelledReason ?? null,
    version: a.version,
    createdAt: a.createdAt.toISOString(),
  };
}

export function presentBid(
  b: { _id: Types.ObjectId; seq: number; amount: number; kind: BidKind; createdAt: Date; bidder: Types.ObjectId | PopulatedUser },
  names?: Map<string, string>,
): PublicBid {
  const bidder = asUser(b.bidder);
  const id = bidder ? String(bidder._id) : String(b.bidder);
  const name = bidder?.name ?? names?.get(id) ?? 'Bidder';
  return {
    id: String(b._id),
    seq: b.seq,
    amount: b.amount,
    kind: b.kind,
    bidder: { id, alias: bidderAlias(name) },
    createdAt: b.createdAt.toISOString(),
  };
}

export function presentUser(u: { _id: Types.ObjectId; name: string; email: string; role: string; status: string; createdAt: Date; city?: string }) {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    city: u.city ?? null,
    createdAt: u.createdAt.toISOString(),
  };
}

export function presentNotification(n: {
  _id: Types.ObjectId;
  type: string;
  title: string;
  body: string;
  auction?: Types.ObjectId;
  read: boolean;
  createdAt: Date;
}) {
  return {
    id: String(n._id),
    type: n.type,
    title: n.title,
    body: n.body,
    auctionId: n.auction ? String(n.auction) : null,
    read: n.read,
    createdAt: n.createdAt.toISOString(),
  };
}
