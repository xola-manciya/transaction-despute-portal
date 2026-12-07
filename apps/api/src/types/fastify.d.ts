import type { Role } from '../shared/types.js';

/**
 * Augment @fastify/jwt so that:
 * - payload (what we pass to sign())  → { sub, email, role }
 * - user   (what jwtVerify() returns and sets on request.user)
 *           → { id, email, role } — the guard transforms sub→id before assigning
 *
 * Declaring FastifyJWT.user as { id, email, role } means @fastify/jwt
 * types request.user as { id, email, role } throughout the app.
 * The guard manually re-assigns request.user after decoding, so the runtime
 * shape matches the TypeScript shape.
 */
declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; email: string; role: Role };
    user: { id: string; email: string; role: Role };
  }
}
