import type { FastifyRequest, FastifyReply } from 'fastify';
import { AppError } from './errors.js';
import type { Role } from './types.js';

/**
 * Fastify preHandler that verifies the JWT from the Authorization: Bearer header.
 * On success, attaches `request.user = { id, email, role }`.
 * Throws AppError 401 if the token is missing or invalid.
 */
export async function authenticate(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  try {
    // jwtVerify decodes the token from the Authorization: Bearer header.
    // We pass the raw JWT payload shape via the generic so we can read `sub`.
    const payload = await request.jwtVerify<{ sub: string; email: string; role: Role; type?: string }>();
    // C-01: Reject MFA challenge tokens — they carry type:'mfa' and must not
    // be accepted as full access tokens; they have no sub/role/email claims.
    if ((payload as Record<string, unknown>)['type'] !== undefined) {
      throw new AppError(401, 'UNAUTHORIZED', 'Missing or invalid authorization token');
    }
    if (!payload.sub || !payload.email || !payload.role) {
      throw new AppError(401, 'UNAUTHORIZED', 'Missing or invalid authorization token');
    }
    // Transform the JWT claim `sub` → our app's `id` field and re-assign.
    (request as unknown as { user: { id: string; email: string; role: Role } }).user = {
      id: payload.sub,
      email: payload.email,
      role: payload.role,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(401, 'UNAUTHORIZED', 'Missing or invalid authorization token');
  }
}

/**
 * Returns a Fastify preHandler that checks request.user.role is in the allowed list.
 * Must be used after `authenticate`. Throws AppError 403 if the role is not allowed.
 */
export function requireRole(...roles: Role[]) {
  return async function roleGuard(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    if (!request.user || !roles.includes(request.user.role)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have permission to access this resource',
      );
    }
  };
}
