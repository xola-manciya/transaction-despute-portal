import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';

const correlationIdPlugin: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });
};

export default fp(correlationIdPlugin, { name: 'correlation-id' });
