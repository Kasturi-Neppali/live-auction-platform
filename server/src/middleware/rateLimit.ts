import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { RateLimiter } from '../utils/rateLimiter.js';

const handler = (_req: Request, res: Response) =>
  res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a moment and try again.' } });

/** Login / register brute-force protection, keyed by IP + email. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.RATE_LIMIT_LOGIN_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}|${String((req.body as { email?: unknown })?.email ?? '').toLowerCase()}`,
  handler,
});

/** General API ceiling per IP. */
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.isTest ? 100_000 : 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
});

/** Shared by REST and sockets so a user cannot bypass the bid limit by switching transport. */
export const bidLimiter = new RateLimiter(env.RATE_LIMIT_BID_MAX, env.RATE_LIMIT_BID_WINDOW_MS);

export function assertBidAllowed(userId: string) {
  const wait = bidLimiter.take(`bid:${userId}`);
  if (wait > 0) throw new AppError(429, 'RATE_LIMITED', `You are bidding too fast. Try again in ${Math.ceil(wait / 1000)}s.`);
}

export function bidRateLimit(req: Request, _res: Response, next: NextFunction) {
  if (req.auth) assertBidAllowed(req.auth.sub);
  next();
}
