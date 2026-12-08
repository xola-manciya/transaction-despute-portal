import { test, expect } from '../fixtures/auth';
import { DashboardPage } from '../pages/DashboardPage';
import { TransactionsPage } from '../pages/TransactionsPage';

test.describe('Customer — Transactions', () => {
  test('dashboard shows account cards and recent transactions', async ({ customerPage }) => {
    const dashboard = new DashboardPage(customerPage);
    await dashboard.goto();

    await dashboard.expectAccountCards();
    await dashboard.expectRecentTransactions();

    // Screenshot: desktop dashboard
    await customerPage.screenshot({
      path: 'e2e/screenshots/dashboard-desktop.png',
      fullPage: false,
    });
  });

  test('transactions page loads with a list of transactions', async ({ customerPage }) => {
    const txPage = new TransactionsPage(customerPage);
    await txPage.goto();

    // The seed data creates 50 transactions, so the table should have rows
    await txPage.expectRows();
    await expect(customerPage.locator('h1:has-text("Transactions")')).toBeVisible();
  });

  test('filter by type=DEBIT shows only debit rows', async ({ customerPage }) => {
    const txPage = new TransactionsPage(customerPage);
    await txPage.goto();
    await txPage.expectRows();

    await txPage.filterByType('DEBIT');

    // After filtering, all visible amount cells should have the red "−" prefix
    // The seed creates all transactions as DEBIT type
    const rowCount = await txPage.getRowCount();
    expect(rowCount).toBeGreaterThan(0);

    // Every amount cell for a DEBIT row should start with "−"
    const amountCells = customerPage.locator('table tbody tr td:nth-child(4)');
    const count = await amountCells.count();
    for (let i = 0; i < count; i++) {
      const text = await amountCells.nth(i).textContent();
      expect(text?.trim()).toMatch(/^[−-]/);
    }
  });

  test('search for a merchant term returns filtered results', async ({ customerPage }) => {
    const txPage = new TransactionsPage(customerPage);
    await txPage.goto();
    await txPage.expectRows();

    // "Shell" appears in several seed transactions
    await txPage.search('Shell');

    const rowCount = await txPage.getRowCount();
    expect(rowCount).toBeGreaterThan(0);

    // All visible rows should contain "Shell" in the merchant column
    const merchantCells = customerPage.locator('table tbody tr td:nth-child(2)');
    const cellCount = await merchantCells.count();
    for (let i = 0; i < cellCount; i++) {
      const text = await merchantCells.nth(i).textContent();
      expect(text?.toLowerCase()).toContain('shell');
    }
  });

  test('load more appends more rows', async ({ customerPage }) => {
    const txPage = new TransactionsPage(customerPage);
    await txPage.goto();
    await txPage.expectRows();

    // With 50 seed transactions and limit=20, there should be a "Load more" button
    await txPage.expectLoadMoreVisible();

    const countBefore = await txPage.getRowCount();
    await txPage.clickLoadMore();

    // After loading more, row count should increase
    await customerPage.waitForTimeout(1000);
    const countAfter = await txPage.getRowCount();
    expect(countAfter).toBeGreaterThan(countBefore);
  });

  test('clicking a transaction row navigates to detail page', async ({ customerPage }) => {
    const txPage = new TransactionsPage(customerPage);
    await txPage.goto();
    await txPage.expectRows();

    await txPage.clickFirstTransaction();

    // Should be on the transaction detail page
    await expect(customerPage).toHaveURL(/\/transactions\/.+/);
    await expect(customerPage.locator('h1:has-text("Transaction Detail")')).toBeVisible();
  });
});
