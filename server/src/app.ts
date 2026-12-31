import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { sanitizeInput } from './middleware/validate.js';
import adminRoutes from './routes/admin.routes.js';
import auctionRoutes from './routes/auctions.routes.js';
import authRoutes from './routes/auth.routes.js';
import categoryRoutes from './routes/categories.routes.js';
import meRoutes from './routes/me.routes.js';
import metaRoutes from './routes/meta.routes.js';
import notificationRoutes from './routes/notifications.routes.js';
import paymentRoutes from './routes/payments.routes.js';
import ratingRoutes from './routes/ratings.routes.js';
import reportRoutes from './routes/reports.routes.js';
import uploadRoutes from './routes/uploads.routes.js';
import userRoutes from './routes/users.routes.js';
import { UPLOAD_DIR } from './services/upload.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SEED_IMAGE_DIR = path.resolve(here, '../seed-images');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);

  app.use(
    helmet({
      // Images are served to the client app on another origin.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin(origin, cb) {
        // Non-browser clients (curl, server-to-server) send no Origin header.
        if (!origin || env.clientOrigins.includes(origin.replace(/\/$/, ''))) return cb(null, true);
        cb(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
      exposedHeaders: ['X-Server-Time'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(sanitizeInput);
  app.use((_req, res, next) => {
    res.setHeader('X-Server-Time', String(Date.now()));
    next();
  });

  const staticOpts = { maxAge: '7d', immutable: true, fallthrough: false, index: false, dotfiles: 'deny' as const };
  app.use('/uploads', express.static(UPLOAD_DIR, staticOpts));
  app.use('/seed-images', express.static(SEED_IMAGE_DIR, staticOpts));

  app.get('/', (_req, res) => res.json({ name: 'live-auction-platform API', docs: '/api/meta/health' }));
  app.use('/api', apiLimiter);
  app.use('/api/meta', metaRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/auctions', auctionRoutes);
  app.use('/api/categories', categoryRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/me', meRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/ratings', ratingRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api/admin', adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
