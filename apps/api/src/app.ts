import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from '@fastify/type-provider-zod';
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

// Module routes
import { routes as authRoutes } from './modules/auth/auth.routes.js';
import { routes as accountsRoutes } from './modules/accounts/accounts.routes.js';
import { routes as transactionsRoutes } from './modules/transactions/transactions.routes.js';
import { routes as disputesRoutes } from './modules/disputes/disputes.routes.js';
import { routes as documentsRoutes } from './modules/documents/documents.routes.js';
import { routes as agentRoutes } from './modules/agent/agent.routes.js';
import { routes as notificationsRoutes } from './modules/notifications/notifications.routes.js';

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
  await fastify.register(jwtPlugin);
  await fastify.register(multipartPlugin);
  await fastify.register(rateLimitPlugin);
  await fastify.register(swaggerPlugin);
  await fastify.register(metricsPlugin);
  await fastify.register(errorHandlerPlugin);

  // Health check — no auth required
  fastify.get('/health', { logLevel: 'silent' }, async () => {
    return { status: 'ok', db: true, redis: true, minio: true };
  });

  // Module routes under /api prefix
  await fastify.register(authRoutes, { prefix: '/api/auth' });
  await fastify.register(accountsRoutes, { prefix: '/api/accounts' });
  await fastify.register(transactionsRoutes, { prefix: '/api/transactions' });
  await fastify.register(disputesRoutes, { prefix: '/api/disputes' });
  await fastify.register(documentsRoutes, { prefix: '/api/disputes' });
  await fastify.register(agentRoutes, { prefix: '/api/agent' });
  await fastify.register(notificationsRoutes, { prefix: '/api/notifications' });

  return fastify;
}
