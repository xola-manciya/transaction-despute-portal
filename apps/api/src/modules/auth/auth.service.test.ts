import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthService } from './auth.service.js';
import { AppError } from '../../shared/errors.js';

// ─── Mocks ────────────────────────────────────────────────────────────────────

// Mock config to avoid process.exit on missing env vars
vi.mock('../../shared/config.js', () => ({
  config: {
    JWT_SECRET: 'test-secret-that-is-at-least-32-chars-long',
    JWT_REFRESH_SECRET: 'test-refresh-secret-32-chars-long-xx',
    JWT_ACCESS_EXPIRY: '15m',
    JWT_REFRESH_EXPIRY: '7d',
  },
}));

// Mock bcryptjs
vi.mock('bcryptjs', () => ({
  default: {
    hash: vi.fn().mockResolvedValue('$2a$12$hashed_password'),
    compare: vi.fn(),
  },
  hash: vi.fn().mockResolvedValue('$2a$12$hashed_password'),
  compare: vi.fn(),
}));

function makeMockDb(overrides: Record<string, unknown> = {}) {
  const selectResult = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([]),
    orderBy: vi.fn().mockReturnThis(),
  };
  const insertResult = {
    values: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue([
      { id: 'user-uuid-1', email: 'test@example.com', name: 'Test User', role: 'CUSTOMER' },
    ]),
  };

  return {
    select: vi.fn().mockReturnValue(selectResult),
    insert: vi.fn().mockReturnValue(insertResult),
    _selectResult: selectResult,
    _insertResult: insertResult,
    ...overrides,
  };
}

function makeMockRedis(multiGetResult: string | null = null) {
  const execMock = vi.fn().mockResolvedValue([[null, multiGetResult], [null, 1]]);
  const pipelineMock = { get: vi.fn().mockReturnThis(), del: vi.fn().mockReturnThis(), exec: execMock };
  return {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
    del: vi.fn().mockResolvedValue(1),
    getdel: vi.fn().mockResolvedValue(null),
    multi: vi.fn().mockReturnValue(pipelineMock),
    _execMock: execMock,
  };
}

const mockSign = vi.fn().mockReturnValue('mock.jwt.token');

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('AuthService', () => {
  let mockDb: ReturnType<typeof makeMockDb>;
  let mockRedis: ReturnType<typeof makeMockRedis>;
  let service: AuthService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDb = makeMockDb();
    mockRedis = makeMockRedis();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    service = new AuthService(mockDb as any, mockRedis as any, mockSign);
  });

  // ── register ───────────────────────────────────────────────────────────────

  describe('register', () => {
    it('inserts a user and returns a token pair when given valid input', async () => {
      // db.select(...).from(...).where(...).limit(...) → no existing user
      mockDb._selectResult.limit.mockResolvedValueOnce([]);

      // db.insert(users).values(...).returning(...) → new user
      mockDb._insertResult.returning.mockResolvedValueOnce([
        { id: 'new-user-id', email: 'new@example.com', name: 'New User', role: 'CUSTOMER' },
      ]);
      // db.insert(accounts).values(...).returning(...) → (we don't check return)
      mockDb._insertResult.returning.mockResolvedValueOnce([
        { id: 'account-id', accountNumber: 'ZA-1234-5678-9012' },
      ]);

      const result = await service.register({
        email: 'new@example.com',
        password: 'Demo1234!',
        name: 'New User',
      });

      expect(result).toMatchObject({
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
        user: {
          id: 'new-user-id',
          email: 'new@example.com',
          role: 'CUSTOMER',
          name: 'New User',
        },
      });
      expect(mockSign).toHaveBeenCalledOnce();
      expect(mockRedis.set).toHaveBeenCalledOnce();
    });

    it('returns silentConflict: true when the email already exists (M-03)', async () => {
      // db returns an existing user
      mockDb._selectResult.limit.mockResolvedValueOnce([{ id: 'existing-id' }]);

      const result = await service.register({
        email: 'taken@example.com',
        password: 'Demo1234!',
        name: 'Taken',
      });
      expect(result).toMatchObject({ silentConflict: true });
    });
  });

  // ── login ──────────────────────────────────────────────────────────────────

  describe('login', () => {
    it('returns a token pair with valid credentials', async () => {
      const { default: bcrypt } = await import('bcryptjs');
      (bcrypt.compare as ReturnType<typeof vi.fn>).mockResolvedValueOnce(true);

      mockDb._selectResult.limit.mockResolvedValueOnce([
        {
          id: 'user-id',
          email: 'user@example.com',
          name: 'Test User',
          role: 'CUSTOMER',
          passwordHash: '$2a$12$hashed',
        },
      ]);

      const result = await service.login({
        email: 'user@example.com',
        password: 'Demo1234!',
      });

      expect(result).toMatchObject({
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
        user: { id: 'user-id', email: 'user@example.com' },
      });
    });

    it('throws AppError 401 when the password is wrong', async () => {
      const { default: bcrypt } = await import('bcryptjs');
      (bcrypt.compare as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);

      mockDb._selectResult.limit.mockResolvedValueOnce([
        {
          id: 'user-id',
          email: 'user@example.com',
          name: 'Test',
          role: 'CUSTOMER',
          passwordHash: '$2a$12$hashed',
        },
      ]);

      await expect(
        service.login({ email: 'user@example.com', password: 'WrongPassword1!' }),
      ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_CREDENTIALS' });
    });

    it('throws AppError 401 when the user does not exist', async () => {
      mockDb._selectResult.limit.mockResolvedValueOnce([]);

      await expect(
        service.login({ email: 'nobody@example.com', password: 'Demo1234!' }),
      ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_CREDENTIALS' });
    });
  });

  // ── generateTokenPair ──────────────────────────────────────────────────────

  describe('generateTokenPair', () => {
    it('returns an object with accessToken, refreshToken, and user', async () => {
      const result = await service.generateTokenPair({
        id: 'some-id',
        email: 'some@example.com',
        name: 'Some User',
        role: 'CUSTOMER',
      });

      expect(result).toMatchObject({
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
        user: {
          id: 'some-id',
          email: 'some@example.com',
          role: 'CUSTOMER',
          name: 'Some User',
        },
      });
      // refreshToken should be a hex string of 80 chars (40 bytes * 2)
      expect(result.refreshToken).toMatch(/^[0-9a-f]{80}$/);
      // Redis should have been called with the refresh key
      expect(mockRedis.set).toHaveBeenCalledWith(
        expect.stringMatching(/^refresh:/),
        'some-id',
        'EX',
        expect.any(Number),
      );
    });
  });

  // ── refresh ────────────────────────────────────────────────────────────────

  describe('refresh', () => {
    it('throws AppError 401 when the refresh token is not in Redis', async () => {
      // MULTI/EXEC returns [[null, null], [null, 1]] when key is absent
      mockRedis._execMock.mockResolvedValueOnce([[null, null], [null, 0]]);

      await expect(service.refresh('invalid-token')).rejects.toMatchObject({
        statusCode: 401,
        code: 'INVALID_REFRESH_TOKEN',
      });
    });
  });

  // ── logout ─────────────────────────────────────────────────────────────────

  describe('logout', () => {
    it('deletes the refresh token from Redis', async () => {
      await service.logout('some-refresh-token');
      expect(mockRedis.del).toHaveBeenCalledWith('refresh:some-refresh-token');
    });
  });
});
