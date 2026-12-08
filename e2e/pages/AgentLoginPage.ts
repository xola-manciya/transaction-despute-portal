import { type Page, expect } from '@playwright/test';

export class AgentLoginPage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/agent/login');
  }

  async login(email: string, password: string) {
    await this.page.fill('#email', email);
    await this.page.fill('#password', password);
    await this.page.click('button[type="submit"]');
  }

  async expectRoleError() {
    await expect(this.page.locator('.bg-amber-50').first()).toBeVisible();
  }

  async expectVisible() {
    await expect(this.page.locator('h1:has-text("Agent Portal")')).toBeVisible();
  }
}
