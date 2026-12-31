import 'dotenv/config';
import crypto from 'node:crypto';
import { z } from 'zod';

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const int = (fallback: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : Number.parseInt(v, 10)))
    .pipe(z.number().int().nonnegative());

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: int(4000),
  MONGO_URI: z.string().optional().default(''),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  PUBLIC_SERVER_URL: z.string().default(''),
  JWT_ACCESS_SECRET: z.string().optional().default(''),
  ACCESS_TOKEN_TTL_SECONDS: int(15 * 60),
  REFRESH_TOKEN_TTL_DAYS: int(7),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).optional(),
  COOKIE_SECURE: z.string().optional(),
  TRUST_PROXY: int(0),
  BCRYPT_ROUNDS: int(12),
  DEMO_MODE: bool(process.env.NODE_ENV !== 'production'),
  SEED_ON_EMPTY: bool(process.env.NODE_ENV !== 'production'),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),
  ANTI_SNIPE_WINDOW_SECONDS: int(30),
  ENDING_SOON_MINUTES: int(5),
  CLOSER_INTERVAL_MS: int(1000),
  DISABLE_WORKER: bool(false),
  BID_LOCAL_LOCK: bool(true),
  BID_MAX_RETRIES: int(12),
  RATE_LIMIT_LOGIN_MAX: int(10),
  RATE_LIMIT_BID_MAX: int(20),
  RATE_LIMIT_BID_WINDOW_MS: int(10_000),
  MAX_UPLOAD_MB: int(5),
});

// Treat empty values (e.g. "COOKIE_SAMESITE=") as unset so .env.example can be copied verbatim.
const cleaned = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ""));
const parsed = schema.safeParse(cleaned);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
const raw = parsed.data;
const isProd = raw.NODE_ENV === 'production';

if (isProd && !raw.MONGO_URI) {
  console.error('MONGO_URI is required in production.');
  process.exit(1);
}
if (isProd && raw.JWT_ACCESS_SECRET.length < 32) {
  console.error('JWT_ACCESS_SECRET must be at least 32 characters in production.');
  process.exit(1);
}

let accessSecret = raw.JWT_ACCESS_SECRET;
if (!accessSecret) {
  // Development fallback: a random secret per process. Sessions reset on restart, which is fine locally.
  accessSecret = crypto.randomBytes(48).toString('hex');
  if (raw.NODE_ENV === 'development') {
    console.warn('[env] JWT_ACCESS_SECRET not set - using a random development secret.');
  }
}

const cookieSecure = raw.COOKIE_SECURE !== undefined && raw.COOKIE_SECURE !== '' ? raw.COOKIE_SECURE === 'true' : isProd;

export const env = {
  ...raw,
  isProd,
  isTest: raw.NODE_ENV === 'test',
  JWT_ACCESS_SECRET: accessSecret,
  PUBLIC_SERVER_URL: raw.PUBLIC_SERVER_URL || `http://localhost:${raw.PORT}`,
  clientOrigins: raw.CLIENT_ORIGIN.split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean),
  cookie: {
    secure: cookieSecure,
    sameSite: raw.COOKIE_SAMESITE ?? (cookieSecure ? 'none' : 'lax'),
  } as { secure: boolean; sameSite: 'lax' | 'strict' | 'none' },
  razorpayEnabled: Boolean(raw.RAZORPAY_KEY_ID && raw.RAZORPAY_KEY_SECRET),
  cloudinaryEnabled: Boolean(raw.CLOUDINARY_CLOUD_NAME && raw.CLOUDINARY_API_KEY && raw.CLOUDINARY_API_SECRET),
};

export type Env = typeof env;
