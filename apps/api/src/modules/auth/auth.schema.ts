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

// Refresh token comes from the httpOnly cookie — empty body
export const refreshBodySchema = z.object({}).strict();

export const tokenResponseSchema = z.object({
  accessToken: z.string(),
  user: z.object({
    id: z.string().uuid(),
    email: z.string().email(),
    role: z.enum(['CUSTOMER', 'AGENT', 'ADMIN']),
    name: z.string(),
  }),
});

export type RegisterBody = z.infer<typeof registerBodySchema>;
export type LoginBody = z.infer<typeof loginBodySchema>;
export type TokenResponse = z.infer<typeof tokenResponseSchema>;
