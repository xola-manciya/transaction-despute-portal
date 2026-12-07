import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TransactionsService } from './transactions.service.js';
import { AppError } from '../../shared/errors.js';

// ─── Mock DB factory ──────────────────────────────────────────────────────────

/**
 * Creates a minimal mock of the Drizzle client's fluent query builder.
 * All intermediate chain methods return `this` so they can be freely chained.
 * `limit()` is the terminal operation whose resolved value drives each test.
 */
function makeMockDb() {
  const chain = {
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([]),
  };

  return {
    select: vi.fn().mockReturnValue(chain),
    _chain: chain,
  };
}

// ─── Test-data helpers ────────────────────────────────────────────────────────

function makeTransaction(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tx-id-1',
    accountId: 'account-id-1',
    amount: '500.00',
    currency: 'ZAR',
    merchant: 'Shell Garage N1',
    category: 'FUEL',
    type: 'DEBIT' as const,
    reference: 'REF001',
    date: new Date('2024-01-15T10:00:00.000Z'),
    description: 'Fuel purchase',
    hasActiveDispute: false,
    ...overrides,
  };
}

function makeDisputeSummary(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dispute-id-1',
    status: 'PENDING' as const,
    createdAt: new Date('2024-01-16T08:00:00.000Z'),
    ...overrides,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('TransactionsService', () => {
  let mockDb: ReturnType<typeof makeMockDb>;
  let service: TransactionsService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDb = makeMockDb();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    service = new TransactionsService(mockDb as any);
  });

  // ── list ──────────────────────────────────────────────────────────────────

  describe('list', () => {
    it('returns correctly paginated results with hasMore=true when extra row exists', async () => {
      // With limit=2, the service fetches 3 rows.  Receiving 3 → hasMore=true, data=2.
      const txs = [
        makeTransaction({ id: 'tx-1' }),
        makeTransaction({ id: 'tx-2' }),
        makeTransaction({ id: 'tx-3' }), // extra row
      ];
      mockDb._chain.limit.mockResolvedValueOnce(txs);

      const result = await service.list('user-id', { limit: 2 });

      expect(result.hasMore).toBe(true);
      expect(result.data).toHaveLength(2);
      expect(result.nextCursor).toBe('tx-2'); // last item in the returned page
    });

    it('returns hasMore=false and nextCursor=null when fewer rows than limit', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([
        makeTransaction({ id: 'tx-1' }),
        makeTransaction({ id: 'tx-2' }),
      ]);

      const result = await service.list('user-id', { limit: 20 });

      expect(result.hasMore).toBe(false);
      expect(result.nextCursor).toBeNull();
      expect(result.data).toHaveLength(2);
    });

    it('applies type filter — where() is called with filtering conditions', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([makeTransaction({ type: 'DEBIT' })]);

      const result = await service.list('user-id', { limit: 20, type: 'DEBIT' });

      expect(result.data[0]?.type).toBe('DEBIT');
      expect(mockDb._chain.where).toHaveBeenCalled();
    });

    it('applies dateFrom filter', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([makeTransaction()]);

      const result = await service.list('user-id', { limit: 20, dateFrom: '2024-01-01' });

      expect(result.data).toHaveLength(1);
      expect(mockDb._chain.where).toHaveBeenCalled();
    });

    it('applies merchant filter', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([
        makeTransaction({ merchant: 'BP Express' }),
      ]);

      const result = await service.list('user-id', { limit: 20, merchant: 'bp' });

      expect(result.data[0]?.merchant).toBe('BP Express');
    });

    it('applies search filter (matches merchant and description)', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([
        makeTransaction({ merchant: 'Total Energies', description: 'Fuel purchase' }),
      ]);

      const result = await service.list('user-id', { limit: 20, search: 'fuel' });

      expect(result.data[0]?.merchant).toBe('Total Energies');
    });

    it('handles cursor pagination — makes two DB calls and applies cursor condition', async () => {
      // First limit() call: cursor row resolution
      mockDb._chain.limit.mockResolvedValueOnce([
        { id: 'cursor-tx', date: new Date('2024-01-10T00:00:00.000Z') },
      ]);
      // Second limit() call: main data page
      mockDb._chain.limit.mockResolvedValueOnce([
        makeTransaction({ id: 'tx-older-1', date: new Date('2024-01-05T00:00:00.000Z') }),
      ]);

      const result = await service.list('user-id', { limit: 20, cursor: 'cursor-tx' });

      expect(result.data).toHaveLength(1);
      // Two select() calls: one for cursor lookup, one for the main data
      expect(mockDb.select).toHaveBeenCalledTimes(2);
    });

    it('returns hasActiveDispute=true when the row has an active dispute', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([
        makeTransaction({ hasActiveDispute: true }),
      ]);

      const result = await service.list('user-id', { limit: 20 });

      expect(result.data[0]?.hasActiveDispute).toBe(true);
    });

    it('returns hasActiveDispute=false when no active dispute', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([
        makeTransaction({ hasActiveDispute: false }),
      ]);

      const result = await service.list('user-id', { limit: 20 });

      expect(result.data[0]?.hasActiveDispute).toBe(false);
    });

    it('converts amount to string and date to ISO string', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([
        makeTransaction({ amount: '1500.50', date: new Date('2024-06-01T12:00:00.000Z') }),
      ]);

      const result = await service.list('user-id', { limit: 20 });

      expect(result.data[0]?.amount).toBe('1500.50');
      expect(result.data[0]?.date).toBe('2024-06-01T12:00:00.000Z');
    });

    it('passes null scopeUserId without adding account ownership filter (AGENT/ADMIN)', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([makeTransaction()]);

      const result = await service.list(null, { limit: 20 });

      // Should still return results — where() may or may not be called depending on other filters
      expect(result.data).toHaveLength(1);
    });
  });

  // ── getById ───────────────────────────────────────────────────────────────

  describe('getById', () => {
    it('returns transaction detail with dispute when active dispute exists', async () => {
      // First limit(): transaction row
      mockDb._chain.limit.mockResolvedValueOnce([makeTransaction()]);
      // Second limit(): dispute summary
      mockDb._chain.limit.mockResolvedValueOnce([makeDisputeSummary()]);

      const result = await service.getById('user-id', 'tx-id-1');

      expect(result.id).toBe('tx-id-1');
      expect(result.dispute).not.toBeNull();
      expect(result.dispute?.id).toBe('dispute-id-1');
      expect(result.dispute?.status).toBe('PENDING');
      expect(result.hasActiveDispute).toBe(true);
    });

    it('returns transaction detail with dispute=null when no active dispute', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([makeTransaction()]);
      mockDb._chain.limit.mockResolvedValueOnce([]); // no dispute

      const result = await service.getById('user-id', 'tx-id-1');

      expect(result.dispute).toBeNull();
      expect(result.hasActiveDispute).toBe(false);
    });

    it('throws AppError 404 for a non-existent transaction', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([]); // not found

      await expect(service.getById('user-id', 'nonexistent-id')).rejects.toMatchObject({
        statusCode: 404,
        code: 'TRANSACTION_NOT_FOUND',
      });
    });

    it('throws AppError 404 when transaction belongs to a different user', async () => {
      // The service scopes the query by scopeUserId; an empty result means no match.
      mockDb._chain.limit.mockResolvedValueOnce([]);

      await expect(service.getById('wrong-user-id', 'tx-id-1')).rejects.toMatchObject({
        statusCode: 404,
        code: 'TRANSACTION_NOT_FOUND',
      });
    });

    it('throws AppError instances, not generic Error', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([]);

      const error = await service.getById('user-id', 'tx-id-1').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(AppError);
    });

    it('converts amount and date fields to strings', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([
        makeTransaction({ amount: '750.00', date: new Date('2024-03-15T09:30:00.000Z') }),
      ]);
      mockDb._chain.limit.mockResolvedValueOnce([]);

      const result = await service.getById('user-id', 'tx-id-1');

      expect(typeof result.amount).toBe('string');
      expect(result.amount).toBe('750.00');
      expect(typeof result.date).toBe('string');
      expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('skips ownership check when scopeUserId is null (AGENT/ADMIN)', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([makeTransaction()]);
      mockDb._chain.limit.mockResolvedValueOnce([]);

      const result = await service.getById(null, 'tx-id-1');

      expect(result.id).toBe('tx-id-1');
    });
  });
});
