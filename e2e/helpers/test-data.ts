/**
 * Test-data helpers that call the API directly to set up state before tests.
 * All functions accept pre-obtained bearer tokens; callers are responsible
 * for obtaining tokens via loginViaApi().
 */

const API_BASE = process.env['API_BASE_URL'] ?? 'http://localhost:3000';

// ─── Types ────────────────────────────────────────────────────────────────────

interface LoginResponse {
  accessToken: string;
  user: { userId: string; email: string; role: string; name: string };
}

interface Transaction {
  id: string;
  merchant: string;
  hasActiveDispute?: boolean;
}

interface TransactionListResponse {
  data: Transaction[];
  nextCursor: string | null;
  hasMore: boolean;
}

interface Dispute {
  id: string;
  status: string;
  transactionId: string;
  reason: string;
}

// ─── Auth helpers ─────────────────────────────────────────────────────────────

/**
 * Logs in via the API and returns the access token.
 */
export async function loginViaApi(email: string, password: string): Promise<string> {
  const response = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    throw new Error(`Login failed: ${response.status} ${response.statusText}`);
  }

  const data = (await response.json()) as LoginResponse;
  return data.accessToken;
}

// ─── Transaction helpers ──────────────────────────────────────────────────────

/**
 * Returns the first transaction ID for the authenticated customer.
 */
export async function getFirstTransactionId(token: string): Promise<string> {
  const response = await fetch(`${API_BASE}/api/transactions?limit=1`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch transactions: ${response.status}`);
  }

  const data = (await response.json()) as TransactionListResponse;

  if (data.data.length === 0) {
    throw new Error('No transactions found');
  }

  return data.data[0]!.id;
}

/**
 * Returns the ID of the first transaction that does not have an active dispute.
 * Returns null if no such transaction is found within the first page.
 */
export async function getAvailableTransactionId(token: string): Promise<string | null> {
  const response = await fetch(`${API_BASE}/api/transactions?limit=50`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    return null;
  }

  const data = (await response.json()) as TransactionListResponse;
  const available = data.data.find((tx) => !tx.hasActiveDispute);
  return available?.id ?? null;
}

// ─── Dispute helpers ──────────────────────────────────────────────────────────

/**
 * Creates a new dispute via the API and returns the dispute ID.
 */
export async function createDisputeViaApi(
  token: string,
  transactionId: string,
  reason: string,
  description: string,
): Promise<string> {
  const response = await fetch(`${API_BASE}/api/disputes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ transactionId, reason, description }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to create dispute: ${response.status} — ${body}`);
  }

  const data = (await response.json()) as Dispute;
  return data.id;
}

/**
 * Assigns a PENDING dispute to the agent (self-assign), transitioning it to
 * UNDER_REVIEW. The agentToken must belong to a user with AGENT or ADMIN role.
 */
export async function advanceDisputeToUnderReview(
  agentToken: string,
  disputeId: string,
): Promise<void> {
  const response = await fetch(`${API_BASE}/api/agent/disputes/${disputeId}/assign`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${agentToken}` },
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to assign dispute: ${response.status} — ${body}`);
  }
}

/**
 * Requests more info on an UNDER_REVIEW dispute, transitioning it to
 * MORE_INFO_REQUESTED. The agentToken must belong to the assigned agent.
 */
export async function requestMoreInfoViaApi(
  agentToken: string,
  disputeId: string,
  note: string,
): Promise<void> {
  const response = await fetch(`${API_BASE}/api/agent/disputes/${disputeId}/review`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${agentToken}`,
    },
    body: JSON.stringify({ action: 'REQUEST_INFO', note }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to request more info: ${response.status} — ${body}`);
  }
}

/**
 * Convenience: creates a dispute AND advances it to UNDER_REVIEW in one call.
 * Returns the dispute ID.
 */
export async function createAndAssignDispute(
  customerToken: string,
  agentToken: string,
  transactionId: string,
  reason = 'UNAUTHORISED_TRANSACTION',
  description = 'E2E test dispute created programmatically',
): Promise<string> {
  const disputeId = await createDisputeViaApi(customerToken, transactionId, reason, description);
  await advanceDisputeToUnderReview(agentToken, disputeId);
  return disputeId;
}

/**
 * Convenience: creates a dispute, assigns it, and requests more info.
 * Returns the dispute ID (which is now in MORE_INFO_REQUESTED status).
 */
export async function createDisputeInMoreInfoState(
  customerToken: string,
  agentToken: string,
  transactionId: string,
): Promise<string> {
  const disputeId = await createDisputeViaApi(
    customerToken,
    transactionId,
    'UNAUTHORISED_TRANSACTION',
    'E2E test dispute — created for MORE_INFO_REQUESTED state',
  );
  await advanceDisputeToUnderReview(agentToken, disputeId);
  await requestMoreInfoViaApi(agentToken, disputeId, 'Please provide a bank statement.');
  return disputeId;
}
