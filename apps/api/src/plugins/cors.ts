import fp from 'fastify-plugin';
import fastifyCors from '@fastify/cors';
import type { FastifyPluginAsync } from 'fastify';
import { config } from '../shared/config.js';

const corsPlugin: FastifyPluginAsync = async (fastify) => {
  await fastify.register(fastifyCors, {
    origin: config.CORS_ORIGIN,
    credentials: true,
  });
};

export default fp(corsPlugin, { name: 'cors' });
