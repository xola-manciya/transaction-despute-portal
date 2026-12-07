import { z } from 'zod';

export const accountResponseSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  accountNumber: z.string(),
  balance: z.string(), // numeric(15,2) comes back as string from postgres-js
  currency: z.string(),
  type: z.enum(['CHEQUE', 'SAVINGS', 'CREDIT']),
  status: z.string(),
  createdAt: z.string().or(z.date()).transform((v) => (v instanceof Date ? v.toISOString() : v)),
});

export const accountListResponseSchema = z.array(accountResponseSchema);

export const transactionSummarySchema = z.object({
  id: z.string().uuid(),
  amount: z.string(),
  currency: z.string(),
  merchant: z.string(),
  category: z.string(),
  type: z.enum(['DEBIT', 'CREDIT', 'TRANSFER']),
  reference: z.string(),
  date: z.string().or(z.date()).transform((v) => (v instanceof Date ? v.toISOString() : v)),
  description: z.string().nullable(),
});

export const accountSummaryResponseSchema = z.object({
  account: accountResponseSchema,
  recentTransactions: z.array(transactionSummarySchema),
});

export type AccountResponse = z.infer<typeof accountResponseSchema>;
export type AccountSummaryResponse = z.infer<typeof accountSummaryResponseSchema>;
