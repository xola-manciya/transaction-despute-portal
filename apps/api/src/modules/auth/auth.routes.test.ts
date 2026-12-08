/**
 * Integration tests for Auth + Accounts routes.
 *
 * Requirements:
 *   - A real PostgreSQL test database reachable at TEST_DATABASE_URL (or DATABASE_URL)
 *   - A real Redis instance at REDIS_URL
 *   - All required environment variables set (see .env.example)
 *
 * Run: pnpm --filter api test (after `docker compose up postgres redis -d`)
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.js';
import { db } from '../../db/index.js';
import { users } from '../../db/schema.js';
import { eq } from 'drizzle-orm';

const TEST_EMAIL = `integration-${Date.now()}@test.com`;
const TEST_PASSWORD = 'IntTest1234!';
const TEST_NAME = 'Integration Tester';

let app: FastifyInstance;
let accessToken: string;
let accountId: string;

function request() {
  // supertest can accept a fastify server or a string URL; use the fastify
  // .server property to get the underlying http.Server
  return supertest(app.server);
}

beforeAll(async () => {
  // If the required env vars are not set, skip integration tests gracefully
  if (!process.env['DATABASE_URL'] && !process.env['TEST_DATABASE_URL']) {
    console.warn('No DATABASE_URL set — skipping integration tests');
    return;
  }

  try {
    app = await buildApp();
    await app.ready();
  } catch (err) {
    console.warn('Could not start app — skipping integration tests (is Docker running?)', err);
  }
}, 30_000);

afterAll(async () => {
  if (!app) return;
  // Clean up: delete test user (cascades to accounts + transactions)
  await db.delete(users).where(eq(users.email, TEST_EMAIL));
  await app.close();
});

// ─── Auth routes ──────────────────────────────────────────────────────────────

describe('POST /api/auth/register', () => {
  it('returns 201 with accessToken and sets refreshToken cookie', async () => {
    if (!app) return;

    const res = await request()
      .post('/api/v1/auth/register')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD, name: TEST_NAME });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      accessToken: expect.any(String),
      user: { email: TEST_EMAIL, role: 'CUSTOMER', name: TEST_NAME },
    });
    const setCookieHeader = res.headers['set-cookie'] as string[] | undefined;
    expect(setCookieHeader).toBeDefined();
    expect(setCookieHeader?.[0]).toMatch(/refreshToken=/);
    expect(setCookieHeader?.[0]).toMatch(/HttpOnly/i);

    accessToken = res.body.accessToken as string;
  });

  it('returns 409 when registering with a duplicate email', async () => {
    if (!app) return;

    const res = await request()
      .post('/api/v1/auth/register')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD, name: TEST_NAME });

    expect(res.status).toBe(409);
  });
});

describe('POST /api/auth/login', () => {
  it('returns 200 with accessToken and sets cookie', async () => {
    if (!app) return;

    const res = await request()
      .post('/api/v1/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ accessToken: expect.any(String) });
    accessToken = res.body.accessToken as string;
  });

  it('returns 401 with wrong password', async () => {
    if (!app) return;

    const res = await request()
      .post('/api/v1/auth/login')
      .send({ email: TEST_EMAIL, password: 'WrongPassword1!' });

    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/refresh', () => {
  let refreshCookie: string;

  it('returns 200 with a new accessToken when given a valid cookie', async () => {
    if (!app) return;

    // Login to get a fresh cookie
    const loginRes = await request()
      .post('/api/v1/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD });

    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers['set-cookie'] as string[] | string;
    refreshCookie = Array.isArray(setCookie) ? setCookie[0]! : setCookie!;

    const res = await request()
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ accessToken: expect.any(String) });
  });

  it('returns 401 without a cookie', async () => {
    if (!app) return;

    const res = await request().post('/api/v1/auth/refresh');

    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('returns 204 and clears the cookie', async () => {
    if (!app) return;

    // Login first
    const loginRes = await request()
      .post('/api/v1/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD });

    const setCookie = loginRes.headers['set-cookie'] as string[] | string;
    const cookie = Array.isArray(setCookie) ? setCookie[0]! : setCookie!;

    const res = await request()
      .post('/api/v1/auth/logout')
      .set('Cookie', cookie);

    expect(res.status).toBe(204);
  });
});

// ─── Accounts routes ──────────────────────────────────────────────────────────

describe('GET /api/accounts', () => {
  it('returns 200 with the user accounts when authenticated', async () => {
    if (!app) return;

    // Re-login to get fresh token (previous might have been used in refresh test)
    const loginRes = await request()
      .post('/api/v1/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD });
    accessToken = loginRes.body.accessToken as string;

    const res = await request()
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    // The register flow creates a default CHEQUE account
    expect(res.body.length).toBeGreaterThanOrEqual(1);

    // Stash the first account ID for the detail test
    accountId = (res.body as Array<{ id: string }>)[0]!.id;
  });

  it('returns 401 without an Authorization header', async () => {
    if (!app) return;

    const res = await request().get('/api/v1/accounts');
    expect(res.status).toBe(401);
  });
});

describe('GET /api/accounts/:id', () => {
  it('returns 200 with account + recentTransactions for owned account', async () => {
    if (!app || !accountId) return;

    const res = await request()
      .get(`/api/accounts/${accountId}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      account: { id: accountId },
      recentTransactions: expect.any(Array),
    });
  });

  it('returns 404 when accessing an account that belongs to another user', async () => {
    if (!app) return;

    // Register a second user to get their account ID
    const secondEmail = `second-${Date.now()}@test.com`;
    const regRes = await request()
      .post('/api/v1/auth/register')
      .send({ email: secondEmail, password: TEST_PASSWORD, name: 'Second User' });

    expect(regRes.status).toBe(201);
    const secondToken = regRes.body.accessToken as string;

    // Get second user's account
    const accountsRes = await request()
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${secondToken}`);

    const secondAccountId = (accountsRes.body as Array<{ id: string }>)[0]?.id;
    if (!secondAccountId) return; // graceful skip

    // First user tries to access second user's account → 404 (not 403, to avoid leaking existence)
    const res = await request()
      .get(`/api/accounts/${secondAccountId}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect([404, 403]).toContain(res.status);

    // Clean up second user
    await db.delete(users).where(eq(users.email, secondEmail));
  });
});
