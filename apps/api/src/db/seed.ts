import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { db } from './index.js';
import { users, accounts, transactions } from './schema.js';
import { logger } from '../shared/logger.js';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function generateAccountNumber(): string {
  const seg = () => Math.floor(1000 + Math.random() * 9000).toString();
  return `ZA-${seg()}-${seg()}-${seg()}`;
}

function randomBetween(min: number, max: number): number {
  return Math.round((min + Math.random() * (max - min)) * 100) / 100;
}

function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

function randomDateInRange(daysBack: number): Date {
  return daysAgo(Math.floor(Math.random() * daysBack));
}

function txReference(): string {
  return `REF${Date.now()}${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
}

// ─── Merchant data ───────────────────────────────────────────────────────────

interface MerchantTemplate {
  merchant: string;
  category: string;
  minAmount: number;
  maxAmount: number;
  description: string;
}

const MERCHANT_TEMPLATES: MerchantTemplate[] = [
  // FUEL
  { merchant: 'Shell Garage N1 Highway', category: 'FUEL', minAmount: 300, maxAmount: 850, description: 'Fuel purchase' },
  { merchant: 'BP Express Sandton', category: 'FUEL', minAmount: 320, maxAmount: 900, description: 'Fuel purchase' },
  { merchant: 'Total Energies Rosebank', category: 'FUEL', minAmount: 280, maxAmount: 820, description: 'Fuel purchase' },
  { merchant: 'Engen Petroleum Midrand', category: 'FUEL', minAmount: 310, maxAmount: 870, description: 'Fuel purchase' },
  // GROCERIES
  { merchant: 'Checkers Hypermarket Fourways', category: 'GROCERIES', minAmount: 350, maxAmount: 2500, description: 'Grocery shopping' },
  { merchant: 'Pick n Pay Family Store', category: 'GROCERIES', minAmount: 200, maxAmount: 1800, description: 'Grocery shopping' },
  { merchant: 'Woolworths Food Rosebank', category: 'GROCERIES', minAmount: 400, maxAmount: 2200, description: 'Grocery shopping' },
  { merchant: 'SPAR Neighbourhood Market', category: 'GROCERIES', minAmount: 150, maxAmount: 1200, description: 'Grocery shopping' },
  // RESTAURANT
  { merchant: "McDonald's Drive-Through Sandton", category: 'RESTAURANT', minAmount: 95, maxAmount: 320, description: 'Fast food' },
  { merchant: "Nando's Chicken Rosebank", category: 'RESTAURANT', minAmount: 120, maxAmount: 420, description: 'Restaurant meal' },
  { merchant: 'Steers Burger Fourways', category: 'RESTAURANT', minAmount: 85, maxAmount: 280, description: 'Fast food' },
  { merchant: 'Wimpy Family Restaurant', category: 'RESTAURANT', minAmount: 90, maxAmount: 350, description: 'Restaurant meal' },
  { merchant: 'Ocean Basket Greenside', category: 'RESTAURANT', minAmount: 180, maxAmount: 650, description: 'Restaurant meal' },
  // ONLINE_RETAIL
  { merchant: 'Takealot Online Shopping', category: 'ONLINE_RETAIL', minAmount: 150, maxAmount: 2500, description: 'Online purchase' },
  { merchant: 'Amazon.com Marketplace', category: 'ONLINE_RETAIL', minAmount: 200, maxAmount: 3000, description: 'Online purchase' },
  { merchant: 'Superbalist Fashion', category: 'ONLINE_RETAIL', minAmount: 250, maxAmount: 1800, description: 'Online fashion purchase' },
  { merchant: 'Bash.com Clothing', category: 'ONLINE_RETAIL', minAmount: 180, maxAmount: 1500, description: 'Online fashion purchase' },
  // SUBSCRIPTION
  { merchant: 'Netflix Entertainment', category: 'SUBSCRIPTION', minAmount: 199, maxAmount: 199, description: 'Monthly streaming subscription' },
  { merchant: 'Spotify Music Service', category: 'SUBSCRIPTION', minAmount: 79, maxAmount: 79, description: 'Monthly music subscription' },
  { merchant: 'DStv Compact Package', category: 'SUBSCRIPTION', minAmount: 459, maxAmount: 459, description: 'Monthly TV subscription' },
  { merchant: 'Microsoft 365 Annual', category: 'SUBSCRIPTION', minAmount: 149, maxAmount: 149, description: 'Monthly software subscription' },
  // ATM
  { merchant: 'ATM Withdrawal Sandton City', category: 'ATM', minAmount: 500, maxAmount: 2000, description: 'ATM cash withdrawal' },
  { merchant: 'ATM Withdrawal OR Tambo', category: 'ATM', minAmount: 200, maxAmount: 1500, description: 'ATM cash withdrawal' },
  { merchant: 'ATM Withdrawal Rosebank Mall', category: 'ATM', minAmount: 300, maxAmount: 1000, description: 'ATM cash withdrawal' },
  // TRANSFER
  { merchant: 'FNB EFT Transfer', category: 'TRANSFER', minAmount: 500, maxAmount: 5000, description: 'Electronic funds transfer' },
  { merchant: 'Standard Bank Pay-To', category: 'TRANSFER', minAmount: 800, maxAmount: 4000, description: 'Account-to-account transfer' },
];

async function seed(): Promise<void> {
  // H-11: Demo credentials with a known password must never reach a shared or
  // production database. Abort early so the script cannot be run accidentally.
  if (process.env['NODE_ENV'] === 'production') {
    logger.error('Refusing to seed in production. Set NODE_ENV to development or test.');
    process.exit(1);
  }

  logger.info('Starting database seed...');

  // ── Idempotency guard ─────────────────────────────────────────────────────
  const [existingCustomer] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, 'customer@demo.com'))
    .limit(1);

  if (existingCustomer) {
    logger.info('Seed data already exists (customer@demo.com found). Skipping.');
    return;
  }

  // H-11: Generate a unique random password per user per seed run so demo
  // credentials are never the same across environments or re-seeds.
  logger.info('Generating random demo passwords...');
  const demoPasswords = {
    customer: randomBytes(12).toString('base64url'),
    agent: randomBytes(12).toString('base64url'),
    admin: randomBytes(12).toString('base64url'),
  };
  logger.info(
    {
      'customer@demo.com': demoPasswords.customer,
      'agent@demo.com': demoPasswords.agent,
      'admin@demo.com': demoPasswords.admin,
    },
    'Demo seed credentials (one-time display — not stored in plaintext)',
  );
  const [customerHash, agentHash, adminHash] = await Promise.all([
    bcrypt.hash(demoPasswords.customer, 12),
    bcrypt.hash(demoPasswords.agent, 12),
    bcrypt.hash(demoPasswords.admin, 12),
  ]);

  // ── Create demo users ─────────────────────────────────────────────────────
  logger.info('Creating demo users...');
  const [customer, agent, admin] = await db
    .insert(users)
    .values([
      { email: 'customer@demo.com', passwordHash: customerHash, name: 'Demo Customer', role: 'CUSTOMER' },
      { email: 'agent@demo.com', passwordHash: agentHash, name: 'Demo Agent', role: 'AGENT' },
      { email: 'admin@demo.com', passwordHash: adminHash, name: 'Demo Admin', role: 'ADMIN' },
    ])
    .returning({ id: users.id, email: users.email, role: users.role });

  if (!customer || !agent || !admin) {
    throw new Error('Failed to insert demo users');
  }

  logger.info({ users: [customer.email, agent.email, admin.email] }, 'Demo users created');

  // ── Create accounts for customer ──────────────────────────────────────────
  logger.info('Creating demo accounts...');
  const [chequeAccount, savingsAccount] = await db
    .insert(accounts)
    .values([
      {
        userId: customer.id,
        accountNumber: generateAccountNumber(),
        type: 'CHEQUE',
        balance: '45287.63',
        currency: 'ZAR',
        status: 'ACTIVE',
      },
      {
        userId: customer.id,
        accountNumber: generateAccountNumber(),
        type: 'SAVINGS',
        balance: '128500.00',
        currency: 'ZAR',
        status: 'ACTIVE',
      },
    ])
    .returning({ id: accounts.id, type: accounts.type, accountNumber: accounts.accountNumber });

  if (!chequeAccount || !savingsAccount) {
    throw new Error('Failed to insert demo accounts');
  }

  logger.info(
    {
      cheque: chequeAccount.accountNumber,
      savings: savingsAccount.accountNumber,
    },
    'Demo accounts created',
  );

  // ── Insert 50 synthetic transactions on the cheque account ────────────────
  logger.info('Generating 50 synthetic transactions...');

  const txValues = Array.from({ length: 50 }, (_, i) => {
    const template = MERCHANT_TEMPLATES[i % MERCHANT_TEMPLATES.length]!;
    const amount = randomBetween(template.minAmount, template.maxAmount).toFixed(2);
    const date = randomDateInRange(90);

    return {
      accountId: chequeAccount.id,
      amount,
      currency: 'ZAR',
      merchant: template.merchant,
      category: template.category,
      type: 'DEBIT' as const,
      reference: txReference(),
      date,
      description: template.description,
    };
  });

  // Sort by date descending so the most recent are inserted first
  txValues.sort((a, b) => b.date.getTime() - a.date.getTime());

  await db.insert(transactions).values(txValues);

  logger.info({ count: txValues.length }, 'Synthetic transactions inserted');
  logger.info('Database seed complete.');
}

seed().catch((err) => {
  logger.error({ err }, 'Seed failed');
  process.exit(1);
});
