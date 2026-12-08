import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from '@fastify/type-provider-zod';
import { sql } from 'drizzle-orm';
import helmet from '@fastify/helmet';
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
  const fastify = Fastify({
    logger: {
      level: config.LOG_LEVEL,
    },
    requestIdLogLabel: 'requestId',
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

  // Health check — no auth required
  fastify.get('/health', { logLevel: 'silent' }, async (_, reply) => {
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

  // Module routes under /api prefix
  await fastify.register(authRoutes, { prefix: '/api/auth' });
  await fastify.register(accountsRoutes, { prefix: '/api/accounts' });
  await fastify.register(transactionsRoutes, { prefix: '/api/transactions' });
  await fastify.register(disputesRoutes, { prefix: '/api/disputes' });
  await fastify.register(documentsRoutes, { prefix: '/api/disputes' });
  await fastify.register(agentRoutes, { prefix: '/api/agent' });
  await fastify.register(notificationsRoutes, { prefix: '/api/notifications' });

  const relay = new OutboxRelay(fastify.db, fastify.redis, fastify.log);
  fastify.addHook('onReady', async () => { relay.start(); });
  fastify.addHook('onClose', async () => { relay.stop(); });

  return fastify;
}
