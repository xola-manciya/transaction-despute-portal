import { type Page, expect } from '@playwright/test';

export class TransactionsPage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/transactions');
  }

  async filterByType(type: string) {
    // The type select is the second input in the filter grid (after the search input)
    await this.page.selectOption('select', type);
    // Wait for table to reflect the filter
    await this.page.waitForTimeout(400);
  }

  async search(term: string) {
    await this.page.fill('input[placeholder*="Search"]', term);
    // Debounced at 300ms — wait for it to settle
    await this.page.waitForTimeout(500);
  }

  async clickFirstTransaction() {
    await this.page.locator('table tbody tr').first().locator('a:has-text("View")').click();
  }

  async expectHasDisputed() {
    await expect(this.page.locator('text=Disputed').first()).toBeVisible({ timeout: 10_000 });
  }

  async expectRows() {
    await expect(this.page.locator('table tbody tr').first()).toBeVisible({ timeout: 10_000 });
  }

  async getRowCount() {
    return this.page.locator('table tbody tr').count();
  }

  async clickLoadMore() {
    await this.page.click('button:has-text("Load more")');
  }

  async expectLoadMoreVisible() {
    await expect(this.page.locator('button:has-text("Load more")')).toBeVisible({ timeout: 10_000 });
  }
}
