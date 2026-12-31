import crypto from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { env } from '../config/env.js';
import { Auction, type IAuction } from '../models/Auction.js';
import { Payment, type IPayment } from '../models/Payment.js';
import { AppError, conflict, forbidden, notFound } from '../utils/errors.js';
import { formatINR } from '../utils/money.js';
import { bus } from './events.js';
import { createNotifications, publishNotifications } from './notification.service.js';

/** Razorpay signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret), compared in constant time. */
export function verifyRazorpaySignature(orderId: string, paymentId: string, signature: string, secret = env.RAZORPAY_KEY_SECRET): boolean {
  if (!secret || !orderId || !paymentId || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function loadPayable(auctionId: string, buyerId: string): Promise<IAuction> {
  if (!Types.ObjectId.isValid(auctionId)) throw notFound('Auction');
  const auction = await Auction.findById(auctionId).lean<IAuction>();
  if (!auction) throw notFound('Auction');
  if (!auction.winner || String(auction.winner) !== buyerId) throw forbidden('Only the winning bidder can pay for this auction.');
  if (auction.paymentStatus === 'paid') throw conflict('This auction has already been paid for.');
  if (auction.status !== 'ended' || auction.finalPrice === null) throw conflict('This auction is not awaiting payment.');
  return auction;
}

async function createRazorpayOrder(amount: number, receipt: string): Promise<{ id: string }> {
  const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount, currency: 'INR', receipt }),
  });
  if (!res.ok) throw new AppError(502, 'PAYMENT_ERROR', 'Could not start the payment. Please try again.');
  return (await res.json()) as { id: string };
}

export async function createOrder(auctionId: string, buyerId: string) {
  const auction = await loadPayable(auctionId, buyerId);
  const amount = auction.finalPrice as number;
  const provider = env.razorpayEnabled ? 'razorpay' : 'demo';
  let orderId: string;
  if (provider === 'razorpay') {
    orderId = (await createRazorpayOrder(amount, `auction_${auctionId}`)).id;
  } else {
    orderId = `demo_order_${crypto.randomBytes(8).toString('hex')}`;
  }
  await Payment.updateOne(
    { auction: auction._id },
    {
      $set: { orderId, provider, amount, status: 'created' },
      $setOnInsert: { auction: auction._id, buyer: auction.winner, seller: auction.seller, currency: 'INR' },
    },
    { upsert: true },
  );
  return {
    mode: provider,
    orderId,
    amount,
    currency: 'INR' as const,
    keyId: provider === 'razorpay' ? env.RAZORPAY_KEY_ID : null,
    title: auction.title,
  };
}

/** Marks the payment and the auction as paid atomically and notifies both parties exactly once. */
async function markPaid(auctionId: string, buyerId: string, provider: 'razorpay' | 'demo', ids: { orderId: string; paymentId: string; signature?: string }) {
  const session = await mongoose.startSession();
  let notes: Awaited<ReturnType<typeof createNotifications>> = [];
  let payment: IPayment | null = null;
  try {
    await session.withTransaction(async () => {
      const auction = await Auction.findById(auctionId, null, { session }).lean<IAuction>();
      if (!auction || String(auction.winner) !== buyerId) throw forbidden('Only the winning bidder can pay for this auction.');
      const existing = await Payment.findOne({ auction: auction._id }, null, { session }).lean<IPayment>();
      if (!existing || existing.orderId !== ids.orderId) throw new AppError(400, 'PAYMENT_ERROR', 'Payment order not recognised.');
      if (existing.status === 'paid') {
        payment = existing;
        return;
      }
      const upd = await Auction.updateOne(
        { _id: auction._id, status: 'ended', paymentStatus: 'pending' },
        { $set: { status: 'sold', paymentStatus: 'paid' }, $inc: { version: 1 } },
        { session },
      );
      if (upd.modifiedCount !== 1) throw conflict('This auction is not awaiting payment.');
      payment = await Payment.findOneAndUpdate(
        { _id: existing._id },
        { $set: { status: 'paid', provider, paymentId: ids.paymentId, signature: ids.signature, paidAt: new Date() } },
        { session, new: true },
      ).lean<IPayment>();
      notes = await createNotifications(
        [
          {
            user: auction.seller,
            type: 'payment_received',
            title: 'Payment received',
            body: `The buyer paid ${formatINR(existing.amount)} for "${auction.title}".`,
            auction: auction._id,
            dedupeKey: `paid-seller:${auctionId}`,
          },
          {
            user: auction.winner as Types.ObjectId,
            type: 'payment_confirmed',
            title: 'Payment confirmed',
            body: `Your payment of ${formatINR(existing.amount)} for "${auction.title}" is confirmed.`,
            auction: auction._id,
            dedupeKey: `paid-buyer:${auctionId}`,
          },
        ],
        session,
      );
    });
  } finally {
    await session.endSession();
  }
  publishNotifications(notes);
  bus.emit('auction:changed', { auctionId, reason: 'paid' });
  return payment as IPayment | null;
}

export async function verifyRazorpayPayment(buyerId: string, input: { auctionId: string; orderId: string; paymentId: string; signature: string }) {
  if (!env.razorpayEnabled) throw new AppError(400, 'PAYMENT_ERROR', 'Razorpay is not configured on this server.');
  if (!verifyRazorpaySignature(input.orderId, input.paymentId, input.signature)) {
    await Payment.updateOne({ orderId: input.orderId, status: 'created' }, { $set: { status: 'failed' } });
    throw new AppError(400, 'PAYMENT_ERROR', 'Payment verification failed. You have not been charged twice — contact support if money was debited.');
  }
  return markPaid(input.auctionId, buyerId, 'razorpay', input);
}

/** Only available when Razorpay keys are absent. Clearly labelled as a demo in the UI. */
export async function confirmDemoPayment(buyerId: string, auctionId: string, orderId: string) {
  if (env.razorpayEnabled) throw new AppError(400, 'PAYMENT_ERROR', 'Demo payments are disabled when Razorpay is configured.');
  if (!orderId.startsWith('demo_order_')) throw new AppError(400, 'PAYMENT_ERROR', 'Not a demo order.');
  await loadPayable(auctionId, buyerId);
  return markPaid(auctionId, buyerId, 'demo', { orderId, paymentId: `demo_pay_${crypto.randomBytes(8).toString('hex')}` });
}

export function presentPayment(p: IPayment & { auction?: unknown }) {
  const auction = p.auction as { _id?: Types.ObjectId; title?: string; images?: { url: string }[] } | Types.ObjectId | undefined;
  const populated = auction && typeof auction === 'object' && 'title' in auction ? auction : null;
  return {
    id: String(p._id),
    auction: populated
      ? { id: String(populated._id), title: populated.title ?? '', image: populated.images?.[0]?.url ?? null }
      : { id: String(auction), title: '', image: null },
    amount: p.amount,
    currency: p.currency,
    provider: p.provider,
    status: p.status,
    paymentId: p.paymentId ?? null,
    paidAt: p.paidAt ? p.paidAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
  };
}
