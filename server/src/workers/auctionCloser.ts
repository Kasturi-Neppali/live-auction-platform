import mongoose, { Types } from 'mongoose';
import { env } from '../config/env.js';
import { Auction, type IAuction } from '../models/Auction.js';
import { AutoBid } from '../models/AutoBid.js';
import { Bid } from '../models/Bid.js';
import { User } from '../models/User.js';
import { Watch } from '../models/Watch.js';
import { bus } from '../services/events.js';
import { createNotifications, publishNotifications, type NotificationDraft } from '../services/notification.service.js';
import { bidderAlias } from '../utils/alias.js';
import { logger } from '../utils/logger.js';
import { formatINR } from '../utils/money.js';

/**
 * Database-driven auction lifecycle worker.
 *
 * - It polls MongoDB for due work instead of trusting in-memory timers, so a restart simply
 *   resumes: anything that ended while the server was down is closed on the first sweep.
 * - Every transition is a conditional update (status + version + endTime), so running two
 *   workers at once — or the same sweep twice — can never close an auction twice.
 * - Once-only notifications carry a dedupeKey, so a crash between steps cannot duplicate them.
 */

export interface SweepResult {
  started: number;
  closed: number;
  endingSoon: number;
}

export async function activateScheduled(now = new Date()): Promise<number> {
  const due = await Auction.find({ status: 'scheduled', startTime: { $lte: now }, endTime: { $gt: now } }, { _id: 1, version: 1 })
    .limit(200)
    .lean();
  let count = 0;
  for (const a of due) {
    const res = await Auction.updateOne(
      { _id: a._id, status: 'scheduled', version: a.version },
      { $set: { status: 'live' }, $inc: { version: 1 } },
    );
    if (res.modifiedCount === 1) {
      count += 1;
      bus.emit('auction:changed', { auctionId: String(a._id), reason: 'started' });
    }
  }
  return count;
}

/** Closes a single auction if (and only if) it is still open and past its end time. Returns true if this call closed it. */
export async function closeAuction(auctionId: Types.ObjectId | string, now = new Date()): Promise<boolean> {
  const session = await mongoose.startSession();
  let closed = null as IAuction | null;
  let outcome = 'unsold' as 'ended' | 'unsold';
  let notifications: Awaited<ReturnType<typeof createNotifications>> = [];
  try {
    await session.withTransaction(async () => {
      closed = null;
      const a = await Auction.findById(auctionId, null, { session }).lean<IAuction>();
      if (!a || !['live', 'scheduled'].includes(a.status) || a.endTime.getTime() > now.getTime()) return;

      const reserveMet = a.reservePrice === null || a.currentPrice >= a.reservePrice;
      outcome = a.bidCount > 0 && a.leader && reserveMet ? 'ended' : 'unsold';
      const res = await Auction.updateOne(
        { _id: a._id, version: a.version, status: a.status, endTime: a.endTime },
        {
          $set: {
            status: outcome,
            winner: outcome === 'ended' ? a.leader : null,
            finalPrice: outcome === 'ended' ? a.currentPrice : null,
            closedAt: now,
            paymentStatus: outcome === 'ended' ? 'pending' : 'none',
          },
          $inc: { version: 1 },
        },
        { session },
      );
      if (res.modifiedCount !== 1) return; // a bid extended it, or another worker won the race
      await AutoBid.updateMany({ auction: a._id, active: true }, { $set: { active: false } }, { session });

      const drafts: NotificationDraft[] = [];
      const id = String(a._id);
      if (outcome === 'ended' && a.leader) {
        drafts.push({
          user: a.leader,
          type: 'won',
          title: 'You won!',
          body: `You won "${a.title}" for ${formatINR(a.currentPrice)}. Complete payment to secure it.`,
          auction: a._id,
          dedupeKey: `won:${id}`,
        });
        drafts.push({
          user: a.seller,
          type: 'sold',
          title: 'Your item sold',
          body: `"${a.title}" sold for ${formatINR(a.currentPrice)}. We will notify you when payment is received.`,
          auction: a._id,
          dedupeKey: `sold:${id}`,
        });
      } else {
        const reason = a.bidCount === 0 ? 'with no bids' : 'without meeting the reserve';
        drafts.push({
          user: a.seller,
          type: 'unsold',
          title: 'Auction ended unsold',
          body: `"${a.title}" ended ${reason}. You can list it again any time.`,
          auction: a._id,
          dedupeKey: `unsold:${id}`,
        });
      }
      const bidders = await Bid.distinct('bidder', { auction: a._id }, { session });
      for (const b of bidders) {
        if (String(b) === String(a.leader) && outcome === 'ended') continue;
        drafts.push({
          user: b as Types.ObjectId,
          type: 'lost',
          title: 'Auction ended',
          body:
            outcome === 'ended'
              ? `"${a.title}" sold for ${formatINR(a.currentPrice)}. Better luck next time.`
              : `"${a.title}" ended without a sale.`,
          auction: a._id,
          dedupeKey: `lost:${id}:${String(b)}`,
        });
      }
      notifications = await createNotifications(drafts, session);
      closed = a;
    });
  } finally {
    await session.endSession();
  }

  const a = closed as IAuction | null;
  if (!a) return false;
  publishNotifications(notifications);
  let winner: { id: string; alias: string } | null = null;
  if (outcome === 'ended' && a.leader) {
    const u = await User.findById(a.leader, { name: 1 }).lean();
    winner = { id: String(a.leader), alias: bidderAlias(u?.name ?? 'Bidder') };
  }
  bus.emit('auction:closed', {
    auctionId: String(a._id),
    status: outcome,
    winner,
    finalPrice: outcome === 'ended' ? a.currentPrice : null,
    closedAt: now.toISOString(),
    serverTime: new Date().toISOString(),
  });
  return true;
}

export async function closeDueAuctions(now = new Date()): Promise<number> {
  const due = await Auction.find({ status: { $in: ['live', 'scheduled'] }, endTime: { $lte: now } }, { _id: 1 })
    .sort({ endTime: 1 })
    .limit(200)
    .lean();
  let closed = 0;
  for (const a of due) {
    try {
      if (await closeAuction(a._id, now)) closed += 1;
    } catch (err) {
      logger.error('failed to close auction', { auctionId: String(a._id), err: (err as Error).message });
    }
  }
  return closed;
}

/** Notify watchers and bidders once when an auction enters its final minutes. */
export async function notifyEndingSoon(now = new Date()): Promise<number> {
  const horizon = new Date(now.getTime() + env.ENDING_SOON_MINUTES * 60_000);
  const due = await Auction.find(
    { status: 'live', endingSoonNotified: false, endTime: { $gt: now, $lte: horizon } },
    { _id: 1, title: 1, seller: 1 },
  )
    .limit(100)
    .lean();
  let count = 0;
  for (const a of due) {
    const claimed = await Auction.updateOne({ _id: a._id, endingSoonNotified: false }, { $set: { endingSoonNotified: true } });
    if (claimed.modifiedCount !== 1) continue;
    const [watchers, bidders] = await Promise.all([
      Watch.distinct('user', { auction: a._id }),
      Bid.distinct('bidder', { auction: a._id }),
    ]);
    const users = new Set([...watchers, ...bidders].map(String));
    users.delete(String(a.seller));
    const drafts: NotificationDraft[] = [...users].map((u) => ({
      user: u,
      type: 'ending_soon' as const,
      title: 'Ending soon',
      body: `"${a.title}" ends in under ${env.ENDING_SOON_MINUTES} minutes.`,
      auction: a._id,
      dedupeKey: `ending:${String(a._id)}:${u}`,
    }));
    publishNotifications(await createNotifications(drafts));
    count += 1;
  }
  return count;
}

export async function sweep(now = new Date()): Promise<SweepResult> {
  const started = await activateScheduled(now);
  const closed = await closeDueAuctions(now);
  const endingSoon = await notifyEndingSoon(now);
  return { started, closed, endingSoon };
}

let timer: NodeJS.Timeout | null = null;
let running = false;

/** Starts the polling loop. The first sweep runs immediately: that is the restart catch-up. */
export function startAuctionWorker(intervalMs = env.CLOSER_INTERVAL_MS) {
  if (timer || running) return;
  running = true;
  const tick = async () => {
    try {
      const r = await sweep();
      if (r.closed || r.started) logger.info('worker sweep', { ...r });
    } catch (err) {
      logger.error('worker sweep failed', { err: (err as Error).message });
    }
    if (running) timer = setTimeout(tick, intervalMs);
  };
  void tick();
}

export function stopAuctionWorker() {
  running = false;
  if (timer) clearTimeout(timer);
  timer = null;
}
