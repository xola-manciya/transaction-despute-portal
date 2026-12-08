import { type Page, expect } from '@playwright/test';

export class DisputesPage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/disputes');
  }

  async filterByStatus(status: string) {
    await this.page.selectOption('#statusFilter', status);
    await this.page.waitForTimeout(300);
  }

  async clickFirstDispute() {
    await this.page.locator('table tbody tr').first().locator('a:has-text("View")').click();
  }

  async expectRows() {
    await expect(this.page.locator('table tbody tr').first()).toBeVisible({ timeout: 10_000 });
  }

  async expectNoRows() {
    await expect(this.page.locator('table tbody tr')).toHaveCount(0);
  }

  async getRowCount() {
    return this.page.locator('table tbody tr').count();
  }

  async expectDisputeVisible(shortId: string) {
    await expect(this.page.locator(`text=${shortId}`)).toBeVisible({ timeout: 10_000 });
  }
}
