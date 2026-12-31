import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Auction } from '../src/models/Auction.js';
import { Bid } from '../src/models/Bid.js';
import { Notification } from '../src/models/Notification.js';
import { executeBidAction } from '../src/services/bidding/bidding.service.js';
import { app, auth, connectTestDb, createLiveAuction, createUser, disconnectTestDb, key, request } from './helpers.js';

beforeAll(() => connectTestDb('bidding'));
afterAll(() => disconnectTestDb());

const bid = (token: string, auctionId: string, amount: number, k = key()) =>
  request(app).post(`/api/auctions/${auctionId}/bids`).set(auth(token)).send({ amount, idempotencyKey: k });
const autobid = (token: string, auctionId: string, maxAmount: number) =>
  request(app).put(`/api/auctions/${auctionId}/autobid`).set(auth(token)).send({ maxAmount, idempotencyKey: key() });

describe('bid validation', () => {
  it('rejects bids below the minimum and reports the minimum', async () => {
    const seller = await createUser();
    const b = await createUser();
    const a = await createLiveAuction(seller.id, { startingPrice: 10_000, minIncrement: 1_000 });
    const low = await bid(b.token, String(a._id), 9_000);
    expect(low.status).toBe(422);
    expect(low.body.error.details).toMatchObject({ reason: 'BID_TOO_LOW', minNextBid: 10_000 });
    expect((await bid(b.token, String(a._id), 10_000)).status).toBe(201);
    const c = await createUser();
    expect((await bid(c.token, String(a._id), 10_500)).body.error.details.minNextBid).toBe(11_000);
  });

  it('rejects fractional paise, negative and absurd amounts', async () => {
    const seller = await createUser();
    const b = await createUser();
    const a = await createLiveAuction(seller.id);
    expect((await bid(b.token, String(a._id), 10_000.5)).status).toBe(400);
    expect((await bid(b.token, String(a._id), -5)).status).toBe(400);
    expect((await bid(b.token, String(a._id), 1e15)).status).toBe(400);
  });

  it('rejects bids before start and after end (server clock decides)', async () => {
    const seller = await createUser();
    const b = await createUser();
    const future = await createLiveAuction(seller.id, { startInMs: 60_000, endInMs: 3_600_000 });
    expect((await bid(b.token, String(future._id), 10_000)).body.error.details.reason).toBe('AUCTION_NOT_STARTED');
    const past = await createLiveAuction(seller.id, { startInMs: -3_600_000, endInMs: -1_000 });
    expect((await bid(b.token, String(past._id), 10_000)).body.error.details.reason).toBe('AUCTION_ENDED');
  });

  it('the leader cannot bid against themselves', async () => {
    const seller = await createUser();
    const b = await createUser();
    const a = await createLiveAuction(seller.id);
    await bid(b.token, String(a._id), 10_000);
    expect((await bid(b.token, String(a._id), 20_000)).body.error.details.reason).toBe('ALREADY_LEADING');
  });

  it('notifies the previous leader when they are outbid', async () => {
    const seller = await createUser();
    const b1 = await createUser();
    const b2 = await createUser();
    const a = await createLiveAuction(seller.id);
    await bid(b1.token, String(a._id), 10_000);
    await bid(b2.token, String(a._id), 12_000);
    const notes = await Notification.find({ user: b1.user._id, type: 'outbid' }).lean();
    expect(notes).toHaveLength(1);
  });
});

describe('auto-bidding through the service', () => {
  it('equal maximums: the earlier one wins, and the price matches the history', async () => {
    const seller = await createUser();
    const early = await createUser();
    const late = await createUser();
    const a = await createLiveAuction(seller.id, { startingPrice: 10_000, minIncrement: 1_000 });
    expect((await autobid(early.token, String(a._id), 50_000)).status).toBe(200);
    const res = await autobid(late.token, String(a._id), 50_000);
    expect(res.status).toBe(200);
    expect(res.body.isLeader).toBe(false);
    const after = await Auction.findById(a._id).lean();
    expect(String(after?.leader)).toBe(early.id);
    expect(after?.currentPrice).toBe(50_000);
    const last = await Bid.findOne({ auction: a._id }).sort({ seq: -1 }).lean();
    expect(last?.amount).toBe(after?.currentPrice);
    expect(String(last?.bidder)).toBe(early.id);
  });

  it('never reveals a maximum to other users', async () => {
    const seller = await createUser();
    const owner = await createUser();
    const spy = await createUser();
    const a = await createLiveAuction(seller.id, { startingPrice: 10_000 });
    await autobid(owner.token, String(a._id), 987_600);
    await bid(spy.token, String(a._id), 20_000);

    const asSpy = await request(app).get(`/api/auctions/${a._id}`).set(auth(spy.token));
    expect(JSON.stringify(asSpy.body)).not.toContain('987600');
    expect(asSpy.body.viewer.myAutoBid).toBeNull();
    const anon = await request(app).get(`/api/auctions/${a._id}`);
    expect(JSON.stringify(anon.body)).not.toContain('987600');
    const history = await request(app).get(`/api/auctions/${a._id}/bids`);
    expect(JSON.stringify(history.body)).not.toContain('987600');

    const asOwner = await request(app).get(`/api/auctions/${a._id}`).set(auth(owner.token));
    expect(asOwner.body.viewer.myAutoBid).toEqual({ maxAmount: 987_600, active: true });
    expect(asOwner.body.auction.currentPrice).toBe(21_000);
  });
});

describe('anti-sniping', () => {
  it('a bid in the last 30 seconds extends the end so 30 seconds remain', async () => {
    const seller = await createUser();
    const b = await createUser();
    const a = await createLiveAuction(seller.id, { endInMs: 10_000 });
    const before = Date.now();
    const res = await bid(b.token, String(a._id), 10_000);
    expect(res.body.extended).toBe(true);
    const after = await Auction.findById(a._id).lean();
    const remaining = after!.endTime.getTime() - before;
    expect(remaining).toBeGreaterThanOrEqual(29_000);
    expect(remaining).toBeLessThanOrEqual(31_500);
    expect(after?.extensionCount).toBe(1);
    expect(after?.originalEndTime.getTime()).toBe(a.endTime.getTime());
  });

  it('a bid with more than 30 seconds left does not extend', async () => {
    const seller = await createUser();
    const b = await createUser();
    const a = await createLiveAuction(seller.id, { endInMs: 120_000 });
    const res = await bid(b.token, String(a._id), 10_000);
    expect(res.body.extended).toBe(false);
    expect((await Auction.findById(a._id).lean())?.endTime.getTime()).toBe(a.endTime.getTime());
  });
});

describe('idempotency', () => {
  it('retrying the same request key never creates a second bid', async () => {
    const seller = await createUser();
    const b = await createUser();
    const a = await createLiveAuction(seller.id);
    const k = key();
    const first = await bid(b.token, String(a._id), 10_000, k);
    const second = await bid(b.token, String(a._id), 10_000, k);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
    expect(second.body.newBids).toEqual(first.body.newBids);
    expect(await Bid.countDocuments({ auction: a._id })).toBe(1);
  });

  it('concurrent duplicates with one key still produce exactly one bid', async () => {
    const seller = await createUser();
    const b = await createUser();
    const a = await createLiveAuction(seller.id);
    const k = key();
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => executeBidAction({ kind: 'bid', auctionId: String(a._id), userId: b.id, amount: 10_000, idempotencyKey: k })),
    );
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await Bid.countDocuments({ auction: a._id })).toBe(1);
  });

  it('reusing a key for a different amount is refused', async () => {
    const seller = await createUser();
    const b = await createUser();
    const a = await createLiveAuction(seller.id);
    const k = key();
    await bid(b.token, String(a._id), 10_000, k);
    const res = await bid(b.token, String(a._id), 15_000, k);
    expect(res.body.error.details.reason).toBe('IDEMPOTENCY_MISMATCH');
  });

  it('the Idempotency-Key header is accepted', async () => {
    const seller = await createUser();
    const b = await createUser();
    const a = await createLiveAuction(seller.id);
    const k = key();
    const send = () => request(app).post(`/api/auctions/${a._id}/bids`).set(auth(b.token)).set('Idempotency-Key', k).send({ amount: 10_000 });
    expect((await send()).status).toBe(201);
    expect((await send()).body.replayed).toBe(true);
  });
});
