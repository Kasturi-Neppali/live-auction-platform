import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Auction } from '../src/models/Auction.js';
import { AutoBid } from '../src/models/AutoBid.js';
import { Notification } from '../src/models/Notification.js';
import { executeBidAction } from '../src/services/bidding/bidding.service.js';
import { closeAuction, closeDueAuctions, sweep } from '../src/workers/auctionCloser.js';
import { connectTestDb, createLiveAuction, createUser, disconnectTestDb, key } from './helpers.js';

beforeAll(() => connectTestDb('closer'));
afterAll(() => disconnectTestDb());

async function auctionWithBids(endInMs: number, reservePrice: number | null = null) {
  const seller = await createUser();
  const b1 = await createUser();
  const b2 = await createUser();
  const a = await createLiveAuction(seller.id, { endInMs: 3_600_000, reservePrice });
  await executeBidAction({ kind: 'bid', auctionId: String(a._id), userId: b1.id, amount: 10_000, idempotencyKey: key() });
  await executeBidAction({ kind: 'auto', auctionId: String(a._id), userId: b2.id, maxAmount: 30_000, idempotencyKey: key() });
  // Move the end into the past/future directly, simulating time passing.
  await Auction.updateOne({ _id: a._id }, { $set: { endTime: new Date(Date.now() + endInMs) } });
  return { a, seller, b1, b2 };
}

describe('auction closing worker', () => {
  it('closes a finished auction with a winner, pending payment, and notifies once', async () => {
    const { a, seller, b1, b2 } = await auctionWithBids(-1_000);
    expect(await closeAuction(a._id)).toBe(true);
    const closed = await Auction.findById(a._id).lean();
    expect(closed?.status).toBe('ended');
    expect(String(closed?.winner)).toBe(b2.id);
    expect(closed?.finalPrice).toBe(11_000);
    expect(closed?.paymentStatus).toBe('pending');
    expect(await AutoBid.countDocuments({ auction: a._id, active: true })).toBe(0);
    expect(await Notification.countDocuments({ user: b2.user._id, type: 'won' })).toBe(1);
    expect(await Notification.countDocuments({ user: seller.user._id, type: 'sold' })).toBe(1);
    expect(await Notification.countDocuments({ user: b1.user._id, type: 'lost' })).toBe(1);
  });

  it('is safe to run twice, and concurrently', async () => {
    const { a, b2 } = await auctionWithBids(-1_000);
    const results = await Promise.all([closeAuction(a._id), closeAuction(a._id), closeDueAuctions(), sweep()]);
    expect(results.filter((r) => r === true || (typeof r === 'number' && r > 0) || (typeof r === 'object' && r.closed > 0)).length).toBe(1);
    expect(await closeAuction(a._id)).toBe(false);
    expect(await Notification.countDocuments({ user: b2.user._id, type: 'won', auction: a._id })).toBe(1);
  });

  it('does not close an auction that has not ended', async () => {
    const { a } = await auctionWithBids(60_000);
    expect(await closeAuction(a._id)).toBe(false);
    expect((await Auction.findById(a._id).lean())?.status).toBe('live');
  });

  it('marks auctions with no bids, or below reserve, as unsold', async () => {
    const seller = await createUser();
    const empty = await createLiveAuction(seller.id, { endInMs: -500 });
    expect(await closeAuction(empty._id)).toBe(true);
    expect((await Auction.findById(empty._id).lean())?.status).toBe('unsold');

    const { a } = await auctionWithBids(-1_000, 500_000);
    await closeAuction(a._id);
    const r = await Auction.findById(a._id).lean();
    expect(r?.status).toBe('unsold');
    expect(r?.winner).toBeNull();
  });

  it('restart recovery: auctions that ended while the server was down are closed on the first sweep', async () => {
    // Simulate downtime: several live auctions whose end passed long ago, never processed by a worker.
    const seller = await createUser();
    const stale = await Promise.all([
      createLiveAuction(seller.id, { startInMs: -7_200_000, endInMs: -3_600_000 }),
      createLiveAuction(seller.id, { startInMs: -7_200_000, endInMs: -60_000 }),
      createLiveAuction(seller.id, { startInMs: -7_200_000, endInMs: -1 }),
    ]);
    // A scheduled auction whose start time passed during the downtime becomes live.
    const scheduled = await createLiveAuction(seller.id, { startInMs: 60_000, endInMs: 3_600_000 });
    await Auction.updateOne({ _id: scheduled._id }, { $set: { startTime: new Date(Date.now() - 1_000) } });

    const result = await sweep(); // what startAuctionWorker() runs immediately on boot
    expect(result.closed).toBeGreaterThanOrEqual(3);
    for (const s of stale) expect((await Auction.findById(s._id).lean())?.status).toBe('unsold');
    expect((await Auction.findById(scheduled._id).lean())?.status).toBe('live');
  });

  it('a bid cannot sneak in after the end even if the worker has not run yet', async () => {
    const { a } = await auctionWithBids(-10);
    const late = await createUser();
    await expect(executeBidAction({ kind: 'bid', auctionId: String(a._id), userId: late.id, amount: 1_000_000, idempotencyKey: key() })).rejects.toMatchObject({
      details: { reason: 'AUCTION_ENDED' },
    });
  });
});
