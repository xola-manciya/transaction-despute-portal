import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { AuthService, verifyMfaToken } from './auth.service.js';
import { MfaService } from './mfa.service.js';
import { authenticate } from '../../shared/guards.js';
import {
  registerBodySchema,
  loginBodySchema,
  refreshBodySchema,
  tokenResponseSchema,
  mfaVerifyBodySchema,
  mfaActivateBodySchema,
  mfaStatusResponseSchema,
  mfaSetupResponseSchema,
} from './auth.schema.js';
import { config } from '../../shared/config.js';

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
  const mfaService = new MfaService(fastify.db, fastify.redis);

  // ── POST /api/auth/register ───────────────────────────────────────────────
  fastify.post(
    '/register',
    {
      config: {
        rateLimit: { max: 5, timeWindow: '1 minute' },
      },
      schema: {
        body: registerBodySchema,
        response: {
          201: tokenResponseSchema,
          // M-03: 202 is returned silently when the email is already taken —
          // the client cannot distinguish this from a real registration.
          202: z.object({ message: z.string() }),
        },
        tags: ['Auth'],
        summary: 'Register a new customer account',
      },
    },
    async (request, reply) => {
      const result = await authService.register(request.body);
      if ('silentConflict' in result) {
        return reply.status(202).send({
          message: 'If this email is not registered, an account has been created.',
        });
      }
      return reply
        .setCookie(REFRESH_COOKIE_NAME, result.refreshToken, {
          ...COOKIE_OPTIONS,
          secure: config.NODE_ENV === 'production',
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
        // Union: either full tokens or an MFA challenge
        response: {
          200: z.union([
            tokenResponseSchema,
            z.object({ mfaRequired: z.literal(true), mfaToken: z.string() }),
          ]),
        },
        tags: ['Auth'],
        summary: 'Login with email and password',
      },
    },
    async (request, reply) => {
      const result = await authService.login(request.body);
      if ('mfaRequired' in result) {
        return reply.send({ mfaRequired: true, mfaToken: result.mfaToken });
      }
      return reply
        .setCookie(REFRESH_COOKIE_NAME, result.refreshToken, {
          ...COOKIE_OPTIONS,
          secure: config.NODE_ENV === 'production',
        })
        .send({ accessToken: result.accessToken, user: result.user });
    },
  );

  // ── POST /api/auth/refresh ────────────────────────────────────────────────
  fastify.post(
    '/refresh',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
      schema: {
        body: refreshBodySchema,
        response: {
          200: z.union([
            tokenResponseSchema,
            // VF-002: If MFA was enabled after the refresh token was issued, the
            // client must re-verify MFA before receiving a new access token.
            z.object({ mfaRequired: z.literal(true), mfaToken: z.string() }),
          ]),
        },
        tags: ['Auth'],
        summary: 'Rotate refresh token and return new access token (MFA re-challenge if enrolled)',
      },
    },
    async (request, reply) => {
      const refreshToken = request.cookies?.[REFRESH_COOKIE_NAME];
      if (!refreshToken) {
        throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Missing refresh token cookie');
      }
      const result = await authService.refresh(refreshToken);
      if ('mfaRequired' in result) {
        // Clear the consumed refresh token cookie — client must complete MFA then call /mfa/verify
        reply.clearCookie(REFRESH_COOKIE_NAME, { path: '/' });
        return reply.send({ mfaRequired: true, mfaToken: result.mfaToken });
      }
      return reply
        .setCookie(REFRESH_COOKIE_NAME, result.refreshToken, {
          ...COOKIE_OPTIONS,
          secure: config.NODE_ENV === 'production',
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

  // ── POST /api/auth/mfa/verify ─────────────────────────────────────────────
  // Public — completes a login that required MFA. mfaToken from the login response.
  fastify.post(
    '/mfa/verify',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        body: mfaVerifyBodySchema,
        response: { 200: tokenResponseSchema },
        tags: ['Auth'],
        summary: 'Complete MFA login — exchange mfaToken + TOTP code for access tokens',
      },
    },
    async (request, reply) => {
      const { mfaToken, code } = request.body;
      const { userId, jti } = verifyMfaToken(mfaToken); // throws 401 if invalid/expired

      // One-time-use: atomically consume the jti — prevents token replay within the 5-min window
      const consumed = await fastify.redis.getdel(`mfa:jti:${jti}`);
      if (!consumed) {
        throw new AppError(401, 'MFA_TOKEN_ALREADY_USED', 'MFA session already used — please log in again');
      }

      const valid = await mfaService.verify(userId, code);
      if (!valid) {
        throw new AppError(401, 'INVALID_MFA_CODE', 'Invalid verification code');
      }
      const user = await authService.getUserById(userId);
      const result = await authService.generateTokenPair(user);
      return reply
        .setCookie(REFRESH_COOKIE_NAME, result.refreshToken, {
          ...COOKIE_OPTIONS,
          secure: config.NODE_ENV === 'production',
        })
        .send({ accessToken: result.accessToken, user: result.user });
    },
  );

  // ── POST /api/auth/mfa/setup ──────────────────────────────────────────────
  // Authenticated — generates a TOTP secret and returns a QR code data URL.
  fastify.post(
    '/mfa/setup',
    {
      preHandler: [authenticate],
      schema: {
        body: z.object({}),
        response: { 200: mfaSetupResponseSchema },
        tags: ['Auth'],
        summary: 'Generate a TOTP secret and return a QR code for the authenticator app',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      // H-01: Prevent silently rotating the TOTP secret on an already-enabled
      // account; an attacker with a short-lived token would gain persistent access.
      const alreadyEnabled = await mfaService.getMfaStatus(request.user.id);
      if (alreadyEnabled) {
        throw new AppError(409, 'MFA_ALREADY_ENABLED', 'MFA is already enabled. Disable it first to reconfigure.');
      }
      await mfaService.generateSecret(request.user.id);
      const qrCode = await mfaService.getQrCode(request.user.id, request.user.email);
      return { qrCode };
    },
  );

  // ── POST /api/auth/mfa/activate ───────────────────────────────────────────
  // Authenticated — confirm a TOTP code to enable MFA.
  fastify.post(
    '/mfa/activate',
    {
      preHandler: [authenticate],
      schema: {
        body: mfaActivateBodySchema,
        response: { 200: mfaStatusResponseSchema },
        tags: ['Auth'],
        summary: 'Activate MFA after scanning the QR code',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      await mfaService.activate(request.user.id, request.body.code);
      return { mfaEnabled: true };
    },
  );

  // ── POST /api/auth/mfa/disable ────────────────────────────────────────────
  // Authenticated — disable MFA by confirming with a valid TOTP code.
  fastify.post(
    '/mfa/disable',
    {
      preHandler: [authenticate],
      schema: {
        body: mfaActivateBodySchema,
        response: { 200: mfaStatusResponseSchema },
        tags: ['Auth'],
        summary: 'Disable MFA (requires a valid TOTP code)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      await mfaService.disable(request.user.id, request.body.code);
      return { mfaEnabled: false };
    },
  );

  // ── GET /api/auth/mfa/status ──────────────────────────────────────────────
  // Authenticated — returns current MFA enabled state.
  fastify.get(
    '/mfa/status',
    {
      preHandler: [authenticate],
      schema: {
        response: { 200: mfaStatusResponseSchema },
        tags: ['Auth'],
        summary: 'Get MFA status for the current user',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const mfaEnabled = await mfaService.getMfaStatus(request.user.id);
      return { mfaEnabled };
    },
  );
};
