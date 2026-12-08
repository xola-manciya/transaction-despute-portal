import { z } from 'zod';

export const registerBodySchema = z.object({
  email: z.string().email(),
  password: z
    .string()
    .min(8)
    .regex(/[A-Z]/, 'Must contain at least one uppercase letter')
    .regex(/[0-9]/, 'Must contain at least one number'),
  name: z.string().min(1).max(255),
});

export const loginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// Refresh token comes from the httpOnly cookie — body must be absent or empty
export const refreshBodySchema = z.object({});

export const userSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  role: z.enum(['CUSTOMER', 'AGENT', 'ADMIN']),
  name: z.string(),
});

export const tokenResponseSchema = z.object({
  accessToken: z.string(),
  user: userSchema,
});

// Login returns either full tokens OR an MFA challenge
export const loginResponseSchema = z.discriminatedUnion('mfaRequired', [
  z.object({ mfaRequired: z.literal(false), accessToken: z.string(), user: userSchema }),
  z.object({ mfaRequired: z.literal(true), mfaToken: z.string() }),
]);

// MFA route schemas
export const mfaVerifyBodySchema = z.object({
  mfaToken: z.string(),
  code: z.string().length(6, 'Code must be exactly 6 digits'),
});

export const mfaActivateBodySchema = z.object({
  code: z.string().length(6, 'Code must be exactly 6 digits'),
});

export const mfaStatusResponseSchema = z.object({
  mfaEnabled: z.boolean(),
});

export const mfaSetupResponseSchema = z.object({
  qrCode: z.string(),
});

export type RegisterBody = z.infer<typeof registerBodySchema>;
export type LoginBody = z.infer<typeof loginBodySchema>;
export type TokenResponse = z.infer<typeof tokenResponseSchema>;
