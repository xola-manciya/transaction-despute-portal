import { generateSecret, generateURI, generateSync, verifySync } from 'otplib';
import QRCode from 'qrcode';
import { eq } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { users } from '../../db/schema.js';
import { AppError } from '../../shared/errors.js';
import type { Db } from '../../db/index.js';

// Allow 1-step (30 second) clock drift on each side
const EPOCH_TOLERANCE = 30; // seconds (±1 step)
const STEP_SECONDS = 30;
// TTL covers the full valid window so a replayed code is blocked until all
// steps in the window have rolled over.
const STEP_TTL_SECONDS = 3 * STEP_SECONDS; // 90 s

export class MfaService {
  constructor(
    private readonly db: Db,
    private readonly redis: Redis,
  ) {}

  async generateSecret(userId: string): Promise<string> {
    const secret = generateSecret({ length: 20 });
    await this.db.update(users).set({ mfaSecret: secret }).where(eq(users.id, userId));
    return secret;
  }

  async getQrCode(userId: string, email: string): Promise<string> {
    const [user] = await this.db
      .select({ mfaSecret: users.mfaSecret })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user?.mfaSecret) {
      throw new AppError(400, 'MFA_NOT_SETUP', 'MFA secret not set. Call setup first.');
    }
    const otpauth = generateURI({
      issuer: 'Dispute Portal',
      label: encodeURIComponent(email),
      secret: user.mfaSecret,
    });
    return QRCode.toDataURL(otpauth);
  }

  async activate(userId: string, code: string): Promise<void> {
    const [user] = await this.db
      .select({ mfaSecret: users.mfaSecret, mfaEnabled: users.mfaEnabled })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user?.mfaSecret) {
      throw new AppError(400, 'MFA_NOT_SETUP', 'MFA secret not set. Call setup first.');
    }
    if (user.mfaEnabled) {
      throw new AppError(409, 'MFA_ALREADY_ENABLED', 'MFA is already enabled.');
    }
    const result = verifySync({ secret: user.mfaSecret, token: code, epochTolerance: EPOCH_TOLERANCE });
    if (!result.valid) {
      throw new AppError(401, 'INVALID_MFA_CODE', 'Invalid verification code.');
    }
    await this.db.update(users).set({ mfaEnabled: true }).where(eq(users.id, userId));
  }

  async disable(userId: string, code: string): Promise<void> {
    const [user] = await this.db
      .select({ mfaSecret: users.mfaSecret, mfaEnabled: users.mfaEnabled })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user?.mfaEnabled || !user.mfaSecret) {
      throw new AppError(400, 'MFA_NOT_ENABLED', 'MFA is not enabled.');
    }
    const result = verifySync({ secret: user.mfaSecret, token: code, epochTolerance: EPOCH_TOLERANCE });
    if (!result.valid) {
      throw new AppError(401, 'INVALID_MFA_CODE', 'Invalid verification code.');
    }
    await this.db
      .update(users)
      .set({ mfaEnabled: false, mfaSecret: null })
      .where(eq(users.id, userId));
  }

  async verify(userId: string, code: string): Promise<boolean> {
    const [user] = await this.db
      .select({ mfaSecret: users.mfaSecret, mfaEnabled: users.mfaEnabled })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user?.mfaEnabled || !user.mfaSecret) return false;

    // M-04: Find the exact time step that produced this code so we can record
    // it and reject any replay within the validity window.
    const stepNow = Math.floor(Date.now() / 1000 / STEP_SECONDS);
    let matchedStep: number | null = null;
    for (let delta = -1; delta <= 1; delta++) {
      const step = stepNow + delta;
      const expected = generateSync({ secret: user.mfaSecret, epoch: step * STEP_SECONDS });
      if (expected === code) { matchedStep = step; break; }
    }

    if (matchedStep === null) return false;

    // Atomically record the used step.  SET NX returns 'OK' on first use and
    // null if the key already exists (replay).
    const stored = await this.redis.set(
      `mfa:step:${userId}:${matchedStep}`,
      '1',
      'EX',
      STEP_TTL_SECONDS,
      'NX',
    );
    return stored !== null;
  }

  async getMfaStatus(userId: string): Promise<boolean> {
    const [user] = await this.db
      .select({ mfaEnabled: users.mfaEnabled })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return user?.mfaEnabled ?? false;
  }
}
