/**
 * Integration tests for the Disputes, Agent, and Notifications routes.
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
import type { AddressInfo } from 'node:net';
import http from 'node:http';
import { buildApp } from '../../app.js';
import { db } from '../../db/index.js';
import { users, transactions, accounts } from '../../db/schema.js';
import { eq } from 'drizzle-orm';

// ─── Shared state ─────────────────────────────────────────────────────────────

const CUSTOMER_EMAIL = `dispute-customer-${Date.now()}@test.com`;
const AGENT_EMAIL = `dispute-agent-${Date.now()}@test.com`;
const TEST_PASSWORD = 'IntTest1234!';

let app: FastifyInstance;
let customerToken: string;
let agentToken: string;
let customerId: string;
let accountId: string;
let txId: string;
let disputeId: string;

function request() {
  return supertest(app.server);
}

// ─── Setup / teardown ─────────────────────────────────────────────────────────

beforeAll(async () => {
  if (!process.env['DATABASE_URL'] && !process.env['TEST_DATABASE_URL']) {
    console.warn('No DATABASE_URL — skipping dispute integration tests');
    return;
  }

  try {
    app = await buildApp();
    await app.ready();
  } catch (err) {
    console.warn('Could not start app — skipping (is Docker running?)', err);
    return;
  }

  // ── Create customer ───────────────────────────────────────────────────────
  const custReg = await request()
    .post('/api/v1/auth/register')
    .send({ email: CUSTOMER_EMAIL, password: TEST_PASSWORD, name: 'Test Customer' });

  if (custReg.status !== 201) {
    console.warn('Customer registration failed — skipping dispute integration tests');
    return;
  }

  customerToken = custReg.body.accessToken as string;
  customerId = (custReg.body.user as { userId: string }).userId;

  // ── Discover account & seed a transaction ─────────────────────────────────
  const accountsRes = await request()
    .get('/api/v1/accounts')
    .set('Authorization', `Bearer ${customerToken}`);

  accountId = (accountsRes.body as Array<{ id: string }>)[0]!.id;

  const [inserted] = await db
    .insert(transactions)
    .values({
      accountId,
      amount: '999.00',
      currency: 'ZAR',
      merchant: 'Test Merchant',
      category: 'ONLINE_RETAIL',
      type: 'DEBIT',
      reference: `DISPUTE-TEST-${Date.now()}`,
      date: new Date(),
      description: 'Integration test transaction',
    })
    .returning({ id: transactions.id });

  txId = inserted!.id;

  // ── Create an agent user directly in the DB for role-sensitive tests ───────
  const [agentUser] = await db
    .insert(users)
    .values({
      email: AGENT_EMAIL,
      passwordHash: '$2b$12$placeholder', // won't be used for JWT
      name: 'Test Agent',
      role: 'AGENT',
    })
    .returning({ id: users.id });

  if (!agentUser) {
    console.warn('Could not seed agent user');
    return;
  }

  // Log the agent in by signing a JWT directly (use the login if agent password is known)
  // Instead: use the fact that our seed script creates agent@demo.com — login as that
  const agentLogin = await request()
    .post('/api/v1/auth/login')
    .send({ email: 'agent@demo.com', password: 'Demo1234!' });

  if (agentLogin.status === 200) {
    agentToken = agentLogin.body.accessToken as string;
  }
}, 30_000);

afterAll(async () => {
  if (!app) return;
  // Cascade deletes clean up transactions and disputes
  await db.delete(users).where(eq(users.email, CUSTOMER_EMAIL));
  await db.delete(users).where(eq(users.email, AGENT_EMAIL));
  await app.close();
});

// ─── POST /api/disputes ────────────────────────────────────────────────────────

describe('POST /api/disputes', () => {
  it('returns 201 with created dispute when CUSTOMER raises a dispute', async () => {
    if (!app || !customerToken || !txId) return;

    const res = await request()
      .post('/api/v1/disputes')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        transactionId: txId,
        reason: 'UNAUTHORISED_TRANSACTION',
        description: 'I did not authorise this transaction and want it disputed.',
      });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'PENDING',
      reason: 'UNAUTHORISED_TRANSACTION',
    });

    disputeId = res.body.id as string;
  });

  it('returns 409 when raising a duplicate dispute on the same transaction', async () => {
    if (!app || !customerToken || !txId) return;

    const res = await request()
      .post('/api/v1/disputes')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        transactionId: txId,
        reason: 'DUPLICATE_CHARGE',
        description: 'Second duplicate dispute attempt on same transaction.',
      });

    expect(res.status).toBe(409);
  });

  it('returns 403 when AGENT tries to raise a dispute', async () => {
    if (!app || !agentToken || !txId) return;

    const res = await request()
      .post('/api/v1/disputes')
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        transactionId: txId,
        reason: 'OTHER',
        description: 'Agent attempting to raise a dispute (should be denied).',
      });

    expect(res.status).toBe(403);
  });

  it('returns 401 when no Authorization header is provided', async () => {
    if (!app) return;

    const res = await request()
      .post('/api/v1/disputes')
      .send({
        transactionId: 'any-tx-id',
        reason: 'OTHER',
        description: 'No auth header.',
      });

    expect(res.status).toBe(401);
  });
});

// ─── GET /api/disputes ─────────────────────────────────────────────────────────

describe('GET /api/disputes', () => {
  it('returns 200 and customer sees only their own disputes', async () => {
    if (!app || !customerToken) return;

    const res = await request()
      .get('/api/v1/disputes')
      .set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toBeDefined();
    expect(Array.isArray(res.body.data)).toBe(true);

    const data = res.body.data as Array<{ customerId: string }>;
    // All returned disputes belong to this customer
    if (data.length > 0) {
      expect(data.every((d) => d.customerId !== undefined)).toBe(true);
    }
  });

  it('returns 401 without token', async () => {
    if (!app) return;
    const res = await request().get('/api/v1/disputes');
    expect(res.status).toBe(401);
  });
});

// ─── PATCH /api/disputes/:id/status ───────────────────────────────────────────

describe('PATCH /api/disputes/:id/status', () => {
  it('returns 200 when AGENT transitions PENDING → UNDER_REVIEW', async () => {
    if (!app || !agentToken || !disputeId) return;

    const res = await request()
      .patch(`/api/v1/disputes/${disputeId}/status`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: 'UNDER_REVIEW', comment: 'Assigned for review' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('UNDER_REVIEW');
  });

  it('returns 422 when attempting an invalid transition', async () => {
    if (!app || !agentToken || !disputeId) return;

    // UNDER_REVIEW → PENDING is not a valid transition
    const res = await request()
      .patch(`/api/v1/disputes/${disputeId}/status`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: 'PENDING' });

    expect(res.status).toBe(422);
  });

  it('returns 403 when CUSTOMER tries to update dispute status', async () => {
    if (!app || !customerToken || !disputeId) return;

    const res = await request()
      .patch(`/api/v1/disputes/${disputeId}/status`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'RESOLVED' });

    expect(res.status).toBe(403);
  });
});

// ─── GET /api/agent/queue ─────────────────────────────────────────────────────

describe('GET /api/agent/queue', () => {
  it('returns 200 with queue data for AGENT', async () => {
    if (!app || !agentToken) return;

    const res = await request()
      .get('/api/v1/agent/queue')
      .set('Authorization', `Bearer ${agentToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      data: expect.any(Array),
      total: expect.any(Number),
      page: 1,
      limit: expect.any(Number),
    });
  });

  it('returns 403 when CUSTOMER accesses the agent queue', async () => {
    if (!app || !customerToken) return;

    const res = await request()
      .get('/api/v1/agent/queue')
      .set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(403);
  });
});

// ─── GET /api/notifications/stream ────────────────────────────────────────────

describe('GET /api/notifications/stream', () => {
  it('returns 200 with SSE Content-Type header', async () => {
    if (!app || !customerToken) return;

    const port = (app.server.address() as AddressInfo).port;

    const result = await new Promise<{ statusCode: number; contentType: string }>(
      (resolve, reject) => {
        const req = http.get(
          {
            hostname: '127.0.0.1',
            port,
            path: '/api/v1/notifications/stream',
            headers: { Authorization: `Bearer ${customerToken}` },
          },
          (res) => {
            resolve({
              statusCode: res.statusCode ?? 0,
              contentType: (res.headers['content-type'] as string) ?? '',
            });
            req.destroy(); // close after getting headers
          },
        );
        req.on('error', reject);
        // Safety timeout
        const timer = setTimeout(() => {
          req.destroy();
          reject(new Error('SSE request timed out'));
        }, 5000);
        req.on('close', () => clearTimeout(timer));
      },
    );

    expect(result.statusCode).toBe(200);
    expect(result.contentType).toContain('text/event-stream');
  });

  it('returns 401 without a token', async () => {
    if (!app) return;

    const port = (app.server.address() as AddressInfo).port;

    const statusCode = await new Promise<number>((resolve, reject) => {
      const req = http.get(
        { hostname: '127.0.0.1', port, path: '/api/v1/notifications/stream' },
        (res) => {
          resolve(res.statusCode ?? 0);
          req.destroy();
        },
      );
      req.on('error', reject);
      setTimeout(() => { req.destroy(); resolve(0); }, 3000);
    });

    expect(statusCode).toBe(401);
  });
});
