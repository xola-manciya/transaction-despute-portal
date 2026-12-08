import fp from 'fastify-plugin';
import type { FastifyPluginAsync, FastifyError } from 'fastify';
import { AppError } from '../shared/errors.js';

function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

function isFastifyError(err: unknown): err is FastifyError {
  return (
    err !== null &&
    typeof err === 'object' &&
    'statusCode' in err &&
    typeof (err as { statusCode: unknown }).statusCode === 'number'
  );
}

const errorHandlerPlugin: FastifyPluginAsync = async (fastify) => {
  fastify.setErrorHandler((error: unknown, request, reply) => {
    if (isAppError(error)) {
      return reply.status(error.statusCode).send({
        type: `https://portal.internal/errors/${error.code.toLowerCase().replace(/_/g, '-')}`,
        title: error.code
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase()),
        status: error.statusCode,
        detail: error.message,
        instance: request.url,
        requestId: request.id,
      });
    }

    const statusCode = isFastifyError(error) ? error.statusCode : 500;
    const message = error instanceof Error ? error.message : 'An unexpected error occurred.';

    // Validation errors from Zod / Fastify schema
    if (statusCode === 400 || statusCode === 422) {
      return reply.status(422).send({
        type: 'https://portal.internal/errors/validation-error',
        title: 'Validation Error',
        status: 422,
        detail: message,
        instance: request.url,
        requestId: request.id,
      });
    }

    // 413 payload too large (from the streaming size limiter in documents.service)
    if (statusCode === 413) {
      return reply.status(413).send({
        type: 'https://portal.internal/errors/payload-too-large',
        title: 'Payload Too Large',
        status: 413,
        detail: message,
        instance: request.url,
        requestId: request.id,
      });
    }

    // 429 rate limit
    if (statusCode === 429) {
      return reply.status(429).send({
        type: 'https://portal.internal/errors/rate-limit-exceeded',
        title: 'Too Many Requests',
        status: 429,
        detail: message,
        instance: request.url,
        requestId: request.id,
      });
    }

    fastify.log.error({ err: error, requestId: request.id }, 'Unhandled error');

    return reply.status(500).send({
      type: 'https://portal.internal/errors/internal-server-error',
      title: 'Internal Server Error',
      status: 500,
      detail: 'An unexpected error occurred.',
      instance: request.url,
      requestId: request.id,
    });
  });
};

export default fp(errorHandlerPlugin, { name: 'error-handler' });
