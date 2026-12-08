import { type Page, expect } from '@playwright/test';

export class AdminDashboardPage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/admin/dashboard');
  }

  async expectStatCards() {
    await expect(this.page.locator('h1:has-text("Admin Dashboard")')).toBeVisible();
    // Wait for data to load (stat cards appear when data resolves)
    await expect(
      this.page.locator('text=Total Open Disputes'),
    ).toBeVisible({ timeout: 10_000 });
  }

  async expectRecentActivity() {
    await expect(this.page.locator('h2:has-text("Recent Activity")')).toBeVisible({
      timeout: 10_000,
    });
  }
}
