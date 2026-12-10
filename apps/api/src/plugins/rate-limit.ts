import fp from 'fastify-plugin';
import fastifyRateLimit from '@fastify/rate-limit';
import type { FastifyPluginAsync } from 'fastify';

const rateLimitPlugin: FastifyPluginAsync = async (fastify) => {
  await fastify.register(fastifyRateLimit, {
    max: 100,
    timeWindow: '1 minute',
    redis: fastify.redis,
    // Allow requests through when Redis is unavailable rather than
    // incorrectly blocking all traffic during a Redis outage.
    skipOnError: true,
  });
};

export default fp(rateLimitPlugin, { name: 'rate-limit', dependencies: ['redis'] });
