import { type Page, expect } from '@playwright/test';

export class DisputeDetailPage {
  constructor(private page: Page) {}

  async goto(disputeId: string) {
    await this.page.goto(`/disputes/${disputeId}`);
  }

  async uploadDocument(filePath: string) {
    const fileInput = this.page.locator('input[type="file"]');
    await fileInput.setInputFiles(filePath);
  }

  async cancelDispute() {
    await this.page.click('button:has-text("Cancel Dispute")');
    // Confirm in the dialog
    await this.page.click('button:has-text("Yes, cancel dispute")');
  }

  async expectStatus(status: string) {
    // The Badge component renders the status text
    await expect(
      this.page.locator(`[class*="rounded"][class*="text-"]`).filter({ hasText: status }).first(),
    ).toBeVisible({ timeout: 10_000 });
  }

  async expectTimeline() {
    await expect(this.page.locator('h2:has-text("Activity Timeline")')).toBeVisible({
      timeout: 10_000,
    });
  }

  async expectCancelButtonVisible() {
    await expect(this.page.locator('button:has-text("Cancel Dispute")')).toBeVisible();
  }

  async expectCancelButtonAbsent() {
    await expect(this.page.locator('button:has-text("Cancel Dispute")')).not.toBeVisible();
  }

  async expectUploadSectionVisible() {
    await expect(this.page.locator('text=More information required')).toBeVisible({
      timeout: 10_000,
    });
  }

  async expectUploadSectionAbsent() {
    await expect(this.page.locator('text=More information required')).not.toBeVisible();
  }
}
