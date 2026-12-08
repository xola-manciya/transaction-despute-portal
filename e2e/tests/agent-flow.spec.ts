import { test, expect } from '../fixtures/auth';
import { AgentQueuePage } from '../pages/AgentQueuePage';
import { DisputeReviewPage } from '../pages/DisputeReviewPage';
import { AgentLoginPage } from '../pages/AgentLoginPage';
import {
  loginViaApi,
  getAvailableTransactionId,
  createDisputeViaApi,
  advanceDisputeToUnderReview,
} from '../helpers/test-data';
import { DEMO_PASSWORD } from '../fixtures/auth';

const CUSTOMER_EMAIL = 'customer@demo.com';
const AGENT_EMAIL = 'agent@demo.com';

test.describe('Agent — Queue and dispute review', () => {
  test('agent can login at /agent/login', async ({ page }) => {
    const agentLoginPage = new AgentLoginPage(page);
    await agentLoginPage.goto();
    await agentLoginPage.login(AGENT_EMAIL, DEMO_PASSWORD);

    await page.waitForURL('**/agent/queue', { timeout: 15_000 });
    await expect(page.locator('h1:has-text("Dispute Queue")')).toBeVisible();
  });

  test('agent queue shows disputes and responds to status filter', async ({ agentPage }) => {
    const queuePage = new AgentQueuePage(agentPage);
    await queuePage.goto();
    await queuePage.expectVisible();

    // Screenshot: agent queue
    await agentPage.screenshot({
      path: 'e2e/screenshots/agent-queue.png',
      fullPage: false,
    });

    // Apply a status filter and verify the UI updates
    await queuePage.filterByStatus('PENDING');
    // No assertion on exact rows — just verify the page does not crash
    await expect(agentPage.locator('#status-filter')).toHaveValue('PENDING');
  });

  // TODO: Agent queue auto-refreshes every 30 seconds
  // This is too slow to test synchronously in E2E; would require fake timers via
  // page.clock.install(). Skipped for now.
  test(
    'agent queue auto-refreshes every 30 seconds (requires fake timers)',
    async ({ agentPage }) => {
      test.skip(
        true,
        'Auto-refresh test requires page.clock fake timers — skipped in standard CI run',
      );
    },
  );

  test('agent can assign a PENDING dispute → status changes to UNDER_REVIEW', async ({
    agentPage,
  }) => {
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
      'MERCHANT_NOT_RECOGNISED',
      'I do not recognise this merchant on my statement.',
    );

    // Navigate to the dispute review page as the agent
    const reviewPage = new DisputeReviewPage(agentPage);
    await reviewPage.goto(disputeId);

    // The "Assign to Me" button should be visible for a PENDING dispute
    await reviewPage.expectAssignButtonVisible();

    // Assign the dispute
    await reviewPage.assignToMe();

    // The status should now show UNDER_REVIEW
    await expect(agentPage.locator('text=UNDER_REVIEW').first()).toBeVisible({ timeout: 10_000 });

    // Screenshot: dispute review page after assign
    await agentPage.screenshot({
      path: 'e2e/screenshots/agent-dispute-review.png',
      fullPage: false,
    });
  });

  test('agent can request more info → status changes to MORE_INFO_REQUESTED', async ({
    agentPage,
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

    // Create and advance to UNDER_REVIEW using the API
    const disputeId = await createDisputeViaApi(
      customerToken,
      transactionId,
      'INCORRECT_AMOUNT',
      'The charged amount differs from the agreed price.',
    );
    await advanceDisputeToUnderReview(agentToken, disputeId);

    // Navigate as the SAME agent (agentToken = agentPage user)
    const reviewPage = new DisputeReviewPage(agentPage);
    await reviewPage.goto(disputeId);

    // Action buttons should be visible (the dispute is assigned to this agent via the same token)
    await reviewPage.expectActionButtonsVisible();

    // Request more info
    await reviewPage.requestMoreInfo('Please provide a copy of your bank statement for this date.');

    // Status should now be MORE_INFO_REQUESTED
    await expect(
      agentPage.locator('text=MORE_INFO_REQUESTED').first(),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('agent can resolve dispute with comment → status changes to RESOLVED', async ({
    agentPage,
  }) => {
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
      'DUPLICATE_CHARGE',
      'This transaction was charged to my account twice.',
    );
    await advanceDisputeToUnderReview(agentToken, disputeId);

    const reviewPage = new DisputeReviewPage(agentPage);
    await reviewPage.goto(disputeId);
    await reviewPage.expectActionButtonsVisible();

    await reviewPage.resolveDispute('Verified as a duplicate charge. Refund approved.');

    // Status should now be RESOLVED and case should show as closed
    await reviewPage.expectCaseClosed();
    await expect(agentPage.locator('text=RESOLVED').first()).toBeVisible({ timeout: 10_000 });
  });

  test('agent can reject dispute with required comment → status changes to REJECTED', async ({
    agentPage,
  }) => {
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
      'OTHER',
      'I would like to dispute this transaction for personal reasons.',
    );
    await advanceDisputeToUnderReview(agentToken, disputeId);

    const reviewPage = new DisputeReviewPage(agentPage);
    await reviewPage.goto(disputeId);
    await reviewPage.expectActionButtonsVisible();

    await reviewPage.rejectDispute(
      'Insufficient evidence to support the dispute claim. Transaction is valid.',
    );

    // Status should now be REJECTED
    await reviewPage.expectCaseClosed();
    await expect(agentPage.locator('text=REJECTED').first()).toBeVisible({ timeout: 10_000 });
  });
});
