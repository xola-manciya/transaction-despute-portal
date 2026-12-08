import { type Page, expect } from '@playwright/test';

export class DashboardPage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/dashboard');
  }

  async expectAccountCards() {
    await expect(this.page.locator('h2:has-text("My Accounts")')).toBeVisible();
    await expect(
      this.page.locator('section').filter({ hasText: 'My Accounts' }).locator('.bg-white').first(),
    ).toBeVisible({ timeout: 10_000 });
  }

  async expectRecentTransactions() {
    await expect(this.page.locator('h2:has-text("Recent Transactions")')).toBeVisible();
    await expect(this.page.locator('table tbody tr').first()).toBeVisible({ timeout: 10_000 });
  }
}
