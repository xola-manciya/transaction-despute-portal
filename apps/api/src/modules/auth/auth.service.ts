import { eq } from 'drizzle-orm';
import { randomBytes, createHmac, randomUUID, timingSafeEqual, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Redis } from 'ioredis';
import { AppError } from '../../shared/errors.js';
import { users, accounts } from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import type { Role } from '../../shared/types.js';
import type { RegisterBody, LoginBody, TokenResponse } from './auth.schema.js';
import { config } from '../../shared/config.js';

const MFA_TOKEN_TTL_SECONDS = 300; // 5 minutes

export function signMfaToken(userId: string): { token: string; jti: string } {
  const jti = randomUUID();
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'MFA' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ userId, type: 'mfa', jti, exp: Math.floor(Date.now() / 1000) + MFA_TOKEN_TTL_SECONDS }),
  ).toString('base64url');
  const sig = createHmac('sha256', config.JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return { token: `${header}.${payload}.${sig}`, jti };
}

export function verifyMfaToken(token: string): { userId: string; jti: string } {
  const parts = token.split('.');
  if (parts.length !== 3) throw new AppError(401, 'INVALID_MFA_TOKEN', 'Invalid MFA token');
  const [header, payload, sig] = parts as [string, string, string];
  const expectedBuf = Buffer.from(
    createHmac('sha256', config.JWT_SECRET).update(`${header}.${payload}`).digest('base64url'),
  );
  const actualBuf = Buffer.from(sig);
  // M-04: Use constant-time comparison to prevent timing-based signature forgery
  if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    throw new AppError(401, 'INVALID_MFA_TOKEN', 'Invalid MFA token');
  }
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
    userId: string;
    type: string;
    jti: string;
    exp: number;
  };
  if (data.type !== 'mfa') throw new AppError(401, 'INVALID_MFA_TOKEN', 'Invalid token type');
  if (!data.jti) throw new AppError(401, 'INVALID_MFA_TOKEN', 'Invalid MFA token');
  if (data.exp < Math.floor(Date.now() / 1000)) {
    throw new AppError(401, 'MFA_TOKEN_EXPIRED', 'MFA session expired — please log in again');
  }
  return { userId: data.userId, jti: data.jti };
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  user: TokenResponse['user'];
}

/** How long a refresh token lives in Redis (7 days in seconds). */
const REFRESH_TOKEN_TTL = 7 * 24 * 60 * 60;

/** Generates a ZA-style account number e.g. ZA-1234-5678-9012 */
function generateAccountNumber(): string {
  const seg = () => randomInt(1000, 10000).toString();
  return `ZA-${seg()}-${seg()}-${seg()}`;
}

export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly redis: Redis,
    /**
     * JWT signing function injected from the Fastify plugin.
     * Receives the payload and optional options (e.g. { expiresIn: '15m' }).
     */
    private readonly sign: (
      payload: object,
      options?: { expiresIn?: string },
    ) => string,
  ) {}

  async register(body: RegisterBody): Promise<TokenPair | { silentConflict: true }> {
    // Check for duplicate email
    const existing = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);

    if (existing.length > 0) {
      // M-03: Return a sentinel instead of throwing 409 so the route can send
      // a 202 that reveals nothing about which addresses are registered.
      return { silentConflict: true };
    }

    // Hash password
    const passwordHash = await bcrypt.hash(body.password, 12);

    // Wrap user + account creation in a single transaction so a failed account
    // insert cannot leave an orphaned user row with no linked account.
    const user = await this.db.transaction(async (tx) => {
      const [newUser] = await tx
        .insert(users)
        .values({ email: body.email, passwordHash, name: body.name })
        .returning({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
        });

      if (!newUser) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to create user');
      }

      await tx.insert(accounts).values({
        userId: newUser.id,
        accountNumber: generateAccountNumber(),
        type: 'CHEQUE',
        balance: '0.00',
        currency: 'ZAR',
        status: 'ACTIVE',
      });

      return newUser;
    });

    return this.generateTokenPair(user);
  }

  async login(body: LoginBody): Promise<TokenPair | { mfaRequired: true; mfaToken: string }> {
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        passwordHash: users.passwordHash,
        mfaEnabled: users.mfaEnabled,
      })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);

    if (!user) {
      // M-03: Run a dummy compare to equalise response time whether or not the
      // user exists, preventing timing-based user enumeration.
      await bcrypt.compare(body.password, '$2b$12$invalidhashXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX');
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const passwordValid = await bcrypt.compare(body.password, user.passwordHash);
    if (!passwordValid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    // If MFA is enabled, return a short-lived intermediate token instead of full tokens
    if (user.mfaEnabled) {
      const { token, jti } = signMfaToken(user.id);
      await this.redis.set(`mfa:jti:${jti}`, '1', 'EX', MFA_TOKEN_TTL_SECONDS);
      return { mfaRequired: true as const, mfaToken: token };
    }

    return this.generateTokenPair({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });
  }

  async refresh(refreshToken: string): Promise<TokenPair | { mfaRequired: true; mfaToken: string }> {
    const redisKey = `refresh:${refreshToken}`;

    // V-023: Atomically consume the old token so two concurrent refresh requests
    // cannot both succeed with the same token (token-reuse detection).
    const pipeline = await this.redis.multi().get(redisKey).del(redisKey).exec();
    const userId = (pipeline?.[0]?.[1] ?? null) as string | null;

    if (!userId) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');
    }

    // Look up the user, including mfaEnabled to detect post-login MFA enrolment
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        mfaEnabled: users.mfaEnabled,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token belongs to a deleted user');
    }

    // VF-002: If the user enabled MFA after the refresh token was issued, force
    // MFA re-verification on the next token rotation so the new access token
    // cannot bypass MFA by replaying an old refresh token.
    if (user.mfaEnabled) {
      const { token, jti } = signMfaToken(user.id);
      await this.redis.set(`mfa:jti:${jti}`, '1', 'EX', MFA_TOKEN_TTL_SECONDS);
      return { mfaRequired: true as const, mfaToken: token };
    }

    return this.generateTokenPair(user);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.redis.del(`refresh:${refreshToken}`);
  }

  async getUserById(userId: string) {
    const [user] = await this.db
      .select({ id: users.id, email: users.email, name: users.name, role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    return user;
  }

  async generateTokenPair(user: {
    id: string;
    email: string;
    name: string;
    role: Role;
  }): Promise<TokenPair> {
    // Sign a short-lived JWT access token using the configured expiry (M-10)
    const accessToken = this.sign(
      { sub: user.id, email: user.email, role: user.role },
      { expiresIn: config.JWT_ACCESS_EXPIRY },
    );

    // Generate a cryptographically random opaque refresh token
    const refreshToken = randomBytes(40).toString('hex');

    // Store refresh:{token} → userId in Redis with 7-day TTL
    await this.redis.set(`refresh:${refreshToken}`, user.id, 'EX', REFRESH_TOKEN_TTL);

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      },
    };
  }
}
