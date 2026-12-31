import { Router } from 'express';
import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import { requireAuth, userId } from '../middleware/auth.js';
import { objectId, parse } from '../middleware/validate.js';
import { Auction, type IAuction } from '../models/Auction.js';
import { Payment } from '../models/Payment.js';
import { Rating } from '../models/Rating.js';
import { User } from '../models/User.js';
import { conflict, forbidden, notFound } from '../utils/errors.js';

const router = Router();

router.post('/', requireAuth, async (req, res) => {
  const body = parse(
    z.object({ auctionId: objectId, score: z.number().int().min(1).max(5), comment: z.string().trim().max(600).default('') }),
    req.body,
  );
  const buyer = userId(req);
  const auction = await Auction.findById(body.auctionId).lean<IAuction>();
  if (!auction) throw notFound('Auction');
  // Only buyers who actually completed payment may rate the seller.
  const paid = await Payment.exists({ auction: auction._id, buyer, status: 'paid' });
  if (!paid || String(auction.winner) !== buyer) throw forbidden('Only buyers who completed payment can rate this seller.');
  if (await Rating.exists({ auction: auction._id })) throw conflict('You have already rated this purchase.');

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await Rating.create([{ auction: auction._id, seller: auction.seller, buyer, score: body.score, comment: body.comment }], { session });
      const [agg] = await Rating.aggregate<{ avg: number; count: number }>([
        { $match: { seller: new Types.ObjectId(String(auction.seller)) } },
        { $group: { _id: null, avg: { $avg: '$score' }, count: { $sum: 1 } } },
      ]).session(session);
      await User.updateOne({ _id: auction.seller }, { $set: { ratingAvg: Math.round((agg?.avg ?? 0) * 10) / 10, ratingCount: agg?.count ?? 0 } }, { session });
    });
  } finally {
    await session.endSession();
  }
  res.status(201).json({ ok: true });
});

router.get('/mine', requireAuth, async (req, res) => {
  const ratings = await Rating.find({ buyer: userId(req) }, { auction: 1, score: 1 }).lean();
  res.json({ ratings: ratings.map((r) => ({ auctionId: String(r.auction), score: r.score })) });
});

export default router;
