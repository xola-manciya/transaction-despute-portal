import { logger } from '../shared/logger.js';

async function seed(): Promise<void> {
  logger.info('Seeding database...');
  // TODO: Phase 2 — implement full seed with demo users, accounts, transactions, disputes
  logger.info('Seeding complete (stub).');
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
