import { isNull, asc, eq } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import type { Redis } from 'ioredis';
import { outboxEvents } from '../db/schema.js';

const BATCH_SIZE = 10;
const INTERVAL_MS = 1000;
const MAX_ATTEMPTS = 5;

type CbState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

class CircuitBreaker {
  private state: CbState = 'CLOSED';
  private failures = 0;
  private openAt = 0;

  constructor(
    private readonly threshold = 5,
    private readonly resetMs = 10_000,
  ) {}

  async fire<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'OPEN') {
      if (Date.now() - this.openAt < this.resetMs) {
        throw new Error('circuit open — redis publish skipped');
      }
      this.state = 'HALF_OPEN';
    }
    try {
      const result = await fn();
      this.failures = 0;
      this.state = 'CLOSED';
      return result;
    } catch (err) {
      this.failures++;
      if (this.failures >= this.threshold) {
        this.state = 'OPEN';
        this.openAt = Date.now();
      }
      throw err;
    }
  }
}

export class OutboxRelay {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private readonly breaker = new CircuitBreaker();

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

          await this.breaker.fire(() =>
            this.redis.publish(
              `notifications:${userId}`,
              JSON.stringify(notification),
            ),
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
