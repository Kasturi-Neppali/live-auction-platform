/**
 * npm run seed         -> seeds only if the database is empty (safe to run any time)
 * npm run seed:reset   -> wipes demo collections and reseeds (requires the explicit --reset flag)
 */
import { env } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../db/connection.js';
import { isDatabaseEmpty, resetDatabase, seedDatabase } from './seed.js';

async function run() {
  const reset = process.argv.includes('--reset');
  if (!env.MONGO_URI) {
    console.log('MONGO_URI is empty. The development server already starts an in-memory database and seeds it automatically.');
    console.log('Set MONGO_URI in server/.env to seed a persistent database (e.g. MongoDB Atlas).');
    return;
  }
  await connectDatabase();
  try {
    if (reset) {
      console.log('--reset given: deleting existing data...');
      await resetDatabase();
    } else if (!(await isDatabaseEmpty())) {
      console.log('Database is not empty — nothing was changed. Use `npm run seed:reset` to wipe and reseed.');
      return;
    }
    const summary = await seedDatabase();
    console.log('Seed complete:', summary);
  } finally {
    await disconnectDatabase();
  }
}

run().catch((err) => {
  console.error('Seed failed:', (err as Error).message);
  process.exit(1);
});
