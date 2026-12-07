import type { Redis } from 'ioredis';

/**
 * Publishes a notification payload to the Redis channel for a user.
 * The SSE endpoint subscribes to this channel and forwards events to the browser.
 */
export async function publishNotification(
  redis: Redis,
  userId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await redis.publish(`notifications:${userId}`, JSON.stringify(payload));
}
