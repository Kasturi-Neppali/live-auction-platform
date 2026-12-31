import { Router, type Request } from 'express';
import { z } from 'zod';
import { optionalAuth, requireAuth, userId } from '../middleware/auth.js';
import { bidRateLimit } from '../middleware/rateLimit.js';
import { idParam, parse } from '../middleware/validate.js';
import * as auctions from '../services/auction.service.js';
import { executeBidAction } from '../services/bidding/bidding.service.js';
import { badRequest } from '../utils/errors.js';
import { MAX_PAISE } from '../utils/money.js';

const router = Router();

const idempotencyKey = z.string().trim().min(8).max(100).regex(/^[\w-]+$/, 'Invalid idempotency key');
const amount = z.number().int('Amounts must be whole paise').positive().max(MAX_PAISE);

/** The key may come from the standard header or the body; the header wins. */
function keyFrom(req: Request, body: { idempotencyKey?: string }): string {
  const header = req.get('Idempotency-Key');
  const key = header ?? body.idempotencyKey;
  if (!key) throw badRequest('An Idempotency-Key header or idempotencyKey field is required.');
  return parse(idempotencyKey, key);
}

const actor = (req: Request) => ({ id: userId(req), role: req.auth?.role ?? 'user' });

router.get('/', async (req, res) => {
  res.json(await auctions.listAuctions(parse(auctions.listQuerySchema, req.query)));
});

router.post('/', requireAuth, async (req, res) => {
  const body = parse(auctions.createAuctionSchema, req.body);
  res.status(201).json(await auctions.createAuction(userId(req), body));
});

router.get('/:id', optionalAuth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await auctions.getAuctionDetail(id, req.auth?.sub));
});

router.patch('/:id', requireAuth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await auctions.updateAuction(id, actor(req), parse(auctions.updateAuctionSchema, req.body)));
});

router.post('/:id/publish', requireAuth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await auctions.publishAuction(id, actor(req)));
});

router.post('/:id/cancel', requireAuth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().max(300).optional() }), req.body ?? {});
  res.json(await auctions.cancelAuction(id, actor(req), reason));
});

router.get('/:id/bids', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const q = parse(z.object({ before: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }), req.query);
  res.json({ bids: await auctions.getBidHistory(id, q.before, q.limit) });
});

router.post('/:id/bids', requireAuth, bidRateLimit, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(z.object({ amount, idempotencyKey: idempotencyKey.optional() }), req.body);
  const result = await executeBidAction({ kind: 'bid', auctionId: id, userId: userId(req), amount: body.amount, idempotencyKey: keyFrom(req, body) });
  res.status(result.replayed ? 200 : 201).json(result);
});

router.put('/:id/autobid', requireAuth, bidRateLimit, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(z.object({ maxAmount: amount, idempotencyKey: idempotencyKey.optional() }), req.body);
  res.json(await executeBidAction({ kind: 'auto', auctionId: id, userId: userId(req), maxAmount: body.maxAmount, idempotencyKey: keyFrom(req, body) }));
});

router.delete('/:id/autobid', requireAuth, bidRateLimit, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(z.object({ idempotencyKey: idempotencyKey.optional() }), req.body ?? {});
  res.json(await executeBidAction({ kind: 'cancel_auto', auctionId: id, userId: userId(req), idempotencyKey: keyFrom(req, body) }));
});

router.post('/:id/watch', requireAuth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await auctions.setWatch(id, userId(req), true));
});

router.delete('/:id/watch', requireAuth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await auctions.setWatch(id, userId(req), false));
});

export default router;
