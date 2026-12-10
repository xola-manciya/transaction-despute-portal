import type { Redis } from 'ioredis';

const KEY_PREFIX = 'idempotency:';
const TTL_SECONDS = 86_400; // 24 h
const PENDING = '__PENDING__';

function fullKey(userId: string, key: string): string {
  return `${KEY_PREFIX}${userId}:${key}`;
}

// H-02: Keys are scoped per user so a guessable key (e.g. "dispute-1") cannot
// collide across tenants or return another customer's response.
export async function checkIdempotency<T>(
  redis: Redis,
  userId: string,
  key: string,
): Promise<{ cached: true; data: T } | { cached: false }> {
  const raw = await redis.get(fullKey(userId, key));
  if (raw !== null && raw !== PENDING) {
    return { cached: true, data: JSON.parse(raw) as T };
  }
  return { cached: false };
}

// VF-001: Atomically reserve the key before the operation begins so two
// concurrent requests with the same key cannot both proceed past this point
// and create duplicate resources. Returns true if this caller owns the key.
export async function reserveIdempotency(
  redis: Redis,
  userId: string,
  key: string,
): Promise<boolean> {
  const result = await redis.set(fullKey(userId, key), PENDING, 'EX', TTL_SECONDS, 'NX');
  return result === 'OK';
}

// Overwrite the pending sentinel with the final response so subsequent
// requests with the same key get the cached result.
export async function completeIdempotency<T>(
  redis: Redis,
  userId: string,
  key: string,
  data: T,
): Promise<void> {
  await redis.set(fullKey(userId, key), JSON.stringify(data), 'EX', TTL_SECONDS);
}

// Release a reserved key when the operation fails so the client can retry.
export async function releaseIdempotency(
  redis: Redis,
  userId: string,
  key: string,
): Promise<void> {
  await redis.del(fullKey(userId, key));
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
    fullKey(userId, key),
    JSON.stringify(data),
    'EX', TTL_SECONDS,
    'NX',
  );
  return result === 'OK';
}
