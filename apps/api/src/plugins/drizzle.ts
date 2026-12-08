import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../db/schema.js';
import { config } from '../shared/config.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: ReturnType<typeof drizzle<typeof schema>>;
  }
}

const drizzlePlugin: FastifyPluginAsync = async (fastify) => {
  // H-10: PgBouncer runs in transaction pool mode, which does not support
  // named prepared statements. Disabling them here prevents intermittent
  // "prepared statement does not exist" errors under concurrency.
  const queryClient = postgres(config.DATABASE_URL, { prepare: false });
  const db = drizzle(queryClient, { schema });
  fastify.decorate('db', db);

  fastify.addHook('onClose', async () => {
    await queryClient.end();
  });
};

export default fp(drizzlePlugin, { name: 'drizzle' });
