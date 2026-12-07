import { z } from 'zod';
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { AccountsService } from './accounts.service.js';
import {
  accountListResponseSchema,
  accountSummaryResponseSchema,
} from './accounts.schema.js';
import { authenticate, requireRole } from '../../shared/guards.js';

export const routes: FastifyPluginAsyncZod = async (fastify) => {
  const accountsService = new AccountsService(fastify.db);

  // ── GET /api/accounts ─────────────────────────────────────────────────────
  fastify.get(
    '/',
    {
      preHandler: [authenticate, requireRole('CUSTOMER', 'ADMIN')],
      schema: {
        response: { 200: accountListResponseSchema },
        tags: ['Accounts'],
        summary: 'List all accounts for the authenticated user',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return accountsService.getAccounts(request.user.id);
    },
  );

  // ── GET /api/accounts/:id ─────────────────────────────────────────────────
  fastify.get(
    '/:id',
    {
      preHandler: [authenticate, requireRole('CUSTOMER', 'ADMIN')],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        response: { 200: accountSummaryResponseSchema },
        tags: ['Accounts'],
        summary: 'Get account detail with recent transaction summary',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return accountsService.getAccountSummary(request.user.id, request.params.id);
    },
  );
};
