import { Router, type Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth, userId } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { parse } from '../middleware/validate.js';
import { User } from '../models/User.js';
import * as auth from '../services/auth.service.js';
import { presentUser } from '../services/presenters.js';
import { notFound } from '../utils/errors.js';

const router = Router();

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Password must include a letter')
  .regex(/\d/, 'Password must include a number');

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(60),
  email: z.string().trim().email('Enter a valid email').max(254),
  password: passwordSchema,
});
const loginSchema = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) });

function setRefreshCookie(res: Response, token: string, expires: Date) {
  res.cookie(auth.REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: env.cookie.secure,
    sameSite: env.cookie.sameSite,
    path: '/api/auth',
    expires,
  });
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(auth.REFRESH_COOKIE, { httpOnly: true, secure: env.cookie.secure, sameSite: env.cookie.sameSite, path: '/api/auth' });
}

function sendSession(res: Response, session: auth.Session, status = 200) {
  setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
  res.status(status).json({ accessToken: session.accessToken, expiresIn: env.ACCESS_TOKEN_TTL_SECONDS, user: presentUser(session.user) });
}

router.post('/register', authLimiter, async (req, res) => {
  const body = parse(registerSchema, req.body);
  sendSession(res, await auth.register(body), 201);
});

router.post('/login', authLimiter, async (req, res) => {
  const body = parse(loginSchema, req.body);
  sendSession(res, await auth.login(body));
});

router.post('/refresh', async (req, res) => {
  try {
    sendSession(res, await auth.refresh(req.cookies?.[auth.REFRESH_COOKIE]));
  } catch (err) {
    clearRefreshCookie(res);
    throw err;
  }
});

router.post('/logout', async (req, res) => {
  await auth.logout(req.cookies?.[auth.REFRESH_COOKIE]);
  clearRefreshCookie(res);
  res.status(204).end();
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await User.findById(userId(req)).lean();
  if (!user) throw notFound('User');
  res.json({ user: presentUser(user) });
});

export default router;
