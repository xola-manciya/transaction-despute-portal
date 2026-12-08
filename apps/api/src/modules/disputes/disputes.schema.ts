import { z } from 'zod';

// ─── Shared enums ─────────────────────────────────────────────────────────────

export const DisputeReasonEnum = z.enum([
  'UNAUTHORISED_TRANSACTION',
  'DUPLICATE_CHARGE',
  'INCORRECT_AMOUNT',
  'MERCHANT_NOT_RECOGNISED',
  'SERVICE_NOT_RECEIVED',
  'OTHER',
]);

export const DisputeStatusEnum = z.enum([
  'PENDING',
  'UNDER_REVIEW',
  'MORE_INFO_REQUESTED',
  'RESOLVED',
  'REJECTED',
  'CANCELLED',
]);

// ─── Request schemas ──────────────────────────────────────────────────────────

export const CreateDisputeSchema = z.object({
  transactionId: z.string().uuid(),
  reason: DisputeReasonEnum,
  description: z.string().min(10).max(2000),
});

export const UpdateDisputeStatusSchema = z.object({
  status: DisputeStatusEnum,
  comment: z.string().optional(),
});

export const RequestMoreInfoSchema = z.object({
  message: z.string().min(1).max(2000),
});

// ─── Response schemas ─────────────────────────────────────────────────────────

export const DisputeResponseSchema = z.object({
  id: z.string().uuid(),
  transactionId: z.string().uuid(),
  customerId: z.string().uuid(),
  agentId: z.string().uuid().nullable(),
  status: DisputeStatusEnum,
  reason: DisputeReasonEnum,
  description: z.string(),
  agentNote: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const DisputeHistoryItemSchema = z.object({
  id: z.string().uuid(),
  disputeId: z.string().uuid(),
  fromStatus: DisputeStatusEnum,
  toStatus: DisputeStatusEnum,
  comment: z.string().nullable(),
  changedById: z.string().uuid(),
  createdAt: z.string(),
});

export const DisputeDetailResponseSchema = z.object({
  dispute: DisputeResponseSchema,
  history: z.array(DisputeHistoryItemSchema),
});

export const DisputeListQuerySchema = z.object({
  status: DisputeStatusEnum.optional(),
  cursor: z.string().uuid().optional(), // CUSTOMER cursor-based pagination
  page: z.coerce.number().int().min(1).max(10_000).default(1), // AGENT/ADMIN offset-based
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const DisputeListResponseSchema = z.object({
  data: z.array(DisputeResponseSchema),
  total: z.number().optional(),
  nextCursor: z.string().uuid().nullable().optional(),
  hasMore: z.boolean().optional(),
  page: z.number().optional(),
});

// ─── Inferred types ────────────────────────────────────────────────────────────

export type CreateDispute = z.infer<typeof CreateDisputeSchema>;
export type DisputeResponse = z.infer<typeof DisputeResponseSchema>;
export type DisputeHistoryItem = z.infer<typeof DisputeHistoryItemSchema>;
export type DisputeDetailResponse = z.infer<typeof DisputeDetailResponseSchema>;
export type DisputeListQuery = z.infer<typeof DisputeListQuerySchema>;
export type DisputeListResponse = z.infer<typeof DisputeListResponseSchema>;
export type UpdateDisputeStatus = z.infer<typeof UpdateDisputeStatusSchema>;
export type RequestMoreInfo = z.infer<typeof RequestMoreInfoSchema>;
