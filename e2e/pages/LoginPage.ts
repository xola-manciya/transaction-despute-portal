import { type Page, expect } from '@playwright/test';

export class LoginPage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/login');
  }

  async login(email: string, password: string) {
    await this.page.fill('#email', email);
    await this.page.fill('#password', password);
    await this.page.click('button[type="submit"]');
  }

  async expectError() {
    await expect(this.page.locator('.bg-red-50').first()).toBeVisible();
  }

  async expectVisible() {
    await expect(this.page.locator('h2:has-text("Sign in")')).toBeVisible();
  }
}
