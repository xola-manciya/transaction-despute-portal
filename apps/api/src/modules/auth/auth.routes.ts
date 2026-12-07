import type { FastifyPluginAsync } from 'fastify';

export const routes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/register', async (_req, reply) => {
    return reply.status(501).send({ message: 'Not implemented — Phase 2' });
  });

  fastify.post('/login', async (_req, reply) => {
    return reply.status(501).send({ message: 'Not implemented — Phase 2' });
  });

  fastify.post('/refresh', async (_req, reply) => {
    return reply.status(501).send({ message: 'Not implemented — Phase 2' });
  });

  fastify.post('/logout', async (_req, reply) => {
    return reply.status(501).send({ message: 'Not implemented — Phase 2' });
  });
};
