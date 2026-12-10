import { isNull, asc, eq, lt, and, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/index.js';
import type { Redis } from 'ioredis';
import { outboxEvents } from '../db/schema.js';

// VF-018: Validate the outbox payload shape before destructuring to catch
// malformed rows at runtime rather than producing a confusing TypeError.
const NotificationPayloadSchema = z.object({
  userId: z.string(),
  notification: z.record(z.string(), z.unknown()),
});

const BATCH_SIZE = 10;
const INTERVAL_MS = 1000;
const MAX_ATTEMPTS = 5;

type CbState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

class CircuitOpenError extends Error {
  constructor() { super('circuit open'); }
}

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
        throw new CircuitOpenError();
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

  isOpen(): boolean {
    return this.state === 'OPEN' && Date.now() - this.openAt < this.resetMs;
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
      // C-03: Filter exhausted rows in SQL and use SKIP LOCKED so multiple
      // replicas never process the same row simultaneously.
      await this.db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(outboxEvents)
          .where(and(isNull(outboxEvents.processedAt), lt(outboxEvents.attempts, sql<number>`${MAX_ATTEMPTS}`)))
          .orderBy(asc(outboxEvents.createdAt))
          .limit(BATCH_SIZE)
          .for('update', { skipLocked: true });

        for (const row of rows) {
          try {
            // VF-018: Validate payload shape before destructuring
            const parsed = NotificationPayloadSchema.safeParse(row.payload);
            if (!parsed.success) {
              this.log.error(
                { eventId: row.id, issues: parsed.error.issues },
                'outbox relay: invalid payload shape — skipping event',
              );
              await tx
                .update(outboxEvents)
                .set({ attempts: MAX_ATTEMPTS, failedAt: new Date() })
                .where(eq(outboxEvents.id, row.id));
              continue;
            }
            const { userId, notification } = parsed.data;

            await this.breaker.fire(() =>
              this.redis.publish(
                `notifications:${userId}`,
                JSON.stringify(notification),
              ),
            );

            await tx
              .update(outboxEvents)
              .set({ processedAt: new Date() })
              .where(eq(outboxEvents.id, row.id));
          } catch (err) {
            // C-03: Circuit-open throws are intentional skips, not real failures —
            // don't penalise the row's attempts counter or we'll exhaust retries
            // while Redis is merely temporarily unreachable.
            if (err instanceof CircuitOpenError) {
              return;
            }
            const newAttempts = row.attempts + 1;
            // VF-008: Log exhausted events prominently so they can be alerted on
            // and triaged without scanning the full table.
            if (newAttempts >= MAX_ATTEMPTS) {
              this.log.error(
                { eventId: row.id, eventType: row.eventType },
                `outbox relay: event ${row.id} exhausted all ${MAX_ATTEMPTS} attempts — dead-letter`,
              );
            } else {
              this.log.error(err, `outbox relay: failed to process event ${row.id}`);
            }
            await tx
              .update(outboxEvents)
              .set({ attempts: newAttempts, failedAt: new Date() })
              .where(eq(outboxEvents.id, row.id));
          }
        }
      });
    } catch (err) {
      // C-02: Catch DB errors so the setInterval callback never produces an
      // unhandled rejection that would crash the Node process.
      this.log.error(err, 'outbox relay: flush error');
    } finally {
      this.running = false;
    }
  }
}
