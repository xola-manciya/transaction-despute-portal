import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotificationsService } from './notifications.service.js';
import { AppError } from '../../shared/errors.js';

// ─── Mock DB factory ──────────────────────────────────────────────────────────

function makeMockDb() {
  const chain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockResolvedValue([]),
    limit: vi.fn().mockResolvedValue([]),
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

  return {
    select: vi.fn().mockReturnValue(chain),
    insert: vi.fn().mockReturnValue(insertChain),
    update: vi.fn().mockReturnValue(updateChain),
    _chain: chain,
    _insertChain: insertChain,
    _updateChain: updateChain,
  };
}

// ─── Mock Redis factory ───────────────────────────────────────────────────────

function makeMockRedis() {
  return {
    publish: vi.fn().mockResolvedValue(0),
  };
}

// ─── Test-data helpers ────────────────────────────────────────────────────────

function makeNotification(overrides: Record<string, unknown> = {}) {
  return {
    id: 'notif-id-1',
    userId: 'user-id-1',
    disputeId: 'dispute-id-1',
    title: 'Dispute submitted',
    body: 'Your dispute has been submitted.',
    read: false,
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('NotificationsService', () => {
  let mockDb: ReturnType<typeof makeMockDb>;
  let mockRedis: ReturnType<typeof makeMockRedis>;
  let service: NotificationsService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDb = makeMockDb();
    mockRedis = makeMockRedis();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    service = new NotificationsService(mockDb as any, mockRedis as any);
  });

  // ── create ────────────────────────────────────────────────────────────────

  describe('create', () => {
    it('inserts a notification row and publishes to Redis', async () => {
      mockDb._insertChain.returning.mockResolvedValueOnce([makeNotification()]);

      const result = await service.create(
        'user-id-1',
        'DISPUTE_CREATED',
        'Dispute submitted',
        'Your dispute has been submitted.',
        { disputeId: 'dispute-id-1' },
      );

      expect(mockDb.insert).toHaveBeenCalledOnce();
      expect(mockRedis.publish).toHaveBeenCalledOnce();
      expect(mockRedis.publish).toHaveBeenCalledWith(
        'notifications:user-id-1',
        expect.any(String),
      );
      expect(result.title).toBe('Dispute submitted');
    });

    it('throws 500 when insert returns no rows', async () => {
      mockDb._insertChain.returning.mockResolvedValueOnce([]);

      await expect(
        service.create('user-id-1', 'TYPE', 'Title', 'Body'),
      ).rejects.toMatchObject({ statusCode: 500 });
    });
  });

  // ── list ──────────────────────────────────────────────────────────────────

  describe('list', () => {
    it('returns notifications with correct unreadCount', async () => {
      mockDb._chain.orderBy.mockResolvedValueOnce([
        makeNotification({ read: false }),
        makeNotification({ id: 'notif-2', read: true }),
        makeNotification({ id: 'notif-3', read: false }),
      ]);

      const result = await service.list('user-id-1');

      expect(result.data).toHaveLength(3);
      expect(result.unreadCount).toBe(2);
    });

    it('returns empty list with unreadCount 0 when no notifications', async () => {
      mockDb._chain.orderBy.mockResolvedValueOnce([]);

      const result = await service.list('user-id-1');

      expect(result.data).toHaveLength(0);
      expect(result.unreadCount).toBe(0);
    });
  });

  // ── markRead ─────────────────────────────────────────────────────────────

  describe('markRead', () => {
    it('updates the read flag when the notification belongs to the user', async () => {
      mockDb._updateChain.returning.mockResolvedValueOnce([{ id: 'notif-id-1' }]);

      await expect(service.markRead('user-id-1', 'notif-id-1')).resolves.toBeUndefined();
    });

    it('throws 404 when no matching notification is found (enforces userId scoping)', async () => {
      mockDb._updateChain.returning.mockResolvedValueOnce([]); // wrong user or bad id

      await expect(service.markRead('wrong-user', 'notif-id-1')).rejects.toMatchObject({
        statusCode: 404,
        code: 'NOTIFICATION_NOT_FOUND',
      });
    });

    it('throws AppError instances', async () => {
      mockDb._updateChain.returning.mockResolvedValueOnce([]);

      const err = await service.markRead('user-id-1', 'notif-id-1').catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
    });
  });
});
