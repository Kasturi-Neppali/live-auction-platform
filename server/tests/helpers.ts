import crypto from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import '../src/models/index.js';
import { Auction } from '../src/models/Auction.js';
import { Category } from '../src/models/Category.js';
import { User } from '../src/models/User.js';
import { hashPassword, signAccessToken } from '../src/services/auth.service.js';

export const app = createApp();

export async function connectTestDb(name: string) {
  const uri = process.env.TEST_MONGO_URI;
  if (!uri) throw new Error('TEST_MONGO_URI missing - globalSetup did not run');
  await mongoose.connect(uri, { dbName: `test_${name}_${crypto.randomBytes(3).toString('hex')}` });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

export async function disconnectTestDb() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

export async function clearDb() {
  await Promise.all(Object.values(mongoose.models).map((m) => m.collection.deleteMany({})));
}

let counter = 0;
export async function createUser(overrides: Partial<{ name: string; email: string; role: 'user' | 'admin'; password: string; status: 'active' | 'suspended' }> = {}) {
  counter += 1;
  const password = overrides.password ?? 'Passw0rd!';
  const user = await User.create({
    name: overrides.name ?? `User ${counter}`,
    email: overrides.email ?? `user${counter}_${crypto.randomBytes(3).toString('hex')}@test.dev`,
    passwordHash: await hashPassword(password),
    role: overrides.role ?? 'user',
    status: overrides.status ?? 'active',
  });
  return { user, id: String(user._id), token: signAccessToken(user), password };
}

export async function createCategory() {
  const slug = `cat-${crypto.randomBytes(3).toString('hex')}`;
  return Category.create({ name: `Category ${slug}`, slug });
}

export async function createLiveAuction(
  sellerId: string,
  overrides: Partial<{ startingPrice: number; minIncrement: number; reservePrice: number | null; endInMs: number; startInMs: number; status: string }> = {},
) {
  const cat = await createCategory();
  const now = Date.now();
  const startTime = new Date(now + (overrides.startInMs ?? -60_000));
  const endTime = new Date(now + (overrides.endInMs ?? 3_600_000));
  const startingPrice = overrides.startingPrice ?? 10_000;
  return Auction.create({
    title: 'Test auction item',
    description: 'A perfectly ordinary test auction item description.',
    category: cat._id,
    condition: 'good',
    images: [{ url: '/seed-images/sofa-1.jpg' }],
    seller: new Types.ObjectId(sellerId),
    startingPrice,
    minIncrement: overrides.minIncrement ?? 1_000,
    reservePrice: overrides.reservePrice ?? null,
    currentPrice: startingPrice,
    startTime,
    endTime,
    originalEndTime: endTime,
    status: overrides.status ?? (startTime.getTime() <= now ? 'live' : 'scheduled'),
  });
}

export const key = () => crypto.randomUUID();
export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
export { request };
