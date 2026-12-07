import fp from 'fastify-plugin';
import fastifyMultipart from '@fastify/multipart';
import type { FastifyPluginAsync } from 'fastify';

const multipartPlugin: FastifyPluginAsync = async (fastify) => {
  await fastify.register(fastifyMultipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10 MB
      files: 3,
    },
  });
};

export default fp(multipartPlugin, { name: 'multipart' });
