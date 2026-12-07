import { z } from 'zod';
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { AgentService } from './agent.service.js';
import {
  AgentQueueQuerySchema,
  AgentQueueResponseSchema,
  AgentDisputeDetailSchema,
} from './agent.schema.js';
import { authenticate, requireRole } from '../../shared/guards.js';

export const routes: FastifyPluginAsyncZod = async (fastify) => {
  const agentService = new AgentService(fastify.db, fastify.s3);

  // ── GET /api/agent/queue ───────────────────────────────────────────────────
  fastify.get(
    '/queue',
    {
      preHandler: [authenticate, requireRole('AGENT', 'ADMIN')],
      schema: {
        querystring: AgentQueueQuerySchema,
        response: { 200: AgentQueueResponseSchema },
        tags: ['Agent'],
        summary: 'Get the dispute work queue (open disputes, oldest first)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return agentService.getQueue(request.user.id, request.user.role, request.query);
    },
  );

  // ── GET /api/agent/disputes/:id ────────────────────────────────────────────
  fastify.get(
    '/disputes/:id',
    {
      preHandler: [authenticate, requireRole('AGENT', 'ADMIN')],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        response: { 200: AgentDisputeDetailSchema },
        tags: ['Agent'],
        summary: 'Get full dispute detail including history, documents, transaction and customer',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return agentService.getDisputeDetail(
        request.user.id,
        request.user.role,
        request.params.id,
      );
    },
  );
};
