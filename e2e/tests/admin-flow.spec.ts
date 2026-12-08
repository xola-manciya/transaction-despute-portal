import { test, expect } from '../fixtures/auth';
import { AdminDashboardPage } from '../pages/AdminDashboardPage';
import { LoginPage } from '../pages/LoginPage';

test.describe('Admin — Dashboard access and role protection', () => {
  test('admin can access /admin/dashboard', async ({ adminPage }) => {
    const adminDashboard = new AdminDashboardPage(adminPage);
    await adminDashboard.goto();

    await adminDashboard.expectStatCards();
    await adminDashboard.expectRecentActivity();
  });

  test('admin dashboard shows stat cards with real data', async ({ adminPage }) => {
    const adminDashboard = new AdminDashboardPage(adminPage);
    await adminDashboard.goto();

    // Verify all four stat card titles are present
    await expect(adminPage.locator('text=Total Open Disputes')).toBeVisible({ timeout: 10_000 });
    await expect(adminPage.locator('text=Pending Review')).toBeVisible();
    await expect(adminPage.locator('text=Under Review')).toBeVisible();
    await expect(adminPage.locator('text=Avg Resolution Time')).toBeVisible();
  });

  test('customer cannot access /agent/queue — redirected to /login', async ({ page }) => {
    // Navigate as an unauthenticated user to the agent queue
    await page.goto('/agent/queue');

    // The AgentRoute guard should redirect to /agent/login
    await page.waitForURL(/\/agent\/login/, { timeout: 10_000 });
    await expect(page.locator('h1:has-text("Agent Portal")')).toBeVisible();
  });

  test('customer authenticated user is redirected away from /agent/queue', async ({
    customerPage,
  }) => {
    // A logged-in CUSTOMER who navigates to /agent/queue should be redirected to /login
    // (the AgentRoute redirects non-agents to /login)
    await customerPage.goto('/agent/queue');

    await customerPage.waitForURL(/\/login/, { timeout: 10_000 });
    const loginPage = new LoginPage(customerPage);
    await loginPage.expectVisible();
  });

  test('admin can navigate from agent queue to admin dashboard', async ({ adminPage }) => {
    // Navigate to the queue first
    await adminPage.goto('/agent/queue');
    await expect(adminPage.locator('h1:has-text("Dispute Queue")')).toBeVisible();

    // Click the Admin Dashboard nav link (visible only to ADMINs)
    await adminPage.click('a:has-text("Admin Dashboard")');

    await expect(adminPage).toHaveURL(/\/admin\/dashboard/);
    await expect(adminPage.locator('h1:has-text("Admin Dashboard")')).toBeVisible();
  });
});
