import { z } from 'zod';

// ─── Enums ────────────────────────────────────────────────────────────────────

export const Role = z.enum(['CUSTOMER', 'AGENT', 'ADMIN']);
export type Role = z.infer<typeof Role>;

export const DisputeStatus = z.enum([
  'PENDING',
  'UNDER_REVIEW',
  'MORE_INFO_REQUESTED',
  'RESOLVED',
  'REJECTED',
  'CANCELLED',
]);
export type DisputeStatus = z.infer<typeof DisputeStatus>;

export const DisputeReason = z.enum([
  'UNAUTHORISED_TRANSACTION',
  'DUPLICATE_CHARGE',
  'INCORRECT_AMOUNT',
  'MERCHANT_NOT_RECOGNISED',
  'SERVICE_NOT_RECEIVED',
  'OTHER',
]);
export type DisputeReason = z.infer<typeof DisputeReason>;

// ─── Auth Schemas ─────────────────────────────────────────────────────────────

export const RegisterInputSchema = z.object({
  email: z.string().email(),
  password: z
    .string()
    .min(8)
    .regex(/[A-Z]/, 'Must contain at least one uppercase letter')
    .regex(/[0-9]/, 'Must contain at least one number'),
  name: z.string().min(1).max(255),
});
export type RegisterInput = z.infer<typeof RegisterInputSchema>;

export const LoginInputSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

// ─── Pagination Schemas ───────────────────────────────────────────────────────

export const CursorPaginationQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().min(1).max(100).default(20),
});
export type CursorPaginationQuery = z.infer<typeof CursorPaginationQuerySchema>;

export const OffsetPaginationQuerySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
});
export type OffsetPaginationQuery = z.infer<typeof OffsetPaginationQuerySchema>;

// ─── Error Response Shape (RFC 7807) ─────────────────────────────────────────

export const ProblemDetailsSchema = z.object({
  type: z.string().url(),
  title: z.string(),
  status: z.number(),
  detail: z.string(),
  instance: z.string(),
  requestId: z.string(),
});
export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;

// ─── User Type ────────────────────────────────────────────────────────────────

export const UserSchema = z.object({
  userId: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  role: Role,
});
export type User = z.infer<typeof UserSchema>;
