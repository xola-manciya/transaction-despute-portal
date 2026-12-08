import type { Redis } from 'ioredis';

const KEY_PREFIX = 'idempotency:';
const TTL_SECONDS = 86_400; // 24 h

// H-02: Keys are scoped per user so a guessable key (e.g. "dispute-1") cannot
// collide across tenants or return another customer's response.
export async function checkIdempotency<T>(
  redis: Redis,
  userId: string,
  key: string,
): Promise<{ cached: true; data: T } | { cached: false }> {
  const raw = await redis.get(`${KEY_PREFIX}${userId}:${key}`);
  if (raw !== null) {
    return { cached: true, data: JSON.parse(raw) as T };
  }
  return { cached: false };
}

// Returns true if the key was stored (first call), false if it already existed.
// Uses SET NX so the check and store are a single atomic operation.
export async function storeIdempotency<T>(
  redis: Redis,
  userId: string,
  key: string,
  data: T,
): Promise<boolean> {
  const result = await redis.set(
    `${KEY_PREFIX}${userId}:${key}`,
    JSON.stringify(data),
    'EX', TTL_SECONDS,
    'NX',
  );
  return result === 'OK';
}
