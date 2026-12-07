import { z } from 'zod';
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { DocumentsService } from './documents.service.js';
import { DocumentListResponseSchema, DocumentResponseSchema } from './documents.schema.js';
import { authenticate, requireRole } from '../../shared/guards.js';
import { AppError } from '../../shared/errors.js';

export const routes: FastifyPluginAsyncZod = async (fastify) => {
  const documentsService = new DocumentsService(fastify.db, fastify.s3);

  // ── POST /api/disputes/:id/documents ──────────────────────────────────────
  // Accepts multipart/form-data with a single `file` field.
  // Streams the upload directly to S3 — never buffers in memory.
  fastify.post(
    '/:id/documents',
    {
      preHandler: [authenticate],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        response: { 201: DocumentResponseSchema },
        tags: ['Documents'],
        summary: 'Upload a supporting document for a dispute',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const data = await request.file();

      if (!data) {
        throw new AppError(400, 'NO_FILE', 'No file uploaded. Send a multipart/form-data request with a file field.');
      }

      const doc = await documentsService.upload(
        request.user.id,
        request.params.id,
        {
          filename: data.filename,
          contentType: data.mimetype,
          body: data.file, // Readable stream — streamed directly to S3
        },
        request.user.role,
      );

      return reply.status(201).send(doc);
    },
  );

  // ── GET /api/disputes/:id/documents ───────────────────────────────────────
  fastify.get(
    '/:id/documents',
    {
      preHandler: [authenticate],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        response: { 200: DocumentListResponseSchema },
        tags: ['Documents'],
        summary: 'List all documents for a dispute (returns presigned URLs)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return documentsService.list(request.user.id, request.user.role, request.params.id);
    },
  );

  // ── DELETE /api/disputes/:id/documents/:docId ─────────────────────────────
  fastify.delete(
    '/:id/documents/:docId',
    {
      preHandler: [authenticate, requireRole('ADMIN')],
      schema: {
        params: z.object({ id: z.string().uuid(), docId: z.string().uuid() }),
        tags: ['Documents'],
        summary: 'Delete a document (ADMIN only)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      await documentsService.delete(request.user.id, request.params.id, request.params.docId);
      return reply.status(204).send();
    },
  );
};
