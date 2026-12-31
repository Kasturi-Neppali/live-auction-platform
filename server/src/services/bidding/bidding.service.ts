import crypto from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import { env } from '../../config/env.js';
import { Auction, type IAuction } from '../../models/Auction.js';
import { AutoBid } from '../../models/AutoBid.js';
import { Bid, type IBid } from '../../models/Bid.js';
import { BidRequest } from '../../models/BidRequest.js';
import { User } from '../../models/User.js';
import { formatINR } from '../../utils/money.js';
import { AppError, BidRejectedError } from '../../utils/errors.js';
import { KeyedMutex } from '../../utils/keyedMutex.js';
import { logger } from '../../utils/logger.js';
import { bidderAlias } from '../../utils/alias.js';
import { bus } from '../events.js';
import { createNotifications, publishNotifications, type NotificationDraft } from '../notification.service.js';
import { presentBid, type PublicBid } from '../presenters.js';
import { applyAction, EngineRejection, minNextBid, type EngineAction, type EngineResult } from './engine.js';

export type BidActionInput =
  | { kind: 'bid'; auctionId: string; userId: string; amount: number; idempotencyKey: string }
  | { kind: 'auto'; auctionId: string; userId: string; maxAmount: number; idempotencyKey: string }
  | { kind: 'cancel_auto'; auctionId: string; userId: string; idempotencyKey: string };

export interface BidActionResult {
  auctionId: string;
  action: BidActionInput['kind'];
  replayed: boolean;
  isLeader: boolean;
  currentPrice: number;
  bidCount: number;
  minNextBid: number;
  endTime: string;
  extended: boolean;
  newBids: PublicBid[];
  /** Only ever returned to the owner of the auto-bid. */
  myAutoBid: { maxAmount: number; active: boolean } | null;
  serverTime: string;
}

class VersionConflict extends Error {
  constructor() {
    super('Auction changed while the bid was being processed');
  }
}

const mutex = new KeyedMutex();
let localLockEnabled = env.BID_LOCAL_LOCK;

/** Tests turn the in-process lock off to prove the database alone guarantees correctness. */
export function setLocalLockEnabled(enabled: boolean) {
  localLockEnabled = enabled;
}

export const bidStats = { attempts: 0, conflicts: 0, committed: 0, exhausted: 0 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRetryable(err: unknown): boolean {
  if (err instanceof VersionConflict) return true;
  const e = err as { code?: number; hasErrorLabel?: (l: string) => boolean; errorLabelSet?: Set<string> };
  if (typeof e?.hasErrorLabel === 'function') {
    if (e.hasErrorLabel('TransientTransactionError') || e.hasErrorLabel('UnknownTransactionCommitResult')) return true;
  }
  // 112 WriteConflict, 251 NoSuchTransaction, 11000 duplicate key (lost an idempotency/seq race -> re-read decides).
  return e?.code === 112 || e?.code === 251 || e?.code === 11000;
}

function fingerprint(input: BidActionInput): string {
  const value = input.kind === 'bid' ? input.amount : input.kind === 'auto' ? input.maxAmount : 0;
  return crypto.createHash('sha256').update(`${input.kind}|${input.auctionId}|${value}`).digest('hex').slice(0, 32);
}

function validateAuctionWindow(auction: IAuction, userId: string, now: Date) {
  if (String(auction.seller) === userId) throw new BidRejectedError('OWN_AUCTION', 'You cannot bid on your own auction.');
  if (['ended', 'sold', 'unsold'].includes(auction.status)) throw new BidRejectedError('AUCTION_ENDED', 'This auction has ended.');
  if (auction.status === 'draft' || auction.status === 'cancelled') {
    throw new BidRejectedError('AUCTION_NOT_LIVE', 'This auction is not accepting bids.');
  }
  if (auction.startTime.getTime() > now.getTime()) {
    throw new BidRejectedError('AUCTION_NOT_STARTED', 'Bidding has not opened yet.', { startTime: auction.startTime.toISOString() });
  }
  if (auction.endTime.getTime() <= now.getTime()) throw new BidRejectedError('AUCTION_ENDED', 'This auction has ended.');
}

interface AttemptOutcome {
  result: BidActionResult;
  committedBids: IBid[];
  auctionAfter: { leader: string | null; currentPrice: number; bidCount: number; endTime: Date; extensionCount: number; version: number; reservePrice: number | null; minIncrement: number; startingPrice: number };
  notifications: Awaited<ReturnType<typeof createNotifications>>;
}

async function attempt(input: BidActionInput, session: ClientSession): Promise<AttemptOutcome | { replay: BidActionResult }> {
  const userOid = new Types.ObjectId(input.userId);
  const auctionOid = new Types.ObjectId(input.auctionId);
  const print = fingerprint(input);

  // 1. Idempotency: a key that already committed returns its original result, never a second bid.
  const prior = await BidRequest.findOne({ user: userOid, key: input.idempotencyKey }, null, { session }).lean();
  if (prior) {
    if (prior.fingerprint !== print) {
      throw new BidRejectedError('IDEMPOTENCY_MISMATCH', 'This request key was already used for a different bid.');
    }
    return { replay: { ...(prior.result as BidActionResult), replayed: true } };
  }

  // 2. Re-read the auction inside the transaction snapshot and validate against the server clock.
  const auction = await Auction.findById(auctionOid, null, { session }).lean<IAuction>();
  if (!auction) throw new BidRejectedError('AUCTION_NOT_FOUND', 'Auction not found.');
  const now = new Date();
  validateAuctionWindow(auction, input.userId, now);

  const activeAutoBids = await AutoBid.find({ auction: auctionOid, active: true }, null, { session }).lean();
  const state = {
    startingPrice: auction.startingPrice,
    minIncrement: auction.minIncrement,
    currentPrice: auction.currentPrice,
    bidCount: auction.bidCount,
    leaderId: auction.leader ? String(auction.leader) : null,
    leaderPriorityAt: auction.leaderPriorityAt ? auction.leaderPriorityAt.getTime() : null,
    autoBids: activeAutoBids.map((a) => ({ userId: String(a.user), maxAmount: a.maxAmount, priorityAt: a.priorityAt.getTime() })),
  };

  const action: EngineAction =
    input.kind === 'bid'
      ? { type: 'manual', userId: input.userId, amount: input.amount, at: now.getTime() }
      : input.kind === 'auto'
        ? { type: 'auto', userId: input.userId, maxAmount: input.maxAmount, at: now.getTime() }
        : { type: 'cancel_auto', userId: input.userId, at: now.getTime() };

  let outcome: EngineResult;
  try {
    outcome = applyAction(state, action);
  } catch (e) {
    if (e instanceof EngineRejection) {
      throw new BidRejectedError(e.reason, e.message, e.minNextBid !== undefined ? { minNextBid: e.minNextBid } : undefined);
    }
    throw e;
  }

  // 3. Anti-sniping: any accepted bid inside the window pushes the end so the full window remains.
  const windowMs = env.ANTI_SNIPE_WINDOW_SECONDS * 1000;
  const hasNewBids = outcome.bids.length > 0;
  const extended = hasNewBids && auction.endTime.getTime() - now.getTime() < windowMs;
  const endTime = extended ? new Date(now.getTime() + windowMs) : auction.endTime;

  // 4. Conditional write: succeeds only if nobody changed the auction since we read it.
  const update = await Auction.updateOne(
    { _id: auctionOid, version: auction.version, status: auction.status, endTime: auction.endTime },
    {
      $set: {
        status: 'live',
        currentPrice: outcome.currentPrice,
        bidCount: outcome.bidCount,
        leader: outcome.leaderId ? new Types.ObjectId(outcome.leaderId) : null,
        leaderPriorityAt: outcome.leaderPriorityAt !== null ? new Date(outcome.leaderPriorityAt) : null,
        endTime,
        ...(hasNewBids ? { lastBidAt: now } : {}),
        ...(extended ? { endingSoonNotified: true } : {}),
      },
      $inc: { version: 1, extensionCount: extended ? 1 : 0 },
    },
    { session },
  );
  if (update.matchedCount !== 1) throw new VersionConflict();

  // 5. Bid history, auto-bid state and idempotency record — all in the same transaction.
  const bidDocs = outcome.bids.map((b, i) => ({
    _id: new Types.ObjectId(),
    auction: auctionOid,
    bidder: new Types.ObjectId(b.userId),
    amount: b.amount,
    kind: b.kind,
    seq: auction.bidCount + i + 1,
    requestKey: b.userId === input.userId && b.kind === 'manual' ? input.idempotencyKey : undefined,
    createdAt: new Date(now.getTime() + i),
  }));
  if (bidDocs.length > 0) await Bid.insertMany(bidDocs, { session });

  if (outcome.autoBidUpsert) {
    await AutoBid.updateOne(
      { auction: auctionOid, user: userOid },
      { $set: { maxAmount: outcome.autoBidUpsert.maxAmount, priorityAt: now, active: true } },
      { session, upsert: true },
    );
  }
  if (outcome.deactivatedAutoBidUserIds.length > 0) {
    await AutoBid.updateMany(
      { auction: auctionOid, user: { $in: outcome.deactivatedAutoBidUserIds.map((id) => new Types.ObjectId(id)) }, active: true },
      { $set: { active: false } },
      { session },
    );
  }

  const myAuto = await AutoBid.findOne({ auction: auctionOid, user: userOid }, { maxAmount: 1, active: 1 }, { session }).lean();
  const names = await nameMap(bidDocs.map((b) => String(b.bidder)));
  const result: BidActionResult = {
    auctionId: input.auctionId,
    action: input.kind,
    replayed: false,
    isLeader: outcome.leaderId === input.userId,
    currentPrice: outcome.currentPrice,
    bidCount: outcome.bidCount,
    minNextBid: minNextBid({ ...auction, currentPrice: outcome.currentPrice, bidCount: outcome.bidCount }),
    endTime: endTime.toISOString(),
    extended,
    newBids: bidDocs.map((b) => presentBid(b, names)),
    myAutoBid: myAuto ? { maxAmount: myAuto.maxAmount, active: myAuto.active } : null,
    serverTime: now.toISOString(),
  };

  await BidRequest.create([{ user: userOid, key: input.idempotencyKey, auction: auctionOid, fingerprint: print, result }], { session });

  // 6. Outbid notification for whoever just lost the lead (written atomically with the bid).
  const drafts: NotificationDraft[] = [];
  const prev = outcome.previousLeaderId;
  if (prev && prev !== outcome.leaderId && prev !== input.userId) {
    drafts.push({
      user: prev,
      type: 'outbid',
      title: 'You have been outbid',
      body: `Someone bid ${formatINR(outcome.currentPrice)} on "${auction.title}". Bid again to stay in the lead.`,
      auction: auctionOid,
    });
  }
  const notifications = await createNotifications(drafts, session);

  return {
    result,
    committedBids: bidDocs as unknown as IBid[],
    auctionAfter: {
      leader: outcome.leaderId,
      currentPrice: outcome.currentPrice,
      bidCount: outcome.bidCount,
      endTime,
      extensionCount: auction.extensionCount + (extended ? 1 : 0),
      version: auction.version + 1,
      reservePrice: auction.reservePrice,
      minIncrement: auction.minIncrement,
      startingPrice: auction.startingPrice,
    },
    notifications,
  };
}

async function nameMap(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const users = await User.find({ _id: { $in: unique } }, { name: 1 }).lean();
  return new Map(users.map((u) => [String(u._id), u.name]));
}

async function runWithRetries(input: BidActionInput): Promise<BidActionResult> {
  const maxAttempts = Math.max(1, env.BID_MAX_RETRIES);
  for (let i = 1; i <= maxAttempts; i += 1) {
    bidStats.attempts += 1;
    const session = await mongoose.startSession();
    try {
      session.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
      const out = await attempt(input, session);
      if ('replay' in out) {
        await session.abortTransaction();
        return out.replay;
      }
      await session.commitTransaction();
      bidStats.committed += 1;
      afterCommit(input, out);
      return out.result;
    } catch (err) {
      if (session.inTransaction()) await session.abortTransaction().catch(() => undefined);
      if (err instanceof AppError) throw err;
      if (!isRetryable(err)) throw err;
      bidStats.conflicts += 1;
      // Jittered exponential backoff before re-reading and re-validating.
      await sleep(Math.random() * Math.min(150, 4 * 2 ** i) + i);
    } finally {
      await session.endSession();
    }
  }
  bidStats.exhausted += 1;
  logger.warn('bid retries exhausted', { auctionId: input.auctionId });
  throw new AppError(503, 'BUSY', 'This auction is extremely busy. Your bid was not placed — please try again.');
}

/** Broadcast strictly after commit so clients never see state that could still roll back. */
function afterCommit(input: BidActionInput, out: AttemptOutcome) {
  publishNotifications(out.notifications);
  const a = out.auctionAfter;
  if (out.committedBids.length === 0) return; // auto-bid raised while leading, or cancelled: nothing public changed
  const leaderBid = out.result.newBids[out.result.newBids.length - 1];
  bus.emit('auction:update', {
    auctionId: input.auctionId,
    currentPrice: a.currentPrice,
    bidCount: a.bidCount,
    minNextBid: minNextBid(a),
    leader: a.leader ? { id: a.leader, alias: leaderBid?.bidder.alias ?? bidderAlias('Bidder') } : null,
    endTime: a.endTime.toISOString(),
    extensionCount: a.extensionCount,
    status: 'live',
    reserveMet: a.reservePrice === null ? null : a.currentPrice >= a.reservePrice,
    newBids: out.result.newBids,
    extended: out.result.extended,
    version: a.version,
    serverTime: new Date().toISOString(),
  });
}

/**
 * The ONE entry point for every bid-related mutation (REST and Socket.IO both call this).
 */
export async function executeBidAction(input: BidActionInput): Promise<BidActionResult> {
  if (!Types.ObjectId.isValid(input.auctionId)) throw new BidRejectedError('AUCTION_NOT_FOUND', 'Auction not found.');
  const user = await User.findById(input.userId, { status: 1 }).lean();
  if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in to continue.');
  if (user.status !== 'active') throw new BidRejectedError('ACCOUNT_SUSPENDED', 'Your account is suspended and cannot bid.');

  if (localLockEnabled) return mutex.run(input.auctionId, () => runWithRetries(input));
  return runWithRetries(input);
}
