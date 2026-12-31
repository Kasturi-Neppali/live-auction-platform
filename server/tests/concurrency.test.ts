import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Auction } from '../src/models/Auction.js';
import { Bid } from '../src/models/Bid.js';
import { BidRequest } from '../src/models/BidRequest.js';
import { bidStats, executeBidAction, setLocalLockEnabled, type BidActionResult } from '../src/services/bidding/bidding.service.js';
import { connectTestDb, createLiveAuction, createUser, disconnectTestDb, key } from './helpers.js';

beforeAll(() => connectTestDb('concurrency'));
afterAll(() => disconnectTestDb());
afterEach(() => setLocalLockEnabled(true));

async function fire50(lockEnabled: boolean) {
  setLocalLockEnabled(lockEnabled);
  const seller = await createUser();
  const bidders = await Promise.all(Array.from({ length: 50 }, () => createUser()));
  const a = await createLiveAuction(seller.id, { startingPrice: 10_000, minIncrement: 100 });
  // Distinct amounts so there is exactly one correct winner: the highest valid bid.
  const amounts = bidders.map((_, i) => 10_000 + ((i * 37) % 50) * 1_000);
  const conflictsBefore = bidStats.conflicts;

  const results = await Promise.allSettled(
    bidders.map((b, i) => executeBidAction({ kind: 'bid', auctionId: String(a._id), userId: b.id, amount: amounts[i], idempotencyKey: key() })),
  );

  const accepted = results.flatMap((r, i) => (r.status === 'fulfilled' ? [{ i, value: r.value as BidActionResult }] : []));
  const rejected = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as { details?: { reason?: string }; code?: string }] : []));
  const after = await Auction.findById(a._id).lean();
  const history = await Bid.find({ auction: a._id }).sort({ seq: 1 }).lean();
  return { a, bidders, amounts, results, accepted, rejected, after: after!, history, conflicts: bidStats.conflicts - conflictsBefore };
}

async function assertConsistent(r: Awaited<ReturnType<typeof fire50>>) {
  const { accepted, rejected, after, history, bidders, amounts } = r;
  // Every request got a definitive answer: accepted or an explicit, typed rejection.
  expect(accepted.length + rejected.length).toBe(50);
  for (const e of rejected) expect(['BID_TOO_LOW', 'BUSY'].includes(e.details?.reason ?? e.code ?? '')).toBe(true);

  // No lost and no duplicate bids: exactly one history row per accepted request.
  expect(history).toHaveLength(accepted.length);
  expect(new Set(history.map((h) => String(h.bidder))).size).toBe(accepted.length);
  expect(after.bidCount).toBe(history.length);
  expect(await BidRequest.countDocuments({ auction: r.a._id })).toBe(accepted.length);

  // Sequence numbers are gapless 1..n and amounts strictly increase.
  history.forEach((h, idx) => expect(h.seq).toBe(idx + 1));
  for (let i = 1; i < history.length; i += 1) expect(history[i].amount).toBeGreaterThan(history[i - 1].amount);

  // The price and leader match the last history row, and that row is the highest bid submitted.
  const last = history[history.length - 1];
  expect(after.currentPrice).toBe(last.amount);
  expect(String(after.leader)).toBe(String(last.bidder));
  const maxAmount = Math.max(...amounts);
  const maxBidder = bidders[amounts.indexOf(maxAmount)];
  expect(after.currentPrice).toBe(maxAmount);
  expect(String(after.leader)).toBe(maxBidder.id);
  expect(after.version).toBe(history.length);
}

describe('50 simultaneous bids on one auction', () => {
  it('database transactions alone keep the auction consistent (in-process lock OFF)', async () => {
    const r = await fire50(false);
    await assertConsistent(r);
    // Proves the race really happened: conflicts were detected and retried.
    expect(r.conflicts).toBeGreaterThan(0);
    console.log(`[lock OFF] accepted=${r.accepted.length} rejected=${r.rejected.length} txConflictsRetried=${r.conflicts} finalPrice=${r.after.currentPrice}`);
  });

  it('is equally consistent with the in-process per-auction lock ON', async () => {
    const r = await fire50(true);
    await assertConsistent(r);
    console.log(`[lock ON]  accepted=${r.accepted.length} rejected=${r.rejected.length} txConflictsRetried=${r.conflicts} finalPrice=${r.after.currentPrice}`);
  });

  it('50 concurrent auto-bids resolve to the highest maximum without revealing it', async () => {
    setLocalLockEnabled(false);
    const seller = await createUser();
    const bidders = await Promise.all(Array.from({ length: 50 }, () => createUser()));
    const a = await createLiveAuction(seller.id, { startingPrice: 10_000, minIncrement: 500 });
    const maxima = bidders.map((_, i) => 20_000 + ((i * 13) % 50) * 1_000);
    await Promise.allSettled(bidders.map((b, i) => executeBidAction({ kind: 'auto', auctionId: String(a._id), userId: b.id, maxAmount: maxima[i], idempotencyKey: key() })));
    const after = await Auction.findById(a._id).lean();
    const history = await Bid.find({ auction: a._id }).sort({ seq: 1 }).lean();
    const top = Math.max(...maxima);
    expect(String(after!.leader)).toBe(bidders[maxima.indexOf(top)].id);
    expect(after!.currentPrice).toBeLessThan(top); // pays one increment over the runner-up, not its max
    expect(history[history.length - 1].amount).toBe(after!.currentPrice);
    expect(history.some((h) => h.amount === top)).toBe(false);
  });
});
