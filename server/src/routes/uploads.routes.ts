import { Router } from 'express';
import multer from 'multer';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { RateLimiter } from '../utils/rateLimiter.js';
import { AppError, badRequest } from '../utils/errors.js';
import { ALLOWED_MIME, storeImage } from '../services/upload.service.js';

const router = Router();
const uploadLimiter = new RateLimiter(30, 10 * 60_000);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, cb) => {
    if ((ALLOWED_MIME as readonly string[]).includes(file.mimetype)) cb(null, true);
    else cb(badRequest('Only JPEG, PNG or WebP images are allowed.'));
  },
});

router.post('/', requireAuth, (req, _res, next) => {
  if (uploadLimiter.take(`upload:${req.auth?.sub}`) > 0) return next(new AppError(429, 'RATE_LIMITED', 'Too many uploads. Please wait a few minutes.'));
  next();
}, upload.array('images', 8), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) throw badRequest('Choose at least one image.');
  const images = [];
  for (const f of files) images.push(await storeImage(f));
  res.status(201).json({ images });
});

export default router;
