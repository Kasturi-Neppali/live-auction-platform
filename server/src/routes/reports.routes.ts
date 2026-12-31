import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, userId } from '../middleware/auth.js';
import { objectId, parse } from '../middleware/validate.js';
import { Auction } from '../models/Auction.js';
import { REPORT_REASONS, Report } from '../models/Report.js';
import { conflict, notFound } from '../utils/errors.js';

const router = Router();

router.post('/', requireAuth, async (req, res) => {
  const body = parse(z.object({ auctionId: objectId, reason: z.enum(REPORT_REASONS), details: z.string().trim().max(1000).default('') }), req.body);
  if (!(await Auction.exists({ _id: body.auctionId }))) throw notFound('Auction');
  try {
    await Report.create({ auction: body.auctionId, reporter: userId(req), reason: body.reason, details: body.details });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict('You have already reported this auction.');
    throw err;
  }
  res.status(201).json({ ok: true });
});

export default router;
