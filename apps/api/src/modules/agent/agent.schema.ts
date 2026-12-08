import { z } from 'zod';

const DisputeReasonEnum = z.enum([
  'UNAUTHORISED_TRANSACTION',
  'DUPLICATE_CHARGE',
  'INCORRECT_AMOUNT',
  'MERCHANT_NOT_RECOGNISED',
  'SERVICE_NOT_RECEIVED',
  'OTHER',
]);

const DisputeStatusEnum = z.enum([
  'PENDING',
  'UNDER_REVIEW',
  'MORE_INFO_REQUESTED',
  'RESOLVED',
  'REJECTED',
  'CANCELLED',
]);

export const AgentQueueItemSchema = z.object({
  disputeId: z.string().uuid(),
  customer: z.object({ name: z.string(), email: z.string() }),
  transaction: z.object({ amount: z.string(), merchant: z.string() }),
  reason: DisputeReasonEnum,
  status: DisputeStatusEnum,
  daysOpen: z.number(),
  assignedAgent: z.object({ userId: z.string().uuid(), name: z.string() }).nullable(),
  createdAt: z.string(),
});

export const AgentQueueQuerySchema = z.object({
  status: DisputeStatusEnum.optional(),
  assignedToMe: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const AgentQueueResponseSchema = z.object({
  data: z.array(AgentQueueItemSchema),
  total: z.number(),
  page: z.number(),
  limit: z.number(),
});

// History and document shapes used in the full detail view
const HistoryItemSchema = z.object({
  id: z.string().uuid(),
  disputeId: z.string().uuid(),
  fromStatus: DisputeStatusEnum,
  toStatus: DisputeStatusEnum,
  comment: z.string().nullable(),
  changedById: z.string().uuid(),
  createdAt: z.string(),
});

const DocumentItemSchema = z.object({
  id: z.string().uuid(),
  disputeId: z.string().uuid(),
  filename: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
  uploadedById: z.string().uuid(),
  createdAt: z.string(),
  url: z.string(),
});

export const AgentDisputeDetailSchema = z.object({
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
  history: z.array(HistoryItemSchema),
  documents: z.array(DocumentItemSchema),
  transaction: z.object({
    id: z.string().uuid(),
    amount: z.string(),
    currency: z.string(),
    merchant: z.string(),
    category: z.string(),
    type: z.string(),
    reference: z.string(),
    date: z.string(),
  }),
  customer: z.object({
    id: z.string().uuid(),
    name: z.string(),
    email: z.string(),
  }),
});

export type AgentQueueItem = z.infer<typeof AgentQueueItemSchema>;
export type AgentQueueQuery = z.infer<typeof AgentQueueQuerySchema>;
export type AgentQueueResponse = z.infer<typeof AgentQueueResponseSchema>;
export type AgentDisputeDetail = z.infer<typeof AgentDisputeDetailSchema>;
