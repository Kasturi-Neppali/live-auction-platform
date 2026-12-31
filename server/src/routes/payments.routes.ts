import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, userId } from '../middleware/auth.js';
import { objectId, parse } from '../middleware/validate.js';
import { Payment, type IPayment } from '../models/Payment.js';
import * as payments from '../services/payment.service.js';

const router = Router();
router.use(requireAuth);

router.post('/:auctionId/order', async (req, res) => {
  const { auctionId } = parse(z.object({ auctionId: objectId }), req.params);
  res.json(await payments.createOrder(auctionId, userId(req)));
});

router.post('/verify', async (req, res) => {
  const body = parse(
    z.object({
      auctionId: objectId,
      orderId: z.string().min(1).max(100),
      paymentId: z.string().min(1).max(100),
      signature: z.string().min(1).max(200),
    }),
    req.body,
  );
  const p = await payments.verifyRazorpayPayment(userId(req), body);
  res.json({ ok: true, payment: p ? payments.presentPayment(p) : null });
});

router.post('/:auctionId/demo-confirm', async (req, res) => {
  const { auctionId } = parse(z.object({ auctionId: objectId }), req.params);
  const { orderId } = parse(z.object({ orderId: z.string().min(1).max(100) }), req.body);
  const p = await payments.confirmDemoPayment(userId(req), auctionId, orderId);
  res.json({ ok: true, payment: p ? payments.presentPayment(p) : null });
});

router.get('/mine', async (req, res) => {
  const list = await Payment.find({ buyer: userId(req) }).sort({ createdAt: -1 }).limit(100).populate('auction', 'title images').lean<IPayment[]>();
  res.json({ payments: list.map(payments.presentPayment) });
});

export default router;
