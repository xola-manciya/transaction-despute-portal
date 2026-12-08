import { type Page, expect } from '@playwright/test';

export class AgentQueuePage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/agent/queue');
  }

  async filterByStatus(status: string) {
    await this.page.selectOption('#status-filter', status);
    await this.page.waitForTimeout(300);
  }

  async toggleAssignedToMe() {
    await this.page.click('input[type="checkbox"]');
    await this.page.waitForTimeout(300);
  }

  async clickFirstDispute() {
    await this.page.locator('table tbody tr').first().locator('button:has-text("Review")').click();
  }

  async expectRows() {
    await expect(this.page.locator('table tbody tr').first()).toBeVisible({ timeout: 10_000 });
  }

  async getRowCount() {
    return this.page.locator('table tbody tr').count();
  }

  async expectVisible() {
    await expect(this.page.locator('h1:has-text("Dispute Queue")')).toBeVisible();
  }
}
