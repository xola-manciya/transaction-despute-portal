import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DisputesService } from './disputes.service.js';
import { AppError } from '../../shared/errors.js';

// ─── Mock DB factory ──────────────────────────────────────────────────────────

function makeMockDb() {
  const chain = {
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    // Default: return this so callers can chain .offset(). Tests that use
    // limit as the terminal override with mockResolvedValueOnce.
    limit: vi.fn().mockReturnThis(),
    // Default terminal for offset-based data queries.
    offset: vi.fn().mockResolvedValue([]),
  };

  const insertChain = {
    values: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue([]),
  };

  const updateChain = {
    set: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue([]),
  };

  const mock = {
    select: vi.fn().mockReturnValue(chain),
    insert: vi.fn().mockReturnValue(insertChain),
    update: vi.fn().mockReturnValue(updateChain),
    transaction: vi.fn().mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(mock)),
    _chain: chain,
    _insertChain: insertChain,
    _updateChain: updateChain,
  };
  return mock;
}

// ─── Mock Redis factory ───────────────────────────────────────────────────────

function makeMockRedis() {
  return {
    publish: vi.fn().mockResolvedValue(0),
  };
}

// ─── Test-data helpers ────────────────────────────────────────────────────────

function makeTransaction(overrides: Record<string, unknown> = {}) {
  return { id: 'tx-id-1', ...overrides };
}

function makeDispute(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dispute-id-1',
    transactionId: 'tx-id-1',
    userId: 'user-id-1',
    assignedTo: null,
    reason: 'UNAUTHORISED_TRANSACTION' as const,
    status: 'PENDING' as const,
    description: 'Test dispute description that is long enough',
    agentNote: null,
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
    updatedAt: new Date('2024-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeNotification() {
  return {
    id: 'notif-id-1',
    userId: 'user-id-1',
    disputeId: 'dispute-id-1',
    title: 'Test',
    body: 'Test body',
    read: false,
    createdAt: new Date(),
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('DisputesService', () => {
  let mockDb: ReturnType<typeof makeMockDb>;
  let mockRedis: ReturnType<typeof makeMockRedis>;
  let service: DisputesService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDb = makeMockDb();
    mockRedis = makeMockRedis();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    service = new DisputesService(mockDb as any, mockRedis as any);
  });

  // ── create ────────────────────────────────────────────────────────────────

  describe('create', () => {
    it('creates a dispute on the happy path', async () => {
      // 1st select: transaction lookup
      mockDb._chain.limit.mockResolvedValueOnce([makeTransaction()]);
      // 2nd select: active dispute check (none)
      mockDb._chain.limit.mockResolvedValueOnce([]);
      // insert dispute (uses .returning())
      mockDb._insertChain.returning.mockResolvedValueOnce([makeDispute()]);
      // insert history does NOT use .returning(), so no mock needed
      // insert notification (uses .returning())
      mockDb._insertChain.returning.mockResolvedValueOnce([makeNotification()]);

      const result = await service.create('user-id-1', {
        transactionId: 'tx-id-1',
        reason: 'UNAUTHORISED_TRANSACTION',
        description: 'Test dispute description',
      });

      expect(result.customerId).toBe('user-id-1');
      expect(result.status).toBe('PENDING');
      expect(result.reason).toBe('UNAUTHORISED_TRANSACTION');
    });

    it('throws 404 when transaction does not belong to user', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([]); // transaction not found

      await expect(
        service.create('user-id-1', {
          transactionId: 'tx-id-1',
          reason: 'UNAUTHORISED_TRANSACTION',
          description: 'Test dispute description',
        }),
      ).rejects.toMatchObject({ statusCode: 404, code: 'TRANSACTION_NOT_FOUND' });
    });

    it('throws 409 when active dispute already exists for transaction', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([makeTransaction()]); // tx found
      mockDb._chain.limit.mockResolvedValueOnce([makeDispute()]); // existing active dispute

      await expect(
        service.create('user-id-1', {
          transactionId: 'tx-id-1',
          reason: 'UNAUTHORISED_TRANSACTION',
          description: 'Test dispute description',
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'DISPUTE_EXISTS' });
    });
  });

  // ── list ──────────────────────────────────────────────────────────────────

  describe('list', () => {
    it('CUSTOMER sees only their own disputes (cursor-based)', async () => {
      const disputes = [makeDispute(), makeDispute({ id: 'dispute-id-2' })];
      mockDb._chain.limit.mockResolvedValueOnce(disputes);

      const result = await service.list('user-id-1', 'CUSTOMER', { limit: 10, page: 1 });

      expect(result.data).toHaveLength(2);
      expect(result.hasMore).toBe(false);
      expect(result.nextCursor).toBeNull();
      // No total for cursor-based
      expect(result.total).toBeUndefined();
    });

    it('CUSTOMER list sets hasMore=true and returns nextCursor when extra row present', async () => {
      const disputes = [
        makeDispute({ id: 'd-1' }),
        makeDispute({ id: 'd-2' }),
        makeDispute({ id: 'd-3' }), // extra
      ];
      mockDb._chain.limit.mockResolvedValueOnce(disputes);

      const result = await service.list('user-id-1', 'CUSTOMER', { limit: 2, page: 1 });

      expect(result.hasMore).toBe(true);
      expect(result.data).toHaveLength(2);
      expect(result.nextCursor).toBe('d-2');
    });

    it('AGENT sees all disputes with total count (offset-based)', async () => {
      // Count query uses .limit(1)
      mockDb._chain.limit.mockResolvedValueOnce([{ count: 5 }]);
      // Data query uses .limit().offset() — offset is the terminal here
      mockDb._chain.offset.mockResolvedValueOnce([makeDispute()]);

      const result = await service.list('agent-id', 'AGENT', { limit: 10, page: 1 });

      expect(result.total).toBe(5);
      expect(result.page).toBe(1);
    });
  });

  // ── updateStatus ──────────────────────────────────────────────────────────

  describe('updateStatus', () => {
    it('transitions from PENDING to UNDER_REVIEW for AGENT', async () => {
      const dispute = makeDispute({ status: 'PENDING', assignedTo: 'agent-id' });
      const updated = makeDispute({ status: 'UNDER_REVIEW', assignedTo: 'agent-id' });

      mockDb._chain.limit.mockResolvedValueOnce([dispute]);
      mockDb._updateChain.returning.mockResolvedValueOnce([updated]);
      // insert history
      mockDb._insertChain.returning.mockResolvedValueOnce([]);

      const result = await service.updateStatus('agent-id', 'AGENT', 'dispute-id-1', {
        status: 'UNDER_REVIEW',
      });

      expect(result.status).toBe('UNDER_REVIEW');
    });

    it('throws 422 for an invalid transition', async () => {
      // PENDING → RESOLVED is not allowed
      const dispute = makeDispute({ status: 'PENDING', assignedTo: 'agent-id' });
      mockDb._chain.limit.mockResolvedValueOnce([dispute]);

      await expect(
        service.updateStatus('agent-id', 'AGENT', 'dispute-id-1', {
          status: 'RESOLVED',
        }),
      ).rejects.toMatchObject({ statusCode: 422, code: 'INVALID_TRANSITION' });
    });

    it('throws 404 when dispute does not exist', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([]);

      await expect(
        service.updateStatus('agent-id', 'AGENT', 'nonexistent-id', {
          status: 'UNDER_REVIEW',
        }),
      ).rejects.toMatchObject({ statusCode: 404, code: 'DISPUTE_NOT_FOUND' });
    });

    it('creates notification when transitioning to RESOLVED', async () => {
      const dispute = makeDispute({ status: 'UNDER_REVIEW', assignedTo: 'agent-id' });
      const updated = makeDispute({ status: 'RESOLVED', assignedTo: 'agent-id' });

      mockDb._chain.limit.mockResolvedValueOnce([dispute]);
      mockDb._updateChain.returning.mockResolvedValueOnce([updated]);
      // history insert does NOT use .returning(), no mock needed
      // notification insert uses .returning()
      mockDb._insertChain.returning.mockResolvedValueOnce([makeNotification()]);

      await service.updateStatus('agent-id', 'AGENT', 'dispute-id-1', {
        status: 'RESOLVED',
      });

      // history insert + notification insert + outbox_events insert = 3 calls
      expect(mockDb.insert).toHaveBeenCalledTimes(3);
      // redis.publish is now handled by OutboxRelay, not the service directly
      expect(mockRedis.publish).not.toHaveBeenCalled();
    });

    it('errors are AppError instances', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([]);

      const err = await service
        .updateStatus('agent-id', 'AGENT', 'x', { status: 'UNDER_REVIEW' })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(AppError);
    });
  });
});
