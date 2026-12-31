import { Router } from 'express';
import type { FilterQuery } from 'mongoose';
import { z } from 'zod';
import { requireAuth, userId } from '../middleware/auth.js';
import { idParam, parse } from '../middleware/validate.js';
import { Notification, type INotification } from '../models/Notification.js';
import { presentNotification } from '../services/presenters.js';
import { notFound } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const q = parse(z.object({ before: z.coerce.date().optional(), limit: z.coerce.number().int().min(1).max(50).default(20), unread: z.enum(['true', 'false']).optional() }), req.query);
  const filter: FilterQuery<INotification> = { user: userId(req) };
  if (q.before) filter.createdAt = { $lt: q.before };
  if (q.unread === 'true') filter.read = false;
  const [items, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(q.limit + 1).lean(),
    Notification.countDocuments({ user: userId(req), read: false }),
  ]);
  const hasMore = items.length > q.limit;
  res.json({ items: items.slice(0, q.limit).map(presentNotification), unreadCount, hasMore });
});

router.get('/unread-count', async (req, res) => {
  res.json({ unreadCount: await Notification.countDocuments({ user: userId(req), read: false }) });
});

router.post('/read-all', async (req, res) => {
  await Notification.updateMany({ user: userId(req), read: false }, { $set: { read: true } });
  res.json({ ok: true });
});

router.post('/:id/read', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const r = await Notification.updateOne({ _id: id, user: userId(req) }, { $set: { read: true } });
  if (r.matchedCount === 0) throw notFound('Notification');
  res.json({ ok: true });
});

export default router;
