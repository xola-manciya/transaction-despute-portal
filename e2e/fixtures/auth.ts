import { test as base, type Page } from '@playwright/test';

// Demo credentials (from seed.ts)
export const CUSTOMER_EMAIL = 'customer@demo.com';
export const AGENT_EMAIL = 'agent@demo.com';
export const ADMIN_EMAIL = 'admin@demo.com';
export const DEMO_PASSWORD = 'Demo1234!';

type AuthFixtures = {
  customerPage: Page;
  agentPage: Page;
  adminPage: Page;
};

/**
 * Logs in as a customer via the UI and returns once /dashboard is reached.
 */
async function loginAsCustomer(page: Page): Promise<void> {
  await page.goto('/login');
  await page.fill('#email', CUSTOMER_EMAIL);
  await page.fill('#password', DEMO_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('**/dashboard', { timeout: 15_000 });
}

/**
 * Logs in as an agent via the agent login page and returns once /agent/queue is reached.
 */
async function loginAsAgent(page: Page): Promise<void> {
  await page.goto('/agent/login');
  await page.fill('#email', AGENT_EMAIL);
  await page.fill('#password', DEMO_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('**/agent/queue', { timeout: 15_000 });
}

/**
 * Logs in as an admin via the agent login page and returns once /agent/queue is reached.
 */
async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto('/agent/login');
  await page.fill('#email', ADMIN_EMAIL);
  await page.fill('#password', DEMO_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('**/agent/queue', { timeout: 15_000 });
}

/**
 * Extended test fixture that provides pre-authenticated page contexts.
 *
 * Usage:
 *   import { test, expect } from '../fixtures/auth';
 *   test('my test', async ({ customerPage }) => { ... });
 */
export const test = base.extend<AuthFixtures>({
  customerPage: async ({ page }, use) => {
    await loginAsCustomer(page);
    await use(page);
  },

  agentPage: async ({ page }, use) => {
    await loginAsAgent(page);
    await use(page);
  },

  adminPage: async ({ page }, use) => {
    await loginAsAdmin(page);
    await use(page);
  },
});

export { expect } from '@playwright/test';
