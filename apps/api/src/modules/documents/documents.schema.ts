import { z } from 'zod';

export const DocumentResponseSchema = z.object({
  id: z.string().uuid(),
  disputeId: z.string().uuid(),
  filename: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
  uploadedById: z.string().uuid(),
  createdAt: z.string(),
  url: z.string(),
});

export const DocumentListResponseSchema = z.object({
  data: z.array(DocumentResponseSchema),
});

export type DocumentResponse = z.infer<typeof DocumentResponseSchema>;
export type DocumentListResponse = z.infer<typeof DocumentListResponseSchema>;
