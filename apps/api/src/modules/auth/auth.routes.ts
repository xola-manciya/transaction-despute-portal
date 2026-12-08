import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { AppError } from '../../shared/errors.js';
import { AuthService } from './auth.service.js';
import {
  registerBodySchema,
  loginBodySchema,
  refreshBodySchema,
  tokenResponseSchema,
} from './auth.schema.js';

/** Cookie settings for the refresh token. */
const REFRESH_COOKIE_NAME = 'refreshToken';
const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'strict' as const,
  path: '/',
  maxAge: 7 * 24 * 60 * 60, // 7 days in seconds
};

export const routes: FastifyPluginAsyncZod = async (fastify) => {
  const authService = new AuthService(
    fastify.db,
    fastify.redis,
    (payload, options) =>
      fastify.jwt.sign(payload as Parameters<typeof fastify.jwt.sign>[0], options ?? {}),
  );

  // ── POST /api/auth/register ───────────────────────────────────────────────
  fastify.post(
    '/register',
    {
      config: {
        rateLimit: { max: 5, timeWindow: '1 minute' },
      },
      schema: {
        body: registerBodySchema,
        response: { 201: tokenResponseSchema },
        tags: ['Auth'],
        summary: 'Register a new customer account',
      },
    },
    async (request, reply) => {
      const result = await authService.register(request.body);
      return reply
        .setCookie(REFRESH_COOKIE_NAME, result.refreshToken, {
          ...COOKIE_OPTIONS,
          secure: process.env['NODE_ENV'] === 'production',
        })
        .status(201)
        .send({ accessToken: result.accessToken, user: result.user });
    },
  );

  // ── POST /api/auth/login ──────────────────────────────────────────────────
  fastify.post(
    '/login',
    {
      config: {
        rateLimit: { max: 5, timeWindow: '1 minute' },
      },
      schema: {
        body: loginBodySchema,
        response: { 200: tokenResponseSchema },
        tags: ['Auth'],
        summary: 'Login with email and password',
      },
    },
    async (request, reply) => {
      const result = await authService.login(request.body);
      return reply
        .setCookie(REFRESH_COOKIE_NAME, result.refreshToken, {
          ...COOKIE_OPTIONS,
          secure: process.env['NODE_ENV'] === 'production',
        })
        .send({ accessToken: result.accessToken, user: result.user });
    },
  );

  // ── POST /api/auth/refresh ────────────────────────────────────────────────
  fastify.post(
    '/refresh',
    {
      schema: {
        body: refreshBodySchema,
        response: {
          200: tokenResponseSchema,
        },
        tags: ['Auth'],
        summary: 'Rotate refresh token and return new access token',
      },
    },
    async (request, reply) => {
      const refreshToken = request.cookies?.[REFRESH_COOKIE_NAME];
      if (!refreshToken) {
        throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Missing refresh token cookie');
      }
      const result = await authService.refresh(refreshToken);
      return reply
        .setCookie(REFRESH_COOKIE_NAME, result.refreshToken, {
          ...COOKIE_OPTIONS,
          secure: process.env['NODE_ENV'] === 'production',
        })
        .send({ accessToken: result.accessToken, user: result.user });
    },
  );

  // ── POST /api/auth/logout ─────────────────────────────────────────────────
  fastify.post(
    '/logout',
    {
      schema: {
        body: refreshBodySchema,
        tags: ['Auth'],
        summary: 'Logout and revoke the refresh token',
      },
    },
    async (request, reply) => {
      const refreshToken = request.cookies?.[REFRESH_COOKIE_NAME];
      if (refreshToken) {
        await authService.logout(refreshToken);
      }
      return reply
        .clearCookie(REFRESH_COOKIE_NAME, { path: '/' })
        .status(204)
        .send();
    },
  );
};
