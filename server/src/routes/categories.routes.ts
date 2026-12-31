import { Router } from 'express';
import { Auction } from '../models/Auction.js';
import { Category } from '../models/Category.js';

const router = Router();

export async function categoriesWithCounts(includeInactive = false) {
  const now = new Date();
  const [cats, counts] = await Promise.all([
    Category.find(includeInactive ? {} : { active: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    Auction.aggregate<{ _id: unknown; live: number; total: number }>([
      { $match: { status: { $nin: ['draft', 'cancelled'] } } },
      {
        $group: {
          _id: '$category',
          total: { $sum: 1 },
          live: { $sum: { $cond: [{ $and: [{ $in: ['$status', ['live', 'scheduled']] }, { $lte: ['$startTime', now] }, { $gt: ['$endTime', now] }] }, 1, 0] } },
        },
      },
    ]),
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c]));
  return cats.map((c) => ({
    id: String(c._id),
    name: c.name,
    slug: c.slug,
    description: c.description,
    icon: c.icon,
    imageUrl: c.imageUrl ?? null,
    active: c.active,
    sortOrder: c.sortOrder,
    liveCount: byId.get(String(c._id))?.live ?? 0,
    totalCount: byId.get(String(c._id))?.total ?? 0,
  }));
}

router.get('/', async (_req, res) => {
  res.json({ categories: await categoriesWithCounts() });
});

export default router;
