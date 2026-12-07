import { z } from 'zod';
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { NotificationsService } from './notifications.service.js';
import { NotificationListResponseSchema } from './notifications.schema.js';
import { authenticate } from '../../shared/guards.js';

export const routes: FastifyPluginAsyncZod = async (fastify) => {
  const notificationsService = new NotificationsService(fastify.db, fastify.redis);

  // ── GET /api/notifications/stream ──────────────────────────────────────────
  // SSE endpoint: hijack the response and stream notifications in real time.
  fastify.get(
    '/stream',
    {
      preHandler: [authenticate],
      // No Zod response schema — we manage the response directly via reply.raw
    },
    async (request, reply) => {
      // Take full control of the response lifecycle
      reply.hijack();

      const res = reply.raw;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no', // disable nginx buffering
      });

      const userId = request.user.id;
      const unreadCount = await notificationsService.getUnreadCount(userId);

      res.write(`data: ${JSON.stringify({ type: 'connected', unreadCount })}\n\n`);

      // Dedicated Redis subscriber (subscribing blocks a connection for pub/sub only)
      const subscriber = fastify.redis.duplicate();
      await subscriber.subscribe(`notifications:${userId}`);

      subscriber.on('message', (_channel: string, message: string) => {
        try {
          res.write(`data: ${message}\n\n`);
        } catch {
          // Client already disconnected; cleanup handled by 'close' below
        }
      });

      // Keepalive ping every 30 seconds to prevent proxy timeouts
      const pingInterval = setInterval(() => {
        try {
          res.write('data: {"type":"ping"}\n\n');
        } catch {
          clearInterval(pingInterval);
        }
      }, 30_000);

      // Cleanup when the client disconnects
      res.on('close', async () => {
        clearInterval(pingInterval);
        try {
          await subscriber.unsubscribe();
          await subscriber.quit();
        } catch {
          // ignore errors during cleanup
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
