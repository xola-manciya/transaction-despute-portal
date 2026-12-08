import fp from 'fastify-plugin';
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';

// L-04: Accept x-request-id only if it matches a safe character set and length.
// Reject arbitrary input so it cannot be echoed back in logs as an injection vector.
const VALID_REQUEST_ID = /^[a-zA-Z0-9\-_]{1,128}$/;

const correlationIdPlugin: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('onRequest', async (request, reply) => {
    const incoming = request.headers['x-request-id'];
    if (typeof incoming === 'string' && VALID_REQUEST_ID.test(incoming)) {
      (request as unknown as { id: string }).id = incoming;
    } else if (incoming !== undefined) {
      (request as unknown as { id: string }).id = randomUUID();
    }
    reply.header('x-request-id', request.id);
  });
};

export default fp(correlationIdPlugin, { name: 'correlation-id' });
