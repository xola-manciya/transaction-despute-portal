import { eq, and } from 'drizzle-orm';
import { PassThrough } from 'node:stream';
import type { Readable } from 'node:stream';
import { PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { S3Client } from '@aws-sdk/client-s3';
import { disputes, disputeDocuments } from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import { AppError } from '../../shared/errors.js';
import { config } from '../../shared/config.js';
import type { DocumentResponse, DocumentListResponse } from './documents.schema.js';
import type { Role } from '../../shared/types.js';

const ALLOWED_CONTENT_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const PRESIGNED_URL_EXPIRY = 3600; // 1 hour in seconds

export class DocumentsService {
  constructor(
    private readonly db: Db,
    private readonly s3: S3Client,
  ) {}

  async getPresignedUrl(key: string): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: config.S3_BUCKET,
      Key: key,
    });
    return getSignedUrl(this.s3, command, { expiresIn: PRESIGNED_URL_EXPIRY });
  }

  async upload(
    userId: string,
    disputeId: string,
    file: { filename: string; contentType: string; body: Readable },
    role: Role,
  ): Promise<DocumentResponse> {
    // Verify dispute exists and check access
    const [dispute] = await this.db
      .select()
      .from(disputes)
      .where(eq(disputes.id, disputeId))
      .limit(1);

    if (!dispute) {
      throw new AppError(404, 'DISPUTE_NOT_FOUND', 'Dispute not found');
    }

    if (role === 'CUSTOMER' && dispute.userId !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this dispute');
    }

    // Validate content type
    if (!ALLOWED_CONTENT_TYPES.includes(file.contentType as (typeof ALLOWED_CONTENT_TYPES)[number])) {
      throw new AppError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        `Content type ${file.contentType} is not allowed. Accepted: ${ALLOWED_CONTENT_TYPES.join(', ')}`,
      );
    }

    // Derive extension from content type
    const extMap: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'application/pdf': 'pdf',
    };
    const ext = extMap[file.contentType] ?? 'bin';
    const fileId = crypto.randomUUID();
    const s3Key = `disputes/${disputeId}/${fileId}.${ext}`;

    // Stream file to S3 while counting bytes (never buffer the whole file)
    let byteCount = 0;
    const countingStream = new PassThrough();
    countingStream.on('data', (chunk: Buffer) => {
      byteCount += chunk.length;
    });
    file.body.pipe(countingStream);

    await this.s3.send(
      new PutObjectCommand({
        Bucket: config.S3_BUCKET,
        Key: s3Key,
        Body: countingStream,
        ContentType: file.contentType,
      }),
    );

    // Enforce size limit after upload
    if (byteCount > MAX_FILE_SIZE) {
      // Clean up oversized upload
      try {
        await this.s3.send(
          new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: s3Key }),
        );
      } catch {
        // best-effort cleanup
      }
      throw new AppError(413, 'FILE_TOO_LARGE', 'File exceeds the maximum size of 10 MB');
    }

    // L-07: Strip characters that have special meaning in paths or could
    // cause rendering issues if the filename is ever surfaced in a UI or header.
    const sanitizedFilename = (file.filename ?? 'unnamed')
      .replace(/[^a-zA-Z0-9._\- ]/g, '_')
      .slice(0, 255) || 'unnamed';

    // Insert record into the database
    const [doc] = await this.db
      .insert(disputeDocuments)
      .values({
        disputeId,
        filename: sanitizedFilename,
        storagePath: s3Key,
        mimeType: file.contentType,
        sizeBytes: byteCount,
        uploadedBy: userId,
      })
      .returning();

    if (!doc) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to save document record');
    }

    const url = await this.getPresignedUrl(s3Key);

    return {
      id: doc.id,
      disputeId: doc.disputeId,
      filename: doc.filename,
      contentType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      uploadedById: doc.uploadedBy,
      createdAt:
        doc.uploadedAt instanceof Date ? doc.uploadedAt.toISOString() : String(doc.uploadedAt),
      url,
    };
  }

  async list(userId: string, role: Role, disputeId: string): Promise<DocumentListResponse> {
    // Verify access
    const [dispute] = await this.db
      .select({ id: disputes.id, userId: disputes.userId })
      .from(disputes)
      .where(eq(disputes.id, disputeId))
      .limit(1);

    if (!dispute) {
      throw new AppError(404, 'DISPUTE_NOT_FOUND', 'Dispute not found');
    }

    if (role === 'CUSTOMER' && dispute.userId !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this dispute');
    }

    const docs = await this.db
      .select()
      .from(disputeDocuments)
      .where(eq(disputeDocuments.disputeId, disputeId));

    const data = await Promise.all(
      docs.map(async (doc) => ({
        id: doc.id,
        disputeId: doc.disputeId,
        filename: doc.filename,
        contentType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        uploadedById: doc.uploadedBy,
        createdAt:
          doc.uploadedAt instanceof Date
            ? doc.uploadedAt.toISOString()
            : String(doc.uploadedAt),
        url: await this.getPresignedUrl(doc.storagePath),
      })),
    );

    return { data };
  }

  async delete(userId: string, disputeId: string, documentId: string): Promise<void> {
    // Find the document (access check: ADMIN only, enforced at route level)
    const [doc] = await this.db
      .select()
      .from(disputeDocuments)
      .where(
        and(eq(disputeDocuments.id, documentId), eq(disputeDocuments.disputeId, disputeId)),
      )
      .limit(1);

    if (!doc) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    }

    // Delete from S3
    await this.s3.send(
      new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: doc.storagePath }),
    );

    // Delete from DB
    await this.db
      .delete(disputeDocuments)
      .where(eq(disputeDocuments.id, documentId));
  }
}
