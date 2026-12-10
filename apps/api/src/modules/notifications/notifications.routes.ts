import { z } from 'zod';
import crypto from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { NotificationsService } from './notifications.service.js';
import { NotificationListResponseSchema } from './notifications.schema.js';
import { authenticate } from '../../shared/guards.js';
import { config } from '../../shared/config.js';

// H-07: Maximum concurrent SSE connections per user — prevents connection exhaustion
const MAX_SSE_CONNS_PER_USER = 3;

export const routes: FastifyPluginAsyncZod = async (fastify) => {
  const notificationsService = new NotificationsService(fastify.db, fastify.redis);

  // H-07: One shared Redis subscriber fans messages out to all active SSE connections
  // instead of creating a new Redis connection per client.
  const sseFanout = new Map<string, Set<ServerResponse>>();
  let sharedSub: ReturnType<typeof fastify.redis.duplicate> | null = null;

  async function ensureSharedSub(): Promise<void> {
    if (sharedSub) return;
    sharedSub = fastify.redis.duplicate();
    sharedSub.on('pmessage', (_pat: string, channel: string, message: string) => {
      const userId = channel.slice('notifications:'.length);
      for (const res of sseFanout.get(userId) ?? []) {
        try { res.write(`data: ${message}\n\n`); } catch { /* client already disconnected */ }
      }
    });
    // V-026: Reconnect the subscriber if it drops — prevents silent message loss.
    // Quit the dead connection before nulling it so the abandoned ioredis instance
    // does not auto-reconnect with its pmessage listener still attached, which
    // would cause duplicate message delivery after each flap.
    sharedSub.on('error', (err) => {
      fastify.log.error({ err }, 'SSE shared subscriber error — reconnecting');
      const dead = sharedSub;
      sharedSub = null;
      dead?.quit().catch(() => {});
      // VF-007: Reconnect immediately if there are active SSE connections so
      // in-flight clients don't silently lose messages after a Redis blip.
      if (sseFanout.size > 0) {
        setTimeout(() => void ensureSharedSub().catch((e) => {
          fastify.log.error({ err: e }, 'SSE shared subscriber reconnect failed');
        }), 1000);
      }
    });
    await sharedSub.psubscribe('notifications:*');
  }

  fastify.addHook('onClose', async () => {
    // V-027: Drain all active SSE connections so clients get a clean close
    for (const conns of sseFanout.values()) {
      for (const res of conns) {
        try { res.end(); } catch { /* already closed */ }
      }
    }
    sseFanout.clear();

    if (sharedSub) {
      try { await sharedSub.punsubscribe(); await sharedSub.quit(); } catch { /* ignore */ }
      sharedSub = null;
    }
  });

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

      // H-07: Cap connections per user. Check and register into the fanout map
      // atomically (before any await) to prevent concurrent requests from both
      // passing the size check and exceeding MAX_SSE_CONNS_PER_USER.
      const existingConns = sseFanout.get(userId) ?? new Set<ServerResponse>();
      if (existingConns.size >= MAX_SSE_CONNS_PER_USER) {
        return reply.code(429).send({ error: 'Too many concurrent SSE connections for this user' });
      }
      sseFanout.set(userId, existingConns);

      // Take full control of the response lifecycle
      reply.hijack();

      const res = reply.raw;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no', // disable nginx buffering
        // V-006: CORS for SSE — EventSource follows redirects without CORS headers
        'Access-Control-Allow-Origin': config.CORS_ORIGIN,
        'Access-Control-Allow-Credentials': 'true',
      });

      // Register before the first await so no other concurrent request can slip in
      existingConns.add(res);

      const unreadCount = await notificationsService.getUnreadCount(userId);
      res.write(`data: ${JSON.stringify({ type: 'connected', unreadCount })}\n\n`);

      // Start the shared subscriber lazily (only once across all connections)
      await ensureSharedSub();

      // Keepalive ping every 30 seconds to prevent proxy timeouts
      const pingInterval = setInterval(() => {
        try {
          res.write('data: {"type":"ping"}\n\n');
        } catch {
          clearInterval(pingInterval);
        }
      }, 30_000);

      res.on('close', () => {
        clearInterval(pingInterval);
        const conns = sseFanout.get(userId);
        if (conns) {
          conns.delete(res);
          if (conns.size === 0) sseFanout.delete(userId);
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
