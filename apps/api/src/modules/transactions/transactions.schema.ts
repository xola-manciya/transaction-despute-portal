import { z } from 'zod';

// ─── Core transaction shape ───────────────────────────────────────────────────

export const TransactionResponseSchema = z.object({
  id: z.string().uuid(),
  accountId: z.string().uuid(),
  amount: z.string(), // numeric(15,2) stored and returned as string
  currency: z.string(),
  merchant: z.string(),
  category: z.string(),
  type: z.enum(['DEBIT', 'CREDIT', 'TRANSFER']),
  reference: z.string(),
  date: z
    .string()
    .or(z.date())
    .transform((v) => (v instanceof Date ? v.toISOString() : v)),
  description: z.string().nullable(),
  hasActiveDispute: z.boolean(),
});

// ─── List query params ────────────────────────────────────────────────────────

export const TransactionListQuerySchema = z.object({
  accountId: z.string().uuid().optional(),
  type: z.enum(['DEBIT', 'CREDIT', 'TRANSFER']).optional(),
  dateFrom: z.string().optional(), // ISO 8601 date/datetime string
  dateTo: z.string().optional(), // ISO 8601 date/datetime string
  merchant: z.string().optional(),
  amountMin: z.coerce.number().optional(),
  amountMax: z.coerce.number().optional(),
  search: z.string().optional(), // searches merchant and description
  cursor: z.string().uuid().optional(), // last item id from previous page
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// ─── List response ────────────────────────────────────────────────────────────

export const TransactionListResponseSchema = z.object({
  data: z.array(TransactionResponseSchema),
  nextCursor: z.string().uuid().nullable(),
  hasMore: z.boolean(),
});

// ─── Detail response (transaction + dispute summary) ─────────────────────────

export const DisputeSummarySchema = z.object({
  id: z.string().uuid(),
  status: z.enum([
    'PENDING',
    'UNDER_REVIEW',
    'MORE_INFO_REQUESTED',
    'RESOLVED',
    'REJECTED',
    'CANCELLED',
  ]),
  createdAt: z
    .string()
    .or(z.date())
    .transform((v) => (v instanceof Date ? v.toISOString() : v)),
});

export const TransactionDetailResponseSchema = TransactionResponseSchema.extend({
  dispute: DisputeSummarySchema.nullable(),
});

// ─── Inferred TypeScript types ────────────────────────────────────────────────

export type TransactionResponse = z.infer<typeof TransactionResponseSchema>;
export type TransactionDetailResponse = z.infer<typeof TransactionDetailResponseSchema>;
export type TransactionListQuery = z.infer<typeof TransactionListQuerySchema>;
export type TransactionListResponse = z.infer<typeof TransactionListResponseSchema>;
