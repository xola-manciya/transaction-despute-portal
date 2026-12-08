import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from '@fastify/type-provider-zod';
import { sql } from 'drizzle-orm';
import helmet from '@fastify/helmet';
import { randomUUID } from 'node:crypto';
import { config } from './shared/config.js';

// Plugins
import drizzlePlugin from './plugins/drizzle.js';
import redisPlugin from './plugins/redis.js';
import jwtPlugin from './plugins/jwt.js';
import corsPlugin from './plugins/cors.js';
import multipartPlugin from './plugins/multipart.js';
import rateLimitPlugin from './plugins/rate-limit.js';
import swaggerPlugin from './plugins/swagger.js';
import metricsPlugin from './plugins/metrics.js';
import errorHandlerPlugin from './plugins/error-handler.js';
import cookiePlugin from './plugins/cookie.js';
import minioPlugin from './plugins/minio.js';
import correlationIdPlugin from './plugins/correlation-id.js';

// Module routes
import { routes as authRoutes } from './modules/auth/auth.routes.js';
import { routes as accountsRoutes } from './modules/accounts/accounts.routes.js';
import { routes as transactionsRoutes } from './modules/transactions/transactions.routes.js';
import { routes as disputesRoutes } from './modules/disputes/disputes.routes.js';
import { routes as documentsRoutes } from './modules/documents/documents.routes.js';
import { routes as agentRoutes } from './modules/agent/agent.routes.js';
import { routes as notificationsRoutes } from './modules/notifications/notifications.routes.js';
import { OutboxRelay } from './workers/outbox-relay.js';

export async function buildApp() {
  // N-04: Exit on unhandled rejection so the process restarter (ECS, PM2, Docker)
  // can spin up a clean replica rather than leaving a corrupted-state process alive.
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection — exiting:', reason);
    process.exit(1);
  });

  const fastify = Fastify({
    logger: {
      level: config.LOG_LEVEL,
    },
    // H-06: Trust exactly one proxy hop (the ALB/nginx) so rate-limit and
    // X-Forwarded-For use the real client IP rather than the proxy's address.
    // The function form (not `true`) prevents spoofing beyond the first hop.
    trustProxy: (_addr: string, hop: number) => hop === 0,
    requestIdHeader: 'x-request-id',
    genReqId: (req) => {
      const h = req.headers['x-request-id'];
      return (Array.isArray(h) ? h[0] : h) ?? randomUUID();
    },
    requestIdLogLabel: 'correlationId',
  });

  // Wire Zod as the native type provider
  fastify.setValidatorCompiler(validatorCompiler);
  fastify.setSerializerCompiler(serializerCompiler);

  // Infrastructure plugins (order matters — deps must register before consumers)
  await fastify.register(drizzlePlugin);
  await fastify.register(redisPlugin);
  await fastify.register(corsPlugin);
  await fastify.register(helmet, { contentSecurityPolicy: false }); // API — no HTML served
  await fastify.register(cookiePlugin);
  await fastify.register(jwtPlugin);
  await fastify.register(multipartPlugin);
  await fastify.register(rateLimitPlugin);
  await fastify.register(swaggerPlugin);
  await fastify.register(metricsPlugin);
  await fastify.register(minioPlugin);
  await fastify.register(errorHandlerPlugin);
  await fastify.register(correlationIdPlugin);

  // V-031: /livez — always 200 while the process is running (used by container restart policy)
  fastify.get('/livez', { logLevel: 'silent' }, async (_, reply) => {
    return reply.status(200).send({ status: 'ok' });
  });

  // V-031: /readyz — checks deps; used by load balancer to gate traffic
  fastify.get('/readyz', { logLevel: 'silent' }, async (_, reply) => {
    const checks = { db: false, redis: false, minio: false };

    // PostgreSQL
    try {
      await fastify.db.execute(sql`SELECT 1`);
      checks.db = true;
    } catch {
      // db stays false
    }

    // Redis
    try {
      const pong = await fastify.redis.ping();
      checks.redis = pong === 'PONG';
    } catch {
      // redis stays false
    }

    // MinIO — HeadBucket on the dispute-documents bucket
    try {
      const { HeadBucketCommand } = await import('@aws-sdk/client-s3');
      await fastify.s3.send(new HeadBucketCommand({ Bucket: config.S3_BUCKET }));
      checks.minio = true;
    } catch {
      // minio stays false
    }

    const allHealthy = checks.db && checks.redis && checks.minio;
    return reply
      .status(allHealthy ? 200 : 503)
      .send({ status: allHealthy ? 'ok' : 'degraded', ...checks });
  });

  // Keep /health as a redirect alias for backwards compatibility
  fastify.get('/health', { logLevel: 'silent' }, async (_, reply) => {
    return reply.redirect('/readyz');
  });

  // Module routes under /api prefix
  await fastify.register(authRoutes, { prefix: '/api/v1/auth' });
  await fastify.register(accountsRoutes, { prefix: '/api/v1/accounts' });
  await fastify.register(transactionsRoutes, { prefix: '/api/v1/transactions' });
  await fastify.register(disputesRoutes, { prefix: '/api/v1/disputes' });
  await fastify.register(documentsRoutes, { prefix: '/api/v1/disputes' });
  await fastify.register(agentRoutes, { prefix: '/api/v1/agent' });
  await fastify.register(notificationsRoutes, { prefix: '/api/v1/notifications' });

  // M-08: Only start the relay when OUTBOX_RELAY_ENABLED=true so it runs in
  // exactly one dedicated process instead of every API replica.
  if (config.OUTBOX_RELAY_ENABLED) {
    const relay = new OutboxRelay(fastify.db, fastify.redis, fastify.log);
    fastify.addHook('onReady', async () => { relay.start(); });
    fastify.addHook('onClose', async () => { relay.stop(); });
  };

  return fastify;
}
