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
  const queryClient = postgres(config.DATABASE_URL, {
    prepare: false,
    connect_timeout: 10,     // seconds to wait for a connection
    idle_timeout: 30,        // seconds before closing an idle connection
    max_lifetime: 1800,      // 30-minute max connection lifetime
    connection: {
      statement_timeout: 30000, // 30s max per query; prevents runaway queries blocking the pool
    },
  });
  const db = drizzle(queryClient, { schema });
  fastify.decorate('db', db);

  fastify.addHook('onClose', async () => {
    await queryClient.end();
  });
};

export default fp(drizzlePlugin, { name: 'drizzle' });
