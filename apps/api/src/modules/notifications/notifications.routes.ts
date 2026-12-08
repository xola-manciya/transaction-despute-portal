import { z } from 'zod';
import crypto from 'node:crypto';
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { NotificationsService } from './notifications.service.js';
import { NotificationListResponseSchema } from './notifications.schema.js';
import { authenticate } from '../../shared/guards.js';

export const routes: FastifyPluginAsyncZod = async (fastify) => {
  const notificationsService = new NotificationsService(fastify.db, fastify.redis);

  // ── POST /api/notifications/ticket ────────────────────────────────────────
  // Issues a 30-second one-time ticket the client exchanges for an SSE stream.
  // Putting the JWT in an SSE URL would expose it in logs and browser history.
  fastify.post(
    '/ticket',
    {
      preHandler: [authenticate],
      schema: {
        body: z.object({}),
        response: { 200: z.object({ ticket: z.string() }) },
        tags: ['Notifications'],
        summary: 'Issue a short-lived SSE ticket (30s, one-time use)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const ticket = crypto.randomBytes(32).toString('hex');
      await fastify.redis.set(`sse:ticket:${ticket}`, request.user.id, 'EX', 30);
      return { ticket };
    },
  );

  // ── GET /api/notifications/stream ──────────────────────────────────────────
  // SSE endpoint: authenticated via one-time ticket (not Bearer header —
  // EventSource cannot set custom headers).
  fastify.get(
    '/stream',
    {
      schema: {
        querystring: z.object({ ticket: z.string() }),
      },
      // No Zod response schema — we manage the response directly via reply.raw
    },
    async (request, reply) => {
      const { ticket } = request.query as { ticket: string };
      const userId = await fastify.redis.get(`sse:ticket:${ticket}`);

      if (!userId) {
        return reply.code(401).send({ error: 'Invalid or expired SSE ticket' });
      }

      // One-time use — delete immediately after validation
      await fastify.redis.del(`sse:ticket:${ticket}`);

      // Take full control of the response lifecycle
      reply.hijack();

      const res = reply.raw;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no', // disable nginx buffering
      });
      const unreadCount = await notificationsService.getUnreadCount(userId);

      res.write(`data: ${JSON.stringify({ type: 'connected', unreadCount })}\n\n`);

      // H-07: Dedicated Redis subscriber per SSE connection. Register cleanup
      // BEFORE the first await that could fail so the connection is always freed.
      const subscriber = fastify.redis.duplicate();

      // Keepalive ping every 30 seconds to prevent proxy timeouts
      const pingInterval = setInterval(() => {
        try {
          res.write('data: {"type":"ping"}\n\n');
        } catch {
          clearInterval(pingInterval);
        }
      }, 30_000);

      // Register cleanup immediately after subscriber creation — before any await
      res.on('close', async () => {
        clearInterval(pingInterval);
        try {
          await subscriber.unsubscribe();
          await subscriber.quit();
        } catch {
          // ignore errors during cleanup
        }
      });

      await subscriber.subscribe(`notifications:${userId}`);

      subscriber.on('message', (_channel: string, message: string) => {
        try {
          res.write(`data: ${message}\n\n`);
        } catch {
          // Client already disconnected; cleanup handled by 'close' above
        }
      });
    },
  );

  // ── GET /api/notifications ─────────────────────────────────────────────────
  fastify.get(
    '/',
    {
      preHandler: [authenticate],
      schema: {
        response: { 200: NotificationListResponseSchema },
        tags: ['Notifications'],
        summary: 'List all notifications for the authenticated user',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      return notificationsService.list(request.user.id);
    },
  );

  // ── PATCH /api/notifications/:id/read ─────────────────────────────────────
  fastify.patch(
    '/:id/read',
    {
      preHandler: [authenticate],
      schema: {
        params: z.object({ id: z.string().uuid() }),
        tags: ['Notifications'],
        summary: 'Mark a single notification as read',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      await notificationsService.markRead(request.user.id, request.params.id);
      return reply.status(204).send();
    },
  );

  // ── PATCH /api/notifications/read-all ────────────────────────────────────
  fastify.patch(
    '/read-all',
    {
      preHandler: [authenticate],
      schema: {
        tags: ['Notifications'],
        summary: 'Mark all notifications as read',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      await notificationsService.markAllRead(request.user.id);
      return reply.status(204).send();
    },
  );
};
