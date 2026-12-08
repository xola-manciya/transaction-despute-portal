import { type Page, expect } from '@playwright/test';

export class DisputeReviewPage {
  constructor(private page: Page) {}

  async goto(disputeId: string) {
    await this.page.goto(`/agent/disputes/${disputeId}`);
  }

  async assignToMe() {
    await this.page.click('button:has-text("Assign to Me")');
    await expect(
      this.page.locator('button:has-text("Assign to Me")'),
    ).not.toBeVisible({ timeout: 10_000 });
  }

  async requestMoreInfo(message: string) {
    await this.page.click('button:has-text("Request More Info")');
    await this.page.fill('textarea[placeholder*="Describe what documents"]', message);
    await this.page.click('button:has-text("Send Request")');
  }

  async resolveDispute(comment: string) {
    await this.page.click('button:has-text("Resolve Dispute")');
    if (comment) {
      await this.page.fill('textarea[placeholder*="Optional comment"]', comment);
    }
    await this.page.click('button:has-text("Confirm Resolve")');
  }

  async rejectDispute(comment: string) {
    await this.page.click('button:has-text("Reject Dispute")');
    await this.page.fill('textarea[placeholder*="Reason for rejection"]', comment);
    await this.page.click('button:has-text("Confirm Reject")');
  }

  async expectStatusBadge(status: string) {
    await expect(
      this.page.locator(`[class*="rounded"][class*="text-"]`).filter({ hasText: status }).first(),
    ).toBeVisible({ timeout: 10_000 });
  }

  async expectCaseClosed() {
    await expect(this.page.locator('text=Case Closed')).toBeVisible({ timeout: 10_000 });
  }

  async expectAssignButtonVisible() {
    await expect(this.page.locator('button:has-text("Assign to Me")')).toBeVisible({
      timeout: 5_000,
    });
  }

  async expectActionButtonsVisible() {
    await expect(this.page.locator('button:has-text("Request More Info")')).toBeVisible({
      timeout: 10_000,
    });
  }
}
