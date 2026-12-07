import { eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Redis } from 'ioredis';
import { AppError } from '../../shared/errors.js';
import { users, accounts } from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import type { Role } from '../../shared/types.js';
import type { RegisterBody, LoginBody, TokenResponse } from './auth.schema.js';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  user: TokenResponse['user'];
}

/** How long a refresh token lives in Redis (7 days in seconds). */
const REFRESH_TOKEN_TTL = 7 * 24 * 60 * 60;

/** Generates a ZA-style account number e.g. ZA-1234-5678-9012 */
function generateAccountNumber(): string {
  const seg = () => Math.floor(1000 + Math.random() * 9000).toString();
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

  async register(body: RegisterBody): Promise<TokenPair> {
    // Check for duplicate email
    const existing = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);

    if (existing.length > 0) {
      throw new AppError(
        409,
        'EMAIL_ALREADY_EXISTS',
        `An account with email ${body.email} already exists`,
      );
    }

    // Hash password
    const passwordHash = await bcrypt.hash(body.password, 12);

    // Insert user (role defaults to CUSTOMER in schema)
    const [user] = await this.db
      .insert(users)
      .values({ email: body.email, passwordHash, name: body.name })
      .returning({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
      });

    if (!user) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to create user');
    }

    // Create default CHEQUE account
    await this.db.insert(accounts).values({
      userId: user.id,
      accountNumber: generateAccountNumber(),
      type: 'CHEQUE',
      balance: '0.00',
      currency: 'ZAR',
      status: 'ACTIVE',
    });

    return this.generateTokenPair(user);
  }

  async login(body: LoginBody): Promise<TokenPair> {
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        passwordHash: users.passwordHash,
      })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);

    if (!user) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const passwordValid = await bcrypt.compare(body.password, user.passwordHash);
    if (!passwordValid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    return this.generateTokenPair({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const redisKey = `refresh:${refreshToken}`;
    const userId = await this.redis.get(redisKey);

    if (!userId) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');
    }

    // Look up the user
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      await this.redis.del(redisKey);
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token belongs to a deleted user');
    }

    // Rotate: delete old token before issuing a new pair
    await this.redis.del(redisKey);

    return this.generateTokenPair(user);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.redis.del(`refresh:${refreshToken}`);
  }

  async generateTokenPair(user: {
    id: string;
    email: string;
    name: string;
    role: Role;
  }): Promise<TokenPair> {
    // Sign a short-lived JWT access token
    const accessToken = this.sign(
      { sub: user.id, email: user.email, role: user.role },
      { expiresIn: '15m' },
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
