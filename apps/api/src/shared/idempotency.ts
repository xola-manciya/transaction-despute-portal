import type { Redis } from 'ioredis';

const KEY_PREFIX = 'idempotency:';
const TTL_SECONDS = 86_400; // 24 h

export async function checkIdempotency<T>(
  redis: Redis,
  key: string,
): Promise<{ cached: true; data: T } | { cached: false }> {
  const raw = await redis.get(`${KEY_PREFIX}${key}`);
  if (raw !== null) {
    return { cached: true, data: JSON.parse(raw) as T };
  }
  return { cached: false };
}

export async function storeIdempotency<T>(
  redis: Redis,
  key: string,
  data: T,
): Promise<void> {
  await redis.set(`${KEY_PREFIX}${key}`, JSON.stringify(data), 'EX', TTL_SECONDS);
}
