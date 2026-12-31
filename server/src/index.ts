import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './db/connection.js';
import { seedIfEmpty } from './seed/seed.js';
import { attachSockets } from './sockets/index.js';
import { logger } from './utils/logger.js';
import { startAuctionWorker, stopAuctionWorker } from './workers/auctionCloser.js';

async function main() {
  const { inMemory } = await connectDatabase();
  if (inMemory || env.SEED_ON_EMPTY) {
    // Seeds only an EMPTY database; existing data is never touched.
    const seeded = await seedIfEmpty();
    if (seeded) logger.info('Database was empty: demo data seeded.');
  }

  const app = createApp();
  const server = http.createServer(app);
  const io = attachSockets(server);
  if (!env.DISABLE_WORKER) startAuctionWorker();

  server.listen(env.PORT, () => {
    logger.info(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
    logger.info(`Allowed client origins: ${env.clientOrigins.join(', ')}`);
    logger.info(`Payments: ${env.razorpayEnabled ? 'Razorpay test mode' : 'demo mode (no Razorpay keys)'}; uploads: ${env.cloudinaryEnabled ? 'Cloudinary' : 'local disk'}`);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down`);
    stopAuctionWorker();
    io.close();
    server.close();
    await disconnectDatabase().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  // Windows has no real SIGTERM for child processes; a parent (e.g. the load test) can ask over IPC.
  process.on('message', (msg) => {
    if (msg === 'shutdown') void shutdown('IPC shutdown');
  });
}

main().catch((err) => {
  logger.error('Failed to start server', { message: (err as Error).message, stack: (err as Error).stack });
  process.exit(1);
});
