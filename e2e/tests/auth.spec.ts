import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { AgentLoginPage } from '../pages/AgentLoginPage';
import { DEMO_PASSWORD } from '../fixtures/auth';

test.describe('Authentication flows', () => {
  test('customer can register with new email and sees dashboard', async ({ page }) => {
    const uniqueEmail = `e2e-test-${Date.now()}@example.com`;

    await page.goto('/register');

    await page.fill('#name', 'E2E Test User');
    await page.fill('#email', uniqueEmail);
    await page.fill('#password', 'TestPass1!');
    await page.fill('#confirmPassword', 'TestPass1!');
    await page.click('button[type="submit"]');

    // Should redirect to /dashboard after registration
    await page.waitForURL('**/dashboard', { timeout: 15_000 });
    await expect(page.locator('h1:has-text("Welcome back")')).toBeVisible();
  });

  test('customer can login with valid credentials', async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login('customer@demo.com', DEMO_PASSWORD);

    await page.waitForURL('**/dashboard', { timeout: 15_000 });
    await expect(page.locator('h1:has-text("Welcome back")')).toBeVisible();
  });

  test('login shows error on wrong password', async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login('customer@demo.com', 'wrong-password');

    await loginPage.expectError();
    // Should still be on the login page
    await expect(page).toHaveURL(/\/login/);
  });

  test('login shows error on unknown email', async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login('nobody@example.com', DEMO_PASSWORD);

    await loginPage.expectError();
    await expect(page).toHaveURL(/\/login/);
  });

  test('logout redirects to /login', async ({ page }) => {
    // First login as customer
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login('customer@demo.com', DEMO_PASSWORD);
    await page.waitForURL('**/dashboard', { timeout: 15_000 });

    // Click the logout button in the navigation bar
    await page.click('button:has-text("Logout")');

    // Should redirect to /login
    await page.waitForURL('**/login', { timeout: 10_000 });
    await loginPage.expectVisible();
  });

  test('agent login with CUSTOMER credentials shows "agents only" error', async ({ page }) => {
    const agentLoginPage = new AgentLoginPage(page);
    await agentLoginPage.goto();
    await agentLoginPage.login('customer@demo.com', DEMO_PASSWORD);

    // Should show the role error (amber alert)
    await agentLoginPage.expectRoleError();
    await expect(page.locator('text=agents only')).toBeVisible();
    // Should remain on the agent login page
    await expect(page).toHaveURL(/\/agent\/login/);
  });
});
