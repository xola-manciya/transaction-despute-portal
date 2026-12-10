import { eq, and, sql } from 'drizzle-orm';
import { Transform } from 'node:stream';
import type { Readable } from 'node:stream';
import { PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { S3Client } from '@aws-sdk/client-s3';
import { disputes, disputeDocuments, disputeHistory } from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import { AppError } from '../../shared/errors.js';
import { config } from '../../shared/config.js';
import type { DocumentResponse, DocumentListResponse } from './documents.schema.js';
import type { Role } from '../../shared/types.js';

const ALLOWED_CONTENT_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const PRESIGNED_URL_EXPIRY = 3600; // 1 hour in seconds
// M-06: Maximum documents per dispute (per product spec)
const MAX_DOCS_PER_DISPUTE = 3;

// M-05: Validate magic bytes against the declared content-type to prevent a
// client from disguising one file format as another.
function checkMagicBytes(contentType: string, buf: Buffer): boolean {
  if (contentType === 'image/jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (contentType === 'image/png') {
    return buf.length >= 8 &&
      buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
  }
  if (contentType === 'application/pdf') {
    return buf.length >= 4 && buf.toString('ascii', 0, 4) === '%PDF';
  }
  return false;
}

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

    // N-05: Allowlist — only AGENT/ADMIN bypass the customer ownership check
    if (role !== 'AGENT' && role !== 'ADMIN' && dispute.userId !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this dispute');
    }

    // VF-003: Agents may only upload to disputes assigned to them
    if (role === 'AGENT' && dispute.assignedTo !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'You are not assigned to this dispute');
    }

    // H-05: Customers may only upload when the dispute is awaiting more information
    if (role === 'CUSTOMER' && dispute.status !== 'MORE_INFO_REQUESTED') {
      throw new AppError(
        422,
        'INVALID_DISPUTE_STATE',
        'Documents can only be uploaded when more information has been requested',
      );
    }

    // VF-004: Agents and admins may not upload to closed disputes
    if ((role === 'AGENT' || role === 'ADMIN') &&
        (dispute.status === 'RESOLVED' || dispute.status === 'REJECTED')) {
      throw new AppError(422, 'INVALID_DISPUTE_STATE', 'Documents cannot be uploaded to a closed dispute');
    }

    // L-03: Do not echo the user-supplied content-type back in the error message.
    if (!ALLOWED_CONTENT_TYPES.includes(file.contentType as (typeof ALLOWED_CONTENT_TYPES)[number])) {
      throw new AppError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        `Accepted content types: ${ALLOWED_CONTENT_TYPES.join(', ')}`,
      );
    }

    // M-05: Peek at the first chunk to validate magic bytes before uploading.
    // The stream is in paused mode; adding a listener switches it to flowing
    // mode and we immediately pause it again after receiving the first chunk.
    const firstChunk = await new Promise<Buffer>((resolve, reject) => {
      file.body.once('data', (chunk: Buffer | string) => {
        file.body.pause();
        resolve(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
      });
      file.body.once('error', reject);
      file.body.once('end', () => resolve(Buffer.alloc(0)));
    });

    if (!checkMagicBytes(file.contentType, firstChunk)) {
      file.body.resume(); // drain to prevent multipart hanging
      throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'File content does not match the declared content type');
    }

    // M-06: Enforce the per-dispute document cap before uploading anything.
    const [countResult] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(disputeDocuments)
      .where(eq(disputeDocuments.disputeId, disputeId))
      .limit(1);
    if ((countResult?.count ?? 0) >= MAX_DOCS_PER_DISPUTE) {
      file.body.resume();
      throw new AppError(
        422,
        'DOCUMENT_LIMIT_REACHED',
        `A dispute may have at most ${MAX_DOCS_PER_DISPUTE} documents`,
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

    // M-05: Stream through a Transform that counts bytes and aborts the upload
    // mid-stream if the size limit is exceeded — no S3 bandwidth wasted on
    // files that will be rejected.
    const abortController = new AbortController();
    let byteCount = 0;
    let sizeError: AppError | null = null;

    const bodyTransform = new Transform({
      transform(chunk: unknown, _enc: BufferEncoding, cb: (err?: Error | null) => void) {
        byteCount += (chunk as Buffer).length;
        if (byteCount > MAX_FILE_SIZE) {
          sizeError ??= new AppError(413, 'FILE_TOO_LARGE', 'File exceeds the maximum size of 10 MB');
          abortController.abort(sizeError);
          cb(sizeError);
          return;
        }
        this.push(chunk);
        cb();
      },
    });

    // Write the peeked first chunk then pipe the rest of the body stream.
    // bodyTransform buffers the pushed data until the S3 SDK reads it.
    if (firstChunk.length > 0) bodyTransform.write(firstChunk);
    file.body.pipe(bodyTransform); // also resumes file.body

    try {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: config.S3_BUCKET,
          Key: s3Key,
          Body: bodyTransform,
          ContentType: file.contentType,
        }),
        { abortSignal: abortController.signal },
      );
    } catch (err) {
      if (sizeError) {
        await this.s3
          .send(new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: s3Key }))
          .catch(() => {});
        throw sizeError;
      }
      throw err;
    }

    // L-07: Strip characters that have special meaning in paths or could
    // cause rendering issues if the filename is ever surfaced in a UI or header.
    const sanitizedFilename = (file.filename ?? 'unnamed')
      .replace(/[^a-zA-Z0-9._\- ]/g, '_')
      .slice(0, 255) || 'unnamed';

    // Insert DB record inside a transaction that re-checks the document cap atomically,
    // preventing a TOCTOU race where two concurrent uploads both pass the pre-upload check.
    // On any DB failure, clean up the already-uploaded S3 object.
    let doc: typeof disputeDocuments.$inferSelect;
    try {
      doc = await this.db.transaction(async (tx) => {
        const [recount] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(disputeDocuments)
          .where(eq(disputeDocuments.disputeId, disputeId))
          .for('update');

        if ((recount?.count ?? 0) >= MAX_DOCS_PER_DISPUTE) {
          throw new AppError(422, 'DOCUMENT_LIMIT_REACHED', `A dispute may have at most ${MAX_DOCS_PER_DISPUTE} documents`);
        }

        const [inserted] = await tx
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

        if (!inserted) {
          throw new AppError(500, 'INTERNAL_ERROR', 'Failed to save document record');
        }

        // H-05: Trigger uploadDocuments transition inside the same transaction so the
        // history entry and status change are atomic. The WHERE clause on current status
        // acts as a guard equivalent to assertValidTransition().
        const newCount = (recount?.count ?? 0) + 1;
        if (role === 'CUSTOMER' && dispute.status === 'MORE_INFO_REQUESTED' && newCount >= MAX_DOCS_PER_DISPUTE) {
          await tx
            .update(disputes)
            .set({ status: 'UNDER_REVIEW', updatedAt: new Date() })
            .where(and(eq(disputes.id, disputeId), eq(disputes.status, 'MORE_INFO_REQUESTED')));
          await tx.insert(disputeHistory).values({
            disputeId,
            actorId: userId,
            fromStatus: 'MORE_INFO_REQUESTED',
            toStatus: 'UNDER_REVIEW',
            note: 'All requested documents uploaded — dispute returned to review',
          });
        }

        return inserted;
      });
    } catch (err) {
      // Clean up the S3 object so it does not become orphaned
      await this.s3
        .send(new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: s3Key }))
        .catch(() => {});
      throw err;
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
      .select({ id: disputes.id, userId: disputes.userId, assignedTo: disputes.assignedTo })
      .from(disputes)
      .where(eq(disputes.id, disputeId))
      .limit(1);

    if (!dispute) {
      throw new AppError(404, 'DISPUTE_NOT_FOUND', 'Dispute not found');
    }

    // N-05: Same allowlist pattern as upload
    if (role !== 'AGENT' && role !== 'ADMIN' && dispute.userId !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this dispute');
    }

    // VF-003: Agents may only list documents for disputes assigned to them
    if (role === 'AGENT' && dispute.assignedTo !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'You are not assigned to this dispute');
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

    // Delete the DB record first so the document cannot be fetched after S3 is gone.
    // The S3 delete is best-effort — an orphaned object is a storage cost, not a data leak.
    await this.db
      .delete(disputeDocuments)
      .where(eq(disputeDocuments.id, documentId));

    await this.s3
      .send(new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: doc.storagePath }))
      .catch(() => {});
  }
}
