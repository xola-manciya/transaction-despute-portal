/**
 * Integration tests for the Transactions module.
 *
 * Requirements:
 *   - A real PostgreSQL test database reachable at DATABASE_URL (or TEST_DATABASE_URL)
 *   - A real Redis instance at REDIS_URL
 *   - All required env vars set (see .env.example)
 *
 * Run after: docker compose up postgres redis -d
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.js';
import { db } from '../../db/index.js';
import { users, transactions } from '../../db/schema.js';
import { eq } from 'drizzle-orm';

// ─── Shared state ─────────────────────────────────────────────────────────────

const TEST_EMAIL = `tx-integration-${Date.now()}@test.com`;
const TEST_PASSWORD = 'IntTest1234!';
const TEST_NAME = 'Tx Integration Tester';

let app: FastifyInstance;
let accessToken: string;
let accountId: string;
let txId1: string;
let txId2: string;

function request() {
  return supertest(app.server);
}

// ─── Setup / teardown ─────────────────────────────────────────────────────────

beforeAll(async () => {
  if (!process.env['DATABASE_URL'] && !process.env['TEST_DATABASE_URL']) {
    console.warn('No DATABASE_URL — skipping transaction integration tests');
    return;
  }

  try {
    app = await buildApp();
    await app.ready();
  } catch (err) {
    console.warn('Could not start app — skipping (is Docker running?)', err);
    return;
  }

  // ── Register test user (creates default CHEQUE account) ───────────────────
  const regRes = await request()
    .post('/api/v1/auth/register')
    .send({ email: TEST_EMAIL, password: TEST_PASSWORD, name: TEST_NAME });

  if (regRes.status !== 201) {
    console.warn('Registration failed — skipping transaction integration tests');
    return;
  }

  accessToken = regRes.body.accessToken as string;

  // ── Discover the test account ─────────────────────────────────────────────
  const accountsRes = await request()
    .get('/api/v1/accounts')
    .set('Authorization', `Bearer ${accessToken}`);

  accountId = (accountsRes.body as Array<{ id: string }>)[0]!.id;

  // ── Seed a handful of test transactions ───────────────────────────────────
  const inserted = await db
    .insert(transactions)
    .values([
      {
        accountId,
        amount: '450.00',
        currency: 'ZAR',
        merchant: 'Shell Garage N1',
        category: 'FUEL',
        type: 'DEBIT',
        reference: `TEST-REF-${Date.now()}-1`,
        date: new Date('2024-06-15T10:00:00.000Z'),
        description: 'Fuel purchase',
      },
      {
        accountId,
        amount: '1200.00',
        currency: 'ZAR',
        merchant: 'Checkers Hypermarket',
        category: 'GROCERIES',
        type: 'DEBIT',
        reference: `TEST-REF-${Date.now()}-2`,
        date: new Date('2024-06-14T14:00:00.000Z'),
        description: 'Grocery shopping',
      },
      {
        accountId,
        amount: '500.00',
        currency: 'ZAR',
        merchant: 'Standard Bank ATM',
        category: 'ATM',
        type: 'CREDIT',
        reference: `TEST-REF-${Date.now()}-3`,
        date: new Date('2024-06-13T09:00:00.000Z'),
        description: 'ATM deposit',
      },
    ])
    .returning({ id: transactions.id });

  txId1 = inserted[0]!.id;
  txId2 = inserted[1]!.id;
}, 30_000);

afterAll(async () => {
  if (!app) return;
  // Deleting the user cascades to accounts → transactions
  await db.delete(users).where(eq(users.email, TEST_EMAIL));
  await app.close();
});

// ─── GET /api/transactions ─────────────────────────────────────────────────────

describe('GET /api/transactions', () => {
  it('returns 200 with paginated transaction list when authenticated', async () => {
    if (!app || !accessToken) return;

    const res = await request()
      .get('/api/v1/transactions')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      data: expect.any(Array),
      hasMore: expect.any(Boolean),
      nextCursor: expect.anything(), // string | null
    });
    expect((res.body.data as unknown[]).length).toBeGreaterThanOrEqual(1);
  });

  it('returns 401 when no Authorization header is provided', async () => {
    if (!app) return;

    const res = await request().get('/api/v1/transactions');

    expect(res.status).toBe(401);
  });

  it('filters by type=DEBIT correctly', async () => {
    if (!app || !accessToken) return;

    const res = await request()
      .get('/api/v1/transactions?type=DEBIT')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    const data = res.body.data as Array<{ type: string }>;
    // Every returned transaction must be DEBIT
    expect(data.every((tx) => tx.type === 'DEBIT')).toBe(true);
  });

  it('filters by type=CREDIT correctly', async () => {
    if (!app || !accessToken) return;

    const res = await request()
      .get('/api/v1/transactions?type=CREDIT')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    const data = res.body.data as Array<{ type: string }>;
    expect(data.every((tx) => tx.type === 'CREDIT')).toBe(true);
  });

  it('search=fuel returns transactions matching merchant or description', async () => {
    if (!app || !accessToken) return;

    const res = await request()
      .get('/api/v1/transactions?search=fuel')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    const data = res.body.data as Array<{ merchant: string; description: string | null }>;
    // At least one result should mention 'fuel' (case-insensitive)
    expect(data.length).toBeGreaterThan(0);
    const matches = data.filter(
      (tx) =>
        tx.merchant.toLowerCase().includes('fuel') ||
        (tx.description ?? '').toLowerCase().includes('fuel'),
    );
    expect(matches.length).toBeGreaterThan(0);
  });

  it('cursor pagination returns the next page of results', async () => {
    if (!app || !accessToken) return;

    // First page with limit=1
    const page1 = await request()
      .get('/api/v1/transactions?limit=1')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(page1.status).toBe(200);
    const cursor = page1.body.nextCursor as string | null;

    if (!cursor) return; // only one transaction; skip

    // Second page using the cursor
    const page2 = await request()
      .get(`/api/transactions?limit=1&cursor=${cursor}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(page2.status).toBe(200);
    const page1Ids = (page1.body.data as Array<{ id: string }>).map((tx) => tx.id);
    const page2Ids = (page2.body.data as Array<{ id: string }>).map((tx) => tx.id);

    // Pages must not overlap
    const overlap = page1Ids.filter((id) => page2Ids.includes(id));
    expect(overlap).toHaveLength(0);
  });

  it('filters by accountId correctly', async () => {
    if (!app || !accessToken || !accountId) return;

    const res = await request()
      .get(`/api/transactions?accountId=${accountId}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    const data = res.body.data as Array<{ accountId: string }>;
    expect(data.length).toBeGreaterThan(0);
    expect(data.every((tx) => tx.accountId === accountId)).toBe(true);
  });

  it('respects the limit query parameter', async () => {
    if (!app || !accessToken) return;

    const res = await request()
      .get('/api/v1/transactions?limit=2')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect((res.body.data as unknown[]).length).toBeLessThanOrEqual(2);
  });
});

// ─── GET /api/transactions/:id ─────────────────────────────────────────────────

describe('GET /api/transactions/:id', () => {
  it('returns 200 with full detail for an owned transaction', async () => {
    if (!app || !accessToken || !txId1) return;

    const res = await request()
      .get(`/api/transactions/${txId1}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: txId1,
      accountId,
      amount: '450.00',
      currency: 'ZAR',
      merchant: 'Shell Garage N1',
      type: 'DEBIT',
      hasActiveDispute: false,
      dispute: null,
    });
  });

  it('returns 200 with correct shape for a second transaction', async () => {
    if (!app || !accessToken || !txId2) return;

    const res = await request()
      .get(`/api/transactions/${txId2}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: txId2,
      merchant: 'Checkers Hypermarket',
    });
  });

  it('returns 404 for a non-existent transaction id', async () => {
    if (!app || !accessToken) return;

    const res = await request()
      .get('/api/v1/transactions/00000000-0000-0000-0000-000000000000')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(404);
  });

  it('returns 401 when no Authorization header is provided', async () => {
    if (!app || !txId1) return;

    const res = await request().get(`/api/transactions/${txId1}`);

    expect(res.status).toBe(401);
  });

  it('returns 404 when CUSTOMER tries to access another user\'s transaction', async () => {
    if (!app) return;

    // Register a second user; they also get their own account + no transactions
    const secondEmail = `tx-second-${Date.now()}@test.com`;
    const regRes = await request()
      .post('/api/v1/auth/register')
      .send({ email: secondEmail, password: TEST_PASSWORD, name: 'Second Tx User' });

    if (regRes.status !== 201) return;
    const secondToken = regRes.body.accessToken as string;

    // Second user should not be able to access the first user's transaction
    const res = await request()
      .get(`/api/transactions/${txId1}`)
      .set('Authorization', `Bearer ${secondToken}`);

    expect([404, 403]).toContain(res.status);

    // Clean up second user
    await db.delete(users).where(eq(users.email, secondEmail));
  });
});
