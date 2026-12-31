import crypto from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { Auction } from '../src/models/Auction.js';
import { Notification } from '../src/models/Notification.js';
import { Payment } from '../src/models/Payment.js';
import { User } from '../src/models/User.js';
import { verifyRazorpaySignature } from '../src/services/payment.service.js';
import { app, auth, connectTestDb, createLiveAuction, createUser, disconnectTestDb, request } from './helpers.js';

beforeAll(() => connectTestDb('payments'));
afterAll(() => disconnectTestDb());
afterEach(() => {
  env.razorpayEnabled = false;
  env.RAZORPAY_KEY_ID = '';
  env.RAZORPAY_KEY_SECRET = '';
});

async function wonAuction() {
  const seller = await createUser();
  const buyer = await createUser();
  const other = await createUser();
  const a = await createLiveAuction(seller.id);
  await Auction.updateOne(
    { _id: a._id },
    { $set: { status: 'ended', winner: buyer.user._id, leader: buyer.user._id, finalPrice: 25_000, currentPrice: 25_000, bidCount: 3, paymentStatus: 'pending', closedAt: new Date() } },
  );
  return { a, seller, buyer, other, id: String(a._id) };
}

describe('Razorpay signature verification', () => {
  it('accepts only HMAC_SHA256(order|payment) signed with the secret', () => {
    const sig = crypto.createHmac('sha256', 'sek').update('order_1|pay_1').digest('hex');
    expect(verifyRazorpaySignature('order_1', 'pay_1', sig, 'sek')).toBe(true);
    expect(verifyRazorpaySignature('order_1', 'pay_2', sig, 'sek')).toBe(false);
    expect(verifyRazorpaySignature('order_1', 'pay_1', sig, 'other')).toBe(false);
    expect(verifyRazorpaySignature('order_1', 'pay_1', 'deadbeef', 'sek')).toBe(false);
  });

  it('verifies a Razorpay payment server-side and rejects a forged one', async () => {
    env.razorpayEnabled = true;
    env.RAZORPAY_KEY_ID = 'rzp_test_x';
    env.RAZORPAY_KEY_SECRET = 'test_secret_value';
    const { a, buyer, seller, id } = await wonAuction();
    await Payment.create({ auction: a._id, buyer: buyer.user._id, seller: seller.user._id, amount: 25_000, provider: 'razorpay', orderId: 'order_abc', status: 'created' });

    const forged = await request(app).post('/api/payments/verify').set(auth(buyer.token)).send({ auctionId: id, orderId: 'order_abc', paymentId: 'pay_1', signature: 'f'.repeat(64) });
    expect(forged.status).toBe(400);
    expect((await Auction.findById(a._id).lean())?.paymentStatus).toBe('pending');

    // The forged attempt marked the order failed; a genuine retry creates a fresh order in real life. Reset here.
    await Payment.updateOne({ orderId: 'order_abc' }, { $set: { status: 'created' } });
    const signature = crypto.createHmac('sha256', 'test_secret_value').update('order_abc|pay_real').digest('hex');
    const ok = await request(app).post('/api/payments/verify').set(auth(buyer.token)).send({ auctionId: id, orderId: 'order_abc', paymentId: 'pay_real', signature });
    expect(ok.status).toBe(200);
    const after = await Auction.findById(a._id).lean();
    expect(after?.status).toBe('sold');
    expect(after?.paymentStatus).toBe('paid');
    expect(await Notification.countDocuments({ user: seller.user._id, type: 'payment_received' })).toBe(1);
    // Verifying the same payment again is harmless (no duplicate notification).
    await request(app).post('/api/payments/verify').set(auth(buyer.token)).send({ auctionId: id, orderId: 'order_abc', paymentId: 'pay_real', signature });
    expect(await Notification.countDocuments({ user: seller.user._id, type: 'payment_received' })).toBe(1);
  });
});

describe('demo payments and ratings', () => {
  it('only the winner can pay, then rate the seller once', async () => {
    const { buyer, other, seller, id } = await wonAuction();
    expect((await request(app).post(`/api/payments/${id}/order`).set(auth(other.token))).status).toBe(403);

    // Rating before payment is refused.
    expect((await request(app).post('/api/ratings').set(auth(buyer.token)).send({ auctionId: id, score: 5 })).status).toBe(403);

    const order = await request(app).post(`/api/payments/${id}/order`).set(auth(buyer.token));
    expect(order.status).toBe(200);
    expect(order.body.mode).toBe('demo');
    const paid = await request(app).post(`/api/payments/${id}/demo-confirm`).set(auth(buyer.token)).send({ orderId: order.body.orderId });
    expect(paid.status).toBe(200);
    expect(paid.body.payment.status).toBe('paid');
    expect((await request(app).post(`/api/payments/${id}/order`).set(auth(buyer.token))).status).toBe(409);

    expect((await request(app).post('/api/ratings').set(auth(other.token)).send({ auctionId: id, score: 1 })).status).toBe(403);
    expect((await request(app).post('/api/ratings').set(auth(buyer.token)).send({ auctionId: id, score: 4, comment: 'Great' })).status).toBe(201);
    expect((await request(app).post('/api/ratings').set(auth(buyer.token)).send({ auctionId: id, score: 5 })).status).toBe(409);
    const s = await User.findById(seller.user._id).lean();
    expect(s?.ratingAvg).toBe(4);
    expect(s?.ratingCount).toBe(1);
  });

  it('demo confirmation is disabled when Razorpay is configured', async () => {
    const { buyer, id } = await wonAuction();
    const order = await request(app).post(`/api/payments/${id}/order`).set(auth(buyer.token));
    env.razorpayEnabled = true;
    const res = await request(app).post(`/api/payments/${id}/demo-confirm`).set(auth(buyer.token)).send({ orderId: order.body.orderId });
    expect(res.status).toBe(400);
  });
});
