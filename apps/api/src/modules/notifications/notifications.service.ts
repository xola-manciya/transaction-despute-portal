import { eq, desc, and, sql } from 'drizzle-orm';
import { notifications, outboxEvents } from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import type { Redis } from 'ioredis';
import { AppError } from '../../shared/errors.js';
import type { Notification, NotificationListResponse } from './notifications.schema.js';

export class NotificationsService {
  constructor(
    private readonly db: Db,
    private readonly _redis: Redis,
  ) {}

  async create(
    userId: string,
    _type: string,
    title: string,
    message: string,
    metadata?: { disputeId?: string },
  ): Promise<Notification> {
    const [notification] = await this.db
      .insert(notifications)
      .values({
        userId,
        title,
        body: message,
        disputeId: metadata?.disputeId ?? null,
      })
      .returning();

    if (!notification) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to create notification');
    }

    const createdAt =
      notification.createdAt instanceof Date
        ? notification.createdAt.toISOString()
        : String(notification.createdAt);

    // Route through the outbox so a Redis failure after DB insert does not
    // silently drop the SSE push — the relay will retry until Redis is available.
    await this.db.insert(outboxEvents).values({
      eventType: 'notification_created',
      payload: {
        userId,
        notification: {
          id: notification.id,
          title: notification.title,
          body: notification.body,
          disputeId: notification.disputeId ?? null,
          createdAt,
        },
      },
    });

    return {
      id: notification.id,
      userId: notification.userId,
      disputeId: notification.disputeId ?? null,
      title: notification.title,
      body: notification.body,
      read: notification.read,
      createdAt,
    };
  }

  async list(userId: string): Promise<NotificationListResponse> {
    // M-07: Cap the query so long-lived accounts cannot return unbounded rows
    const rows = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(100);

    const unreadCount = await this.getUnreadCount(userId);

    return {
      data: rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        disputeId: r.disputeId ?? null,
        title: r.title,
        body: r.body,
        read: r.read,
        createdAt:
          r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
      })),
      unreadCount,
    };
  }

  async markRead(userId: string, notificationId: string): Promise<void> {
    const result = await this.db
      .update(notifications)
      .set({ read: true })
      .where(
        and(eq(notifications.id, notificationId), eq(notifications.userId, userId)),
      )
      .returning({ id: notifications.id });

    if (result.length === 0) {
      throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
    }
  }

  async markAllRead(userId: string): Promise<void> {
    await this.db
      .update(notifications)
      .set({ read: true })
      .where(eq(notifications.userId, userId));
  }

  async getUnreadCount(userId: string): Promise<number> {
    const [result] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.read, false)));

    return result?.count ?? 0;
  }
}
