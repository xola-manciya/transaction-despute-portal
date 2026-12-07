import { z } from 'zod';
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { TransactionsService } from './transactions.service.js';
import {
  TransactionListQuerySchema,
  TransactionListResponseSchema,
  TransactionDetailResponseSchema,
} from './transactions.schema.js';
import { authenticate, requireRole } from '../../shared/guards.js';

export const routes: FastifyPluginAsyncZod = async (fastify) => {
  const transactionsService = new TransactionsService(fastify.db);

  // ── GET /api/transactions ──────────────────────────────────────────────────
  fastify.get(
    '/',
    {
      preHandler: [authenticate, requireRole('CUSTOMER', 'AGENT', 'ADMIN')],
      schema: {
        querystring: TransactionListQuerySchema,
        response: { 200: TransactionListResponseSchema },
        tags: ['Transactions'],
        summary: 'List transactions with cursor pagination and filters',
        description:
          'CUSTOMER: scoped to own accounts. AGENT/ADMIN: all transactions across all users.',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      // CUSTOMER is scoped to their own accounts; agents see everything
      const scopeUserId = request.user.role === 'CUSTOMER' ? request.user.id : null;
      return transactionsService.list(scopeUserId, request.query);
    },
  );

  // ── GET /api/transactions/:id ──────────────────────────────────────────────
  fastify.get(
    '/:id',
    {
      preHandler: [authenticate, requireRole('CUSTOMER', 'AGENT', 'ADMIN')],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        response: { 200: TransactionDetailResponseSchema },
        tags: ['Transactions'],
        summary: 'Get a single transaction with dispute summary',
        description:
          'CUSTOMER: 404 if transaction does not belong to their account. AGENT/ADMIN: any transaction.',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const scopeUserId = request.user.role === 'CUSTOMER' ? request.user.id : null;
      return transactionsService.getById(scopeUserId, request.params.id);
    },
  );
};
