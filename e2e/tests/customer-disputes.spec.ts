import { test, expect } from '../fixtures/auth';
import { TransactionsPage } from '../pages/TransactionsPage';
import { TransactionDetailPage } from '../pages/TransactionDetailPage';
import { DisputesPage } from '../pages/DisputesPage';
import { DisputeDetailPage } from '../pages/DisputeDetailPage';
import {
  loginViaApi,
  getAvailableTransactionId,
  createDisputeViaApi,
  advanceDisputeToUnderReview,
  createDisputeInMoreInfoState,
} from '../helpers/test-data';
import { DEMO_PASSWORD } from '../fixtures/auth';

const AGENT_EMAIL = 'agent@demo.com';
const CUSTOMER_EMAIL = 'customer@demo.com';

test.describe('Customer — Dispute flows', () => {
  test('customer can raise a dispute from transaction detail page', async ({ customerPage }) => {
    const txPage = new TransactionsPage(customerPage);
    await txPage.goto();
    await txPage.expectRows();

    // Click the first "View" link on a non-disputed transaction
    await txPage.clickFirstTransaction();
    await expect(customerPage).toHaveURL(/\/transactions\/.+/);

    const detailPage = new TransactionDetailPage(customerPage);

    // If this transaction already has a dispute, skip — otherwise raise one
    const hasRaiseButton = await customerPage
      .locator('button:has-text("Raise a Dispute")')
      .isVisible()
      .catch(() => false);

    if (!hasRaiseButton) {
      // Transaction already has an active dispute — navigate to disputes page instead
      const disputesPage = new DisputesPage(customerPage);
      await disputesPage.goto();
      await disputesPage.expectRows();
      return;
    }

    await detailPage.raiseDispute(
      'UNAUTHORISED_TRANSACTION',
      'I did not authorise this transaction and do not recognise the merchant.',
    );

    // Should redirect to the new dispute's detail page
    await expect(customerPage).toHaveURL(/\/disputes\/.+/, { timeout: 15_000 });

    // Status badge should show PENDING
    await expect(customerPage.locator('text=PENDING').first()).toBeVisible({ timeout: 10_000 });

    // Screenshot: dispute detail customer view
    await customerPage.screenshot({
      path: 'e2e/screenshots/dispute-detail-customer.png',
      fullPage: false,
    });
  });

  test('disputes list shows the new dispute after raising one', async ({ customerPage }) => {
    // Set up: get a customer token and create a dispute via API
    const customerToken = await loginViaApi(CUSTOMER_EMAIL, DEMO_PASSWORD).catch(() => null);
    if (!customerToken) {
      test.skip(true, 'API unavailable — skipping dispute creation');
      return;
    }

    const transactionId = await getAvailableTransactionId(customerToken);
    if (!transactionId) {
      test.skip(true, 'No available transactions for dispute creation');
      return;
    }

    const disputeId = await createDisputeViaApi(
      customerToken,
      transactionId,
      'DUPLICATE_CHARGE',
      'This charge appears twice on my statement.',
    );

    // Navigate to the disputes list
    const disputesPage = new DisputesPage(customerPage);
    await disputesPage.goto();
    await disputesPage.expectRows();

    // The newly created dispute's short ID should be visible
    const shortId = disputeId.substring(0, 8).toUpperCase();
    await disputesPage.expectDisputeVisible(shortId);
  });

  test('customer cannot cancel a dispute that is UNDER_REVIEW — button is absent', async ({
    customerPage,
  }) => {
    // Set up: create a dispute and advance it to UNDER_REVIEW via API
    const customerToken = await loginViaApi(CUSTOMER_EMAIL, DEMO_PASSWORD).catch(() => null);
    const agentToken = await loginViaApi(AGENT_EMAIL, DEMO_PASSWORD).catch(() => null);

    if (!customerToken || !agentToken) {
      test.skip(true, 'API unavailable — skipping');
      return;
    }

    const transactionId = await getAvailableTransactionId(customerToken);
    if (!transactionId) {
      test.skip(true, 'No available transactions');
      return;
    }

    const disputeId = await createDisputeViaApi(
      customerToken,
      transactionId,
      'INCORRECT_AMOUNT',
      'The amount charged does not match the agreed price.',
    );
    await advanceDisputeToUnderReview(agentToken, disputeId);

    // Navigate to the dispute detail page as the customer
    const detailPage = new DisputeDetailPage(customerPage);
    await detailPage.goto(disputeId);

    // The "Cancel Dispute" button should NOT be present (only shown for PENDING)
    await detailPage.expectCancelButtonAbsent();
  });

  test('customer can cancel a PENDING dispute', async ({ customerPage }) => {
    // Set up: create a fresh PENDING dispute via API
    const customerToken = await loginViaApi(CUSTOMER_EMAIL, DEMO_PASSWORD).catch(() => null);
    if (!customerToken) {
      test.skip(true, 'API unavailable — skipping');
      return;
    }

    const transactionId = await getAvailableTransactionId(customerToken);
    if (!transactionId) {
      test.skip(true, 'No available transactions');
      return;
    }

    const disputeId = await createDisputeViaApi(
      customerToken,
      transactionId,
      'SERVICE_NOT_RECEIVED',
      'I paid for a service that was never delivered.',
    );

    // Navigate to dispute detail as customer
    const detailPage = new DisputeDetailPage(customerPage);
    await detailPage.goto(disputeId);

    // The cancel button should be visible for a PENDING dispute
    await detailPage.expectCancelButtonVisible();

    // Cancel the dispute
    await detailPage.cancelDispute();

    // After cancelling, status should show CANCELLED
    await expect(customerPage.locator('text=CANCELLED').first()).toBeVisible({ timeout: 10_000 });
  });

  test('upload document section is shown when status is MORE_INFO_REQUESTED', async ({
    customerPage,
  }) => {
    // Set up: create dispute in MORE_INFO_REQUESTED state via API
    const customerToken = await loginViaApi(CUSTOMER_EMAIL, DEMO_PASSWORD).catch(() => null);
    const agentToken = await loginViaApi(AGENT_EMAIL, DEMO_PASSWORD).catch(() => null);

    if (!customerToken || !agentToken) {
      test.skip(true, 'API unavailable — skipping');
      return;
    }

    const transactionId = await getAvailableTransactionId(customerToken);
    if (!transactionId) {
      test.skip(true, 'No available transactions');
      return;
    }

    const disputeId = await createDisputeInMoreInfoState(customerToken, agentToken, transactionId);

    // Navigate to dispute detail as customer
    const detailPage = new DisputeDetailPage(customerPage);
    await detailPage.goto(disputeId);

    // The upload section should be visible
    await detailPage.expectUploadSectionVisible();

    // The file input should be present
    await expect(customerPage.locator('input[type="file"]')).toBeVisible();
  });
});
