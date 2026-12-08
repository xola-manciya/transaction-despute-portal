import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import { eq } from 'drizzle-orm';
import { users } from '../../db/schema.js';
import { AppError } from '../../shared/errors.js';
import type { Db } from '../../db/index.js';

// Allow 1-step (30 second) clock drift on each side
const WINDOW = 1;

export class MfaService {
  constructor(private readonly db: Db) {}

  async generateSecret(userId: string): Promise<string> {
    const secretObj = speakeasy.generateSecret({ length: 20 });
    const secret = secretObj.base32;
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
    const otpAuthUrl = speakeasy.otpauthURL({
      secret: user.mfaSecret,
      label: encodeURIComponent(email),
      issuer: 'Dispute Portal',
      encoding: 'base32',
    });
    return QRCode.toDataURL(otpAuthUrl);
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
    const valid = speakeasy.totp.verify({
      secret: user.mfaSecret,
      encoding: 'base32',
      token: code,
      window: WINDOW,
    });
    if (!valid) {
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
    const valid = speakeasy.totp.verify({
      secret: user.mfaSecret,
      encoding: 'base32',
      token: code,
      window: WINDOW,
    });
    if (!valid) {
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
    return speakeasy.totp.verify({
      secret: user.mfaSecret,
      encoding: 'base32',
      token: code,
      window: WINDOW,
    });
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
