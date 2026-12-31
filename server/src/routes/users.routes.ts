import { Router } from 'express';
import { idParam, parse } from '../middleware/validate.js';
import { Auction } from '../models/Auction.js';
import { Rating } from '../models/Rating.js';
import { User } from '../models/User.js';
import { presentAuctionCard, type AuctionDocLike } from '../services/presenters.js';
import { bidderAlias } from '../utils/alias.js';
import { notFound } from '../utils/errors.js';

const router = Router();

/** Public seller profile. Never exposes email or role details beyond what a buyer needs. */
router.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const user = await User.findById(id).lean();
  if (!user || user.status !== 'active') throw notFound('User');
  const now = new Date();
  const [listings, ratings, soldCount] = await Promise.all([
    Auction.find({ seller: user._id, status: { $in: ['live', 'scheduled'] }, endTime: { $gt: now } })
      .sort({ endTime: 1 })
      .limit(24)
      .populate([{ path: 'category', select: 'name slug' }, { path: 'seller', select: 'name' }, { path: 'leader', select: 'name' }])
      .lean<AuctionDocLike[]>(),
    Rating.find({ seller: user._id }).sort({ createdAt: -1 }).limit(20).populate('buyer', 'name').populate('auction', 'title').lean(),
    Auction.countDocuments({ seller: user._id, status: 'sold' }),
  ]);
  res.json({
    user: {
      id: String(user._id),
      name: user.name,
      city: user.city ?? null,
      bio: user.bio ?? null,
      memberSince: user.createdAt.toISOString(),
      ratingAvg: user.ratingAvg,
      ratingCount: user.ratingCount,
      soldCount,
    },
    listings: listings.map((l) => presentAuctionCard(l)),
    ratings: ratings.map((r) => {
      const buyer = r.buyer as unknown as { name?: string } | null;
      const auction = r.auction as unknown as { _id: unknown; title?: string } | null;
      return {
        id: String(r._id),
        score: r.score,
        comment: r.comment,
        buyer: bidderAlias(buyer?.name ?? 'Buyer'),
        auction: auction ? { id: String(auction._id), title: auction.title ?? '' } : null,
        createdAt: r.createdAt.toISOString(),
      };
    }),
  });
});

export default router;
