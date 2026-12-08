import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  // M-10: Refresh tokens are opaque random strings stored in Redis — they are
  // not JWTs and are never signed with this key. Keeping it optional avoids
  // misleading operators into thinking rotation of this value does anything.
  JWT_REFRESH_SECRET: z.string().min(32).optional(),
  JWT_ACCESS_EXPIRY: z.string().default('15m'),
  JWT_REFRESH_EXPIRY: z.string().default('7d'),
  // AWS S3 — leave S3_ENDPOINT unset in production; set it to point at moto for local dev
  AWS_REGION: z.string().default('us-east-1'),
  AWS_ACCESS_KEY_ID: z.string().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().min(1),
  S3_BUCKET: z.string().default('dispute-documents'),
  S3_ENDPOINT: z.string().url().optional(),
  CORS_ORIGIN: z.string().url(),
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
    .default('info'),
  PROMETHEUS_ENABLED: z
    .string()
    .optional()
    .transform((v): boolean => v === undefined || (v !== '0' && v !== 'false')),
  GRAFANA_ADMIN_PASSWORD: z.string().min(8),
  // Leave empty in dev; set a secret in production to protect /metrics
  METRICS_TOKEN: z.string().optional(),
  // M-08: Only the dedicated worker process should run the outbox relay so that
  // it does not start in every API replica.  Defaults to false.
  OUTBOX_RELAY_ENABLED: z
    .string()
    .optional()
    .transform((v): boolean => v === 'true' || v === '1'),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error('❌  Invalid environment variables:');
  console.error(result.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = result.data;
export type Config = typeof config;
