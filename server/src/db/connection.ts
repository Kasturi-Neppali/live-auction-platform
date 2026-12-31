import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import '../models/index.js';

interface MemoryServer {
  getUri(): string;
  stop(): Promise<unknown>;
}

let memory: MemoryServer | null = null;

mongoose.set('strictQuery', true);

/**
 * Connects to MONGO_URI, or — in development/test only — to an in-memory replica set.
 * A replica set (not a standalone mongod) is required because bidding uses multi-document transactions.
 */
export async function connectDatabase(uri = env.MONGO_URI): Promise<{ inMemory: boolean }> {
  let target = uri;
  let inMemory = false;
  if (!target) {
    if (env.isProd) throw new Error('MONGO_URI is required in production');
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    logger.info('MONGO_URI empty: starting in-memory MongoDB replica set (first run downloads mongod, please wait)...');
    memory = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    target = memory.getUri();
    inMemory = true;
  }
  await mongoose.connect(target, { serverSelectionTimeoutMS: 15_000, ...(inMemory ? { dbName: 'live-auction' } : {}) });
  // Build indexes up front: unique indexes are part of the correctness story (bid seq, idempotency keys).
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  logger.info(`MongoDB connected${inMemory ? ' (in-memory replica set)' : ''}`);
  return { inMemory };
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
  if (memory) {
    await memory.stop();
    memory = null;
  }
}
