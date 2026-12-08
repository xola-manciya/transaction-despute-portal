import { type Page, expect } from '@playwright/test';

export class TransactionDetailPage {
  constructor(private page: Page) {}

  async goto(transactionId: string) {
    await this.page.goto(`/transactions/${transactionId}`);
  }

  async raiseDispute(reason: string, description: string) {
    // Click "Raise a Dispute" to show the form
    await this.page.click('button:has-text("Raise a Dispute")');

    // Fill in the reason select
    await this.page.selectOption('#reason', reason);

    // Fill in the description textarea
    await this.page.fill('#description', description);

    // Submit the form
    await this.page.click('button:has-text("Submit Dispute")');
  }

  async expectActiveDispute() {
    await expect(
      this.page.locator('text=Active dispute on this transaction'),
    ).toBeVisible({ timeout: 10_000 });
  }

  async expectRaiseDisputeButtonVisible() {
    await expect(this.page.locator('button:has-text("Raise a Dispute")')).toBeVisible();
  }

  async expectNoRaiseDisputeButton() {
    await expect(this.page.locator('button:has-text("Raise a Dispute")')).not.toBeVisible();
  }
}
