import { z } from 'zod';
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { DisputesService } from './disputes.service.js';
import {
  CreateDisputeSchema,
  DisputeResponseSchema,
  DisputeListQuerySchema,
  DisputeListResponseSchema,
  DisputeDetailResponseSchema,
  UpdateDisputeStatusSchema,
  RequestMoreInfoSchema,
} from './disputes.schema.js';
import { authenticate, requireRole } from '../../shared/guards.js';
import { checkIdempotency, storeIdempotency } from '../../shared/idempotency.js';

export const routes: FastifyPluginAsyncZod = async (fastify) => {
  const disputesService = new DisputesService(fastify.db, fastify.redis);

  // ── POST /api/disputes ─────────────────────────────────────────────────────
  fastify.post(
    '/',
    {
      preHandler: [authenticate, requireRole('CUSTOMER')],
      schema: {
        body: CreateDisputeSchema,
        response: { 201: DisputeResponseSchema },
        tags: ['Disputes'],
        summary: 'Raise a new dispute',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const idempotencyKey = request.headers['x-idempotency-key'] as string | undefined;
      if (idempotencyKey) {
        // H-02: scope by userId so keys cannot collide across customers
        const cached = await checkIdempotency<z.infer<typeof DisputeResponseSchema>>(fastify.redis, request.user.id, idempotencyKey);
        if (cached.cached) return reply.status(201).send(cached.data);
      }
      const dispute = await disputesService.create(request.user.id, request.body);
      if (idempotencyKey) {
        await storeIdempotency(fastify.redis, request.user.id, idempotencyKey, dispute);
      }
      return reply.status(201).send(dispute);
    },
  );

  // ── GET /api/disputes ──────────────────────────────────────────────────────
  fastify.get(
    '/',
    {
      preHandler: [authenticate],
      schema: {
        querystring: DisputeListQuerySchema,
        response: { 200: DisputeListResponseSchema },
        tags: ['Disputes'],
        summary: 'List disputes (CUSTOMER: own only; AGENT/ADMIN: all)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return disputesService.list(request.user.id, request.user.role, request.query);
    },
  );

  // ── GET /api/disputes/:id ──────────────────────────────────────────────────
  fastify.get(
    '/:id',
    {
      preHandler: [authenticate],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        response: { 200: DisputeDetailResponseSchema },
        tags: ['Disputes'],
        summary: 'Get dispute detail + history (CUSTOMER: own only)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return disputesService.getById(request.user.id, request.user.role, request.params.id);
    },
  );

  // ── PATCH /api/disputes/:id/status ────────────────────────────────────────
  fastify.patch(
    '/:id/status',
    {
      preHandler: [authenticate, requireRole('AGENT', 'ADMIN')],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: UpdateDisputeStatusSchema,
        response: { 200: DisputeResponseSchema },
        tags: ['Disputes'],
        summary: 'Update dispute status (AGENT/ADMIN)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return disputesService.updateStatus(
        request.user.id,
        request.user.role,
        request.params.id,
        request.body,
      );
    },
  );

  // ── POST /api/disputes/:id/request-info ───────────────────────────────────
  fastify.post(
    '/:id/request-info',
    {
      preHandler: [authenticate, requireRole('AGENT', 'ADMIN')],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: RequestMoreInfoSchema,
        response: { 200: DisputeResponseSchema },
        tags: ['Disputes'],
        summary: 'Request more information from the customer',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return disputesService.requestMoreInfo(
        request.user.id,
        request.user.role,
        request.params.id,
        request.body,
      );
    },
  );

  // ── POST /api/disputes/:id/assign ─────────────────────────────────────────
  fastify.post(
    '/:id/assign',
    {
      preHandler: [authenticate, requireRole('AGENT', 'ADMIN')],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        response: { 200: DisputeResponseSchema },
        tags: ['Disputes'],
        summary: 'Assign a dispute to the calling agent (PENDING → UNDER_REVIEW)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return disputesService.assignToAgent(
        request.user.id,
        request.user.role,
        request.params.id,
      );
    },
  );

  // ── DELETE /api/disputes/:id — customer cancel ─────────────────────────────
  // H-05: Provide an explicit cancel endpoint so customers can withdraw a
  // PENDING or MORE_INFO_REQUESTED dispute without it stalling the queue.
  fastify.delete(
    '/:id',
    {
      preHandler: [authenticate, requireRole('CUSTOMER')],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        response: { 200: DisputeResponseSchema },
        tags: ['Disputes'],
        summary: 'Cancel a dispute (CUSTOMER — PENDING or MORE_INFO_REQUESTED only)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return disputesService.cancel(request.user.id, request.params.id);
    },
  );
};
