import { test, expect } from '../fixtures/auth';
import { DisputeDetailPage } from '../pages/DisputeDetailPage';
import {
  loginViaApi,
  getAvailableTransactionId,
  createDisputeViaApi,
  createDisputeInMoreInfoState,
} from '../helpers/test-data';

const CUSTOMER_EMAIL = 'customer@demo.com';
const AGENT_EMAIL = 'agent@demo.com';
const DEMO_PASSWORD = 'Demo1234!';
const API_BASE = process.env['API_BASE_URL'] ?? 'http://localhost:3000';

/** Minimal valid PDF bytes as a Buffer (keeps tests independent of file system). */
function minimalPdfBuffer(): Buffer {
  return Buffer.from(
    '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
      '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n' +
      'xref\n0 3\n0000000000 65535 f\n0000000009 00000 n\n' +
      '0000000058 00000 n\ntrailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n' +
      '110\n%%EOF',
  );
}

test.describe('Document IDOR — cross-customer access is blocked', () => {
  test('customer B cannot list documents for customer A dispute (403/404)', async () => {
    const customerAToken = await loginViaApi(CUSTOMER_EMAIL, DEMO_PASSWORD).catch(() => null);
    // Register a fresh customer B so we don't collide with seeded data
    const uniqueEmail = `idor-test-${Date.now()}@example.com`;
    const regRes = await fetch(`${API_BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: uniqueEmail, password: 'Demo1234!', name: 'IDOR Test User' }),
    });
    if (!regRes.ok || !customerAToken) {
      test.skip(true, 'API unavailable — skipping');
      return;
    }
    const regData = (await regRes.json()) as { accessToken: string };
    const customerBToken = regData.accessToken;

    const transactionId = await getAvailableTransactionId(customerAToken!).catch(() => null);
    if (!transactionId) {
      test.skip(true, 'No available transactions for customer A');
      return;
    }

    const disputeId = await createDisputeViaApi(
      customerAToken!,
      transactionId,
      'UNAUTHORISED_TRANSACTION',
      'IDOR test dispute',
    ).catch(() => null);
    if (!disputeId) {
      test.skip(true, 'Could not create dispute');
      return;
    }

    // Customer B tries to list documents for customer A's dispute
    const res = await fetch(`${API_BASE}/api/disputes/${disputeId}/documents`, {
      headers: { Authorization: `Bearer ${customerBToken}` },
    });

    // Must be 403 (forbidden) or 404 (dispute not visible to B at all)
    expect([403, 404]).toContain(res.status);
  });
});

test.describe('Document upload — client-side validation and upload flow', () => {
  test('upload fails client-side for file larger than 10 MB', async ({ customerPage }) => {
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

    const detailPage = new DisputeDetailPage(customerPage);
    await detailPage.goto(disputeId);
    await detailPage.expectUploadSectionVisible();

    // Set an oversized file (11 MB) directly via setInputFiles buffer API
    await customerPage.locator('input[type="file"]').setInputFiles({
      name: 'big-file.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.alloc(11 * 1024 * 1024, 0x41),
    });

    // Client-side validation should display the size error
    await expect(
      customerPage.locator('text=File size must be 10 MB or less'),
    ).toBeVisible({ timeout: 5_000 });
  });

  test('upload fails client-side for disallowed file type (.txt)', async ({ customerPage }) => {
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

    const detailPage = new DisputeDetailPage(customerPage);
    await detailPage.goto(disputeId);
    await detailPage.expectUploadSectionVisible();

    // Set a plain-text file (disallowed MIME type)
    await customerPage.locator('input[type="file"]').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('some text content'),
    });

    // Client-side validation should display the type error
    await expect(
      customerPage.locator('text=Only JPEG, PNG, and PDF files are allowed'),
    ).toBeVisible({ timeout: 5_000 });
  });

  test('uploaded PDF appears in the supporting documents list', async ({ customerPage }) => {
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

    const detailPage = new DisputeDetailPage(customerPage);
    await detailPage.goto(disputeId);
    await detailPage.expectUploadSectionVisible();

    // Upload a minimal valid PDF
    await customerPage.locator('input[type="file"]').setInputFiles({
      name: 'bank-statement.pdf',
      mimeType: 'application/pdf',
      buffer: minimalPdfBuffer(),
    });

    // Wait for the success confirmation
    await expect(
      customerPage.locator('text=Document uploaded successfully'),
    ).toBeVisible({ timeout: 15_000 });

    // The filename should appear in the supporting documents section
    await expect(customerPage.locator('text=bank-statement.pdf')).toBeVisible({ timeout: 5_000 });
  });

  test('document "Download" button is present after upload', async ({ customerPage }) => {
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

    const detailPage = new DisputeDetailPage(customerPage);
    await detailPage.goto(disputeId);
    await detailPage.expectUploadSectionVisible();

    // Upload a document
    await customerPage.locator('input[type="file"]').setInputFiles({
      name: 'evidence.pdf',
      mimeType: 'application/pdf',
      buffer: minimalPdfBuffer(),
    });

    await expect(
      customerPage.locator('text=Document uploaded successfully'),
    ).toBeVisible({ timeout: 15_000 });

    // The "Download" button uses window.open in a new tab (triggered by click handler).
    // Verify the button is present and accessible.
    const downloadButton = customerPage.locator('button:has-text("Download")').first();
    await expect(downloadButton).toBeVisible({ timeout: 5_000 });

    // The document section header should also be visible.
    await expect(customerPage.locator('h2:has-text("Supporting Documents")')).toBeVisible();
  });
});
