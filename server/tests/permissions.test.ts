import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Auction } from '../src/models/Auction.js';
import { app, auth, connectTestDb, createCategory, createLiveAuction, createUser, disconnectTestDb, key, request } from './helpers.js';

beforeAll(() => connectTestDb('perm'));
afterAll(() => disconnectTestDb());

const validAuction = async () => {
  const cat = await createCategory();
  return {
    title: 'Vintage desk lamp',
    description: 'Brass desk lamp in working order, rewired last year.',
    categoryId: String(cat._id),
    condition: 'good',
    images: [{ url: '/seed-images/teal-lamp-1.jpg' }],
    startingPrice: 50_000,
    minIncrement: 5_000,
    endTime: new Date(Date.now() + 3_600_000).toISOString(),
  };
};

describe('permissions', () => {
  it('a seller can never bid on their own auction (REST)', async () => {
    const seller = await createUser();
    const a = await createLiveAuction(seller.id);
    const res = await request(app).post(`/api/auctions/${a._id}/bids`).set(auth(seller.token)).send({ amount: 10_000, idempotencyKey: key() });
    expect(res.status).toBe(422);
    expect(res.body.error.details.reason).toBe('OWN_AUCTION');
    const auto = await request(app).put(`/api/auctions/${a._id}/autobid`).set(auth(seller.token)).send({ maxAmount: 50_000, idempotencyKey: key() });
    expect(auto.body.error.details.reason).toBe('OWN_AUCTION');
  });

  it('bidding requires authentication', async () => {
    const seller = await createUser();
    const a = await createLiveAuction(seller.id);
    expect((await request(app).post(`/api/auctions/${a._id}/bids`).send({ amount: 10_000, idempotencyKey: key() })).status).toBe(401);
  });

  it('suspended users cannot bid even with a valid token', async () => {
    const seller = await createUser();
    const banned = await createUser({ status: 'suspended' });
    const a = await createLiveAuction(seller.id);
    const res = await request(app).post(`/api/auctions/${a._id}/bids`).set(auth(banned.token)).send({ amount: 10_000, idempotencyKey: key() });
    expect(res.body.error.details.reason).toBe('ACCOUNT_SUSPENDED');
  });

  it('only the owner can edit; editing and cancelling stop after the first bid', async () => {
    const seller = await createUser();
    const other = await createUser();
    const create = await request(app).post('/api/auctions').set(auth(seller.token)).send(await validAuction());
    expect(create.status).toBe(201);
    const id = create.body.auction.id;
    expect(create.body.auction.status).toBe('live');

    expect((await request(app).patch(`/api/auctions/${id}`).set(auth(other.token)).send({ title: 'Hijacked title' })).status).toBe(403);
    expect((await request(app).patch(`/api/auctions/${id}`).set(auth(seller.token)).send({ title: 'Brass desk lamp' })).status).toBe(200);

    const bid = await request(app).post(`/api/auctions/${id}/bids`).set(auth(other.token)).send({ amount: 50_000, idempotencyKey: key() });
    expect(bid.status).toBe(201);

    expect((await request(app).patch(`/api/auctions/${id}`).set(auth(seller.token)).send({ title: 'Changed after bid' })).status).toBe(409);
    expect((await request(app).post(`/api/auctions/${id}/cancel`).set(auth(seller.token)).send({})).status).toBe(409);
  });

  it('a seller can cancel before any bid; bids are then refused', async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const a = await createLiveAuction(seller.id);
    const res = await request(app).post(`/api/auctions/${a._id}/cancel`).set(auth(seller.token)).send({});
    expect(res.status).toBe(200);
    expect(res.body.auction.status).toBe('cancelled');
    const bid = await request(app).post(`/api/auctions/${a._id}/bids`).set(auth(buyer.token)).send({ amount: 10_000, idempotencyKey: key() });
    expect(bid.body.error.details.reason).toBe('AUCTION_NOT_LIVE');
  });

  it('admin routes require the admin role', async () => {
    const user = await createUser();
    const admin = await createUser({ role: 'admin' });
    expect((await request(app).get('/api/admin/stats').set(auth(user.token))).status).toBe(403);
    expect((await request(app).get('/api/admin/stats').set(auth(admin.token))).status).toBe(200);
  });

  it('admins can cancel auctions that already have bids', async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const admin = await createUser({ role: 'admin' });
    const a = await createLiveAuction(seller.id);
    await request(app).post(`/api/auctions/${a._id}/bids`).set(auth(buyer.token)).send({ amount: 10_000, idempotencyKey: key() });
    const res = await request(app).post(`/api/admin/auctions/${a._id}/cancel`).set(auth(admin.token)).send({ reason: 'Counterfeit' });
    expect(res.status).toBe(200);
    expect((await Auction.findById(a._id).lean())?.status).toBe('cancelled');
  });

  it('rejects images that did not come from the upload pipeline', async () => {
    const seller = await createUser();
    const body = { ...(await validAuction()), images: [{ url: 'https://evil.example.com/x.jpg' }] };
    const res = await request(app).post('/api/auctions').set(auth(seller.token)).send(body);
    expect(res.status).toBe(400);
  });

  it('drafts are invisible to everyone but the seller', async () => {
    const seller = await createUser();
    const other = await createUser();
    const res = await request(app).post('/api/auctions').set(auth(seller.token)).send({ ...(await validAuction()), publish: false });
    const id = res.body.auction.id;
    expect(res.body.auction.status).toBe('draft');
    expect((await request(app).get(`/api/auctions/${id}`).set(auth(other.token))).status).toBe(404);
    expect((await request(app).get(`/api/auctions/${id}`).set(auth(seller.token))).status).toBe(200);
  });
});
