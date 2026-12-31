import { Router } from 'express';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { DEMO_ACCOUNTS } from '../seed/data.js';

const router = Router();

/** Clients sample this to compute their offset from the authoritative server clock. */
router.get('/time', (_req, res) => {
  res.json({ serverTime: new Date().toISOString(), epochMs: Date.now() });
});

router.get('/config', (_req, res) => {
  res.json({
    demoMode: env.DEMO_MODE,
    demoAccounts: env.DEMO_MODE ? DEMO_ACCOUNTS.map(({ role, email, password, label }) => ({ role, email, password, label })) : [],
    paymentMode: env.razorpayEnabled ? 'razorpay' : 'demo',
    razorpayKeyId: env.razorpayEnabled ? env.RAZORPAY_KEY_ID : null,
    uploadMode: env.cloudinaryEnabled ? 'cloudinary' : 'local',
    antiSnipeSeconds: env.ANTI_SNIPE_WINDOW_SECONDS,
    maxUploadMb: env.MAX_UPLOAD_MB,
  });
});

router.get('/health', (_req, res) => {
  const db = mongoose.connection.readyState === 1;
  res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'degraded', db, uptime: Math.round(process.uptime()) });
});

export default router;
