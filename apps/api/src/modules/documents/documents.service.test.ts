import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Readable } from 'node:stream';

// Mock config before importing anything that transitively imports it
vi.mock('../../shared/config.js', () => ({
  config: {
    STORAGE_BUCKET: 'dispute-documents',
    STORAGE_ENDPOINT: 'http://minio:9000',
    STORAGE_REGION: 'us-east-1',
    DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    REDIS_URL: 'redis://localhost:6379',
  },
}));

import { DocumentsService } from './documents.service.js';
import { AppError } from '../../shared/errors.js';

// ─── Mock DB factory ──────────────────────────────────────────────────────────

function makeMockDb() {
  const chain = {
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([]),
  };

  const insertChain = {
    values: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue([]),
  };

  const deleteChain = {
    where: vi.fn().mockResolvedValue([]),
  };

  return {
    select: vi.fn().mockReturnValue(chain),
    insert: vi.fn().mockReturnValue(insertChain),
    delete: vi.fn().mockReturnValue(deleteChain),
    _chain: chain,
    _insertChain: insertChain,
  };
}

// ─── Mock S3 factory ──────────────────────────────────────────────────────────

function makeMockS3() {
  return {
    send: vi.fn().mockResolvedValue({}),
  };
}

// Mock the s3-request-presigner module
vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn().mockResolvedValue('https://presigned.example.com/file'),
}));

// ─── Test-data helpers ────────────────────────────────────────────────name────

function makeDispute(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dispute-id-1',
    userId: 'user-id-1',
    status: 'MORE_INFO_REQUESTED',
    transactionId: 'tx-id-1',
    assignedTo: null,
    reason: 'UNAUTHORISED_TRANSACTION',
    description: 'Test',
    agentNote: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeDocument(overrides: Record<string, unknown> = {}) {
  return {
    id: 'doc-id-1',
    disputeId: 'dispute-id-1',
    filename: 'test.pdf',
    storagePath: 'disputes/dispute-id-1/uuid.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1024,
    uploadedBy: 'user-id-1',
    uploadedAt: new Date(),
    ...overrides,
  };
}

function makeReadableStream(content = 'hello world'): Readable {
  return Readable.from([Buffer.from(content)]);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('DocumentsService', () => {
  let mockDb: ReturnType<typeof makeMockDb>;
  let mockS3: ReturnType<typeof makeMockS3>;
  let service: DocumentsService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDb = makeMockDb();
    mockS3 = makeMockS3();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    service = new DocumentsService(mockDb as any, mockS3 as any);
  });

  // ── upload ────────────────────────────────────────────────────────────────

  describe('upload', () => {
    it('uploads a PDF file and returns a document with presigned URL', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([makeDispute()]); // dispute lookup
      mockDb._insertChain.returning.mockResolvedValueOnce([makeDocument()]); // insert

      const result = await service.upload(
        'user-id-1',
        'dispute-id-1',
        {
          filename: 'bank_statement.pdf',
          contentType: 'application/pdf',
          body: makeReadableStream(),
        },
        'CUSTOMER',
      );

      expect(result.filename).toBe('test.pdf');
      expect(result.url).toBe('https://presigned.example.com/file');
      expect(mockS3.send).toHaveBeenCalledOnce();
    });

    it('throws 415 for an unsupported content type', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([makeDispute()]);

      await expect(
        service.upload(
          'user-id-1',
          'dispute-id-1',
          {
            filename: 'virus.exe',
            contentType: 'application/x-msdownload',
            body: makeReadableStream(),
          },
          'CUSTOMER',
        ),
      ).rejects.toMatchObject({ statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE' });
    });

    it('throws 404 when dispute does not exist', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([]); // dispute not found

      await expect(
        service.upload(
          'user-id-1',
          'nonexistent-dispute',
          {
            filename: 'file.pdf',
            contentType: 'application/pdf',
            body: makeReadableStream(),
          },
          'CUSTOMER',
        ),
      ).rejects.toMatchObject({ statusCode: 404, code: 'DISPUTE_NOT_FOUND' });
    });

    it('throws 403 when CUSTOMER does not own the dispute', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([makeDispute({ userId: 'other-user-id' })]);

      await expect(
        service.upload(
          'user-id-1',
          'dispute-id-1',
          {
            filename: 'file.pdf',
            contentType: 'application/pdf',
            body: makeReadableStream(),
          },
          'CUSTOMER',
        ),
      ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    });

    it('errors are AppError instances', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([]);

      const err = await service
        .upload('user-id-1', 'dispute-id-1', {
          filename: 'f.pdf',
          contentType: 'application/pdf',
          body: makeReadableStream(),
        }, 'CUSTOMER')
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(AppError);
    });
  });

  // ── list ──────────────────────────────────────────────────────────────────

  describe('list', () => {
    it('returns documents with presigned URLs', async () => {
      // First select: access check on disputes table, terminates at .limit(1)
      const accessChain = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValueOnce([makeDispute()]),
      };
      // Second select: document list on disputeDocuments, terminates at .where()
      const docListChain = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([makeDocument()]),
      };
      mockDb.select
        .mockReturnValueOnce(accessChain as unknown as ReturnType<typeof makeMockDb>['select'])
        .mockReturnValueOnce(docListChain as unknown as ReturnType<typeof makeMockDb>['select']);

      const result = await service.list('user-id-1', 'CUSTOMER', 'dispute-id-1');

      expect(Array.isArray(result.data)).toBe(true);
    });

    it('throws 403 when CUSTOMER does not own the dispute', async () => {
      mockDb._chain.limit.mockResolvedValueOnce([makeDispute({ userId: 'other-user' })]);

      await expect(
        service.list('user-id-1', 'CUSTOMER', 'dispute-id-1'),
      ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    });
  });
});
