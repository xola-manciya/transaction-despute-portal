import { isNull, asc, eq } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import type { Redis } from 'ioredis';
import { outboxEvents } from '../db/schema.js';

const BATCH_SIZE = 10;
const INTERVAL_MS = 1000;
const MAX_ATTEMPTS = 5;

export class OutboxRelay {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly db: Db,
    private readonly redis: Redis,
    private readonly log: {
      info: (msg: string) => void;
      error: (err: unknown, msg: string) => void;
    },
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.flush(), INTERVAL_MS);
    this.log.info('outbox relay started');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.log.info('outbox relay stopped');
  }

  private async flush(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const rows = await this.db
        .select()
        .from(outboxEvents)
        .where(isNull(outboxEvents.processedAt))
        .orderBy(asc(outboxEvents.createdAt))
        .limit(BATCH_SIZE);

      for (const row of rows) {
        if (row.attempts >= MAX_ATTEMPTS) continue;

        try {
          const { userId, notification } = row.payload as {
            userId: string;
            notification: Record<string, unknown>;
          };

          await this.redis.publish(
            `notifications:${userId}`,
            JSON.stringify(notification),
          );

          await this.db
            .update(outboxEvents)
            .set({ processedAt: new Date() })
            .where(eq(outboxEvents.id, row.id));
        } catch (err) {
          this.log.error(err, `outbox relay: failed to process event ${row.id}`);
          await this.db
            .update(outboxEvents)
            .set({ attempts: row.attempts + 1, failedAt: new Date() })
            .where(eq(outboxEvents.id, row.id));
        }
      }
    } finally {
      this.running = false;
    }
  }
}
