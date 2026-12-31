import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { User, type IUser, type Role } from '../models/User.js';
import { AppError, conflict, unauthorized } from '../utils/errors.js';

export interface AccessClaims {
  sub: string;
  role: Role;
  name: string;
}

export const REFRESH_COOKIE = 'lap_rt';
/** Window in which a just-rotated token may be presented again (two tabs refreshing at once). */
const ROTATION_GRACE_MS = 15_000;

const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

export function hashPassword(password: string) {
  return bcrypt.hash(password, env.BCRYPT_ROUNDS);
}

export function signAccessToken(user: Pick<IUser, '_id' | 'role' | 'name'>): string {
  const claims: AccessClaims = { sub: String(user._id), role: user.role, name: user.name };
  return jwt.sign(claims, env.JWT_ACCESS_SECRET, { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS, algorithm: 'HS256' });
}

export function verifyAccessToken(token: string): AccessClaims {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload & AccessClaims;
    return { sub: payload.sub, role: payload.role, name: payload.name };
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) throw new AppError(401, 'TOKEN_EXPIRED', 'Your session expired.');
    throw unauthorized('Invalid session. Please sign in again.');
  }
}

async function issueRefreshToken(userId: Types.ObjectId, family?: string) {
  const raw = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  await RefreshToken.create({ user: userId, tokenHash: sha256(raw), family: family ?? crypto.randomUUID(), expiresAt });
  return { raw, expiresAt };
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: IUser;
}

async function createSession(user: IUser, family?: string): Promise<Session> {
  const { raw, expiresAt } = await issueRefreshToken(user._id, family);
  return { accessToken: signAccessToken(user), refreshToken: raw, refreshExpiresAt: expiresAt, user };
}

export async function register(input: { name: string; email: string; password: string }): Promise<Session> {
  const email = input.email.toLowerCase();
  if (await User.exists({ email })) throw conflict('An account with this email already exists.');
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await User.create({ name: input.name, email, passwordHash });
    return createSession(user.toObject());
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict('An account with this email already exists.');
    throw err;
  }
}

// A constant dummy hash keeps response timing similar whether or not the email exists.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-password', 10);

export async function login(input: { email: string; password: string }): Promise<Session> {
  const user = await User.findOne({ email: input.email.toLowerCase() }).select('+passwordHash').lean<IUser>();
  const ok = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw unauthorized('Invalid email or password.');
  if (user.status !== 'active') throw new AppError(403, 'FORBIDDEN', 'This account has been suspended.');
  return createSession(user);
}

/** Rotates a refresh token. Re-use of an already-rotated token revokes the whole family (theft detection). */
export async function refresh(rawToken: string | undefined): Promise<Session> {
  if (!rawToken) throw unauthorized('No session.');
  const record = await RefreshToken.findOne({ tokenHash: sha256(rawToken) });
  if (!record) throw unauthorized('Session not found.');
  const now = Date.now();
  if (record.revokedAt || record.expiresAt.getTime() <= now) throw unauthorized('Session expired. Please sign in again.');

  if (record.usedAt) {
    if (now - record.usedAt.getTime() > ROTATION_GRACE_MS) {
      await RefreshToken.updateMany({ family: record.family, revokedAt: null }, { $set: { revokedAt: new Date() } });
      throw unauthorized('Session was reused. Please sign in again.');
    }
  } else {
    // Atomic claim: only one concurrent caller can mark it used first.
    await RefreshToken.updateOne({ _id: record._id, usedAt: null }, { $set: { usedAt: new Date() } });
  }

  const user = await User.findById(record.user).lean<IUser>();
  if (!user || user.status !== 'active') {
    await RefreshToken.updateMany({ family: record.family }, { $set: { revokedAt: new Date() } });
    throw unauthorized('Account unavailable.');
  }
  return createSession(user, record.family);
}

export async function logout(rawToken: string | undefined) {
  if (!rawToken) return;
  const record = await RefreshToken.findOne({ tokenHash: sha256(rawToken) }).lean();
  if (record) await RefreshToken.updateMany({ family: record.family, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function revokeAllForUser(userId: Types.ObjectId | string) {
  await RefreshToken.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}
