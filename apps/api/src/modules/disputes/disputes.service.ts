import { and, eq, inArray, desc, lt, asc, sql } from 'drizzle-orm';
import {
  disputes,
  disputeHistory,
  transactions,
  accounts,
  notifications,
  outboxEvents,
} from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import type { Redis } from 'ioredis';
import { AppError } from '../../shared/errors.js';
import { assertValidTransition } from './disputes.state-machine.js';
import type {
  CreateDispute,
  DisputeResponse,
  DisputeHistoryItem,
  DisputeDetailResponse,
  DisputeListQuery,
  DisputeListResponse,
  UpdateDisputeStatus,
  RequestMoreInfo,
} from './disputes.schema.js';
import type { Role } from '../../shared/types.js';

const ACTIVE_DISPUTE_STATUSES = ['PENDING', 'UNDER_REVIEW', 'MORE_INFO_REQUESTED'] as const;

function toDisputeResponse(row: {
  id: string;
  transactionId: string;
  userId: string;
  assignedTo: string | null;
  reason: string;
  status: string;
  description: string;
  agentNote: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}): DisputeResponse {
  return {
    id: row.id,
    transactionId: row.transactionId,
    customerId: row.userId,
    agentId: row.assignedTo ?? null,
    status: row.status as DisputeResponse['status'],
    reason: row.reason as DisputeResponse['reason'],
    description: row.description,
    agentNote: row.agentNote ?? null,
    createdAt:
      row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    updatedAt:
      row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
  };
}

function toHistoryItem(row: {
  id: string;
  disputeId: string;
  fromStatus: string;
  toStatus: string;
  note: string | null;
  actorId: string;
  timestamp: Date | string;
}): DisputeHistoryItem {
  return {
    id: row.id,
    disputeId: row.disputeId,
    fromStatus: row.fromStatus as DisputeHistoryItem['fromStatus'],
    toStatus: row.toStatus as DisputeHistoryItem['toStatus'],
    comment: row.note ?? null,
    changedById: row.actorId,
    createdAt:
      row.timestamp instanceof Date ? row.timestamp.toISOString() : String(row.timestamp),
  };
}

export class DisputesService {
  constructor(
    private readonly db: Db,
    private readonly redis: Redis,
  ) {}

  // ── Private helpers ─────────────────────────────────────────────────────────

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async enqueueNotification(
    tx: any,
    userId: string,
    disputeId: string,
    title: string,
    body: string,
  ): Promise<void> {
    const [notification] = await tx
      .insert(notifications)
      .values({ userId, title, body, disputeId })
      .returning();

    if (notification) {
      await tx.insert(outboxEvents).values({
        eventType: 'NOTIFICATION_PUSH',
        payload: {
          userId,
          notification: {
            id: notification.id,
            title: notification.title,
            body: notification.body,
            disputeId: notification.disputeId ?? null,
            createdAt:
              notification.createdAt instanceof Date
                ? notification.createdAt.toISOString()
                : String(notification.createdAt),
          },
        },
      });
    }
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  async create(userId: string, dto: CreateDispute): Promise<DisputeResponse> {
    // Verify transaction exists and belongs to this user (via account ownership)
    const [txRow] = await this.db
      .select({ id: transactions.id })
      .from(transactions)
      .innerJoin(accounts, eq(transactions.accountId, accounts.id))
      .where(
        and(eq(transactions.id, dto.transactionId), eq(accounts.userId, userId)),
      )
      .limit(1);

    if (!txRow) {
      throw new AppError(
        404,
        'TRANSACTION_NOT_FOUND',
        'Transaction not found or does not belong to you',
      );
    }

    // Enforce one active dispute per transaction
    const [existingDispute] = await this.db
      .select({ id: disputes.id })
      .from(disputes)
      .where(
        and(
          eq(disputes.transactionId, dto.transactionId),
          inArray(disputes.status, [...ACTIVE_DISPUTE_STATUSES]),
        ),
      )
      .limit(1);

    if (existingDispute) {
      throw new AppError(
        409,
        'DISPUTE_EXISTS',
        'An active dispute already exists for this transaction',
      );
    }

    // Insert dispute + history + outbox notification atomically
    const newDispute = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(disputes)
        .values({
          transactionId: dto.transactionId,
          userId,
          reason: dto.reason,
          description: dto.description,
          status: 'PENDING',
        })
        .returning();

      if (!created) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to create dispute');
      }

      await tx.insert(disputeHistory).values({
        disputeId: created.id,
        actorId: userId,
        fromStatus: 'PENDING',
        toStatus: 'PENDING',
        note: 'Dispute created',
      });

      await this.enqueueNotification(
        tx,
        userId,
        created.id,
        'Dispute submitted',
        'Your dispute has been submitted and is pending review.',
      );

      return created;
    });

    return toDisputeResponse(newDispute);
  }

  async list(userId: string, role: Role, query: DisputeListQuery): Promise<DisputeListResponse> {
    const { status, cursor, limit, page } = query;

    if (role === 'CUSTOMER') {
      // Cursor-based pagination scoped to this customer
      const baseConditions = [eq(disputes.userId, userId)];
      if (status) baseConditions.push(eq(disputes.status, status));

      // Resolve cursor row's createdAt for stable pagination
      if (cursor) {
        const [cursorRow] = await this.db
          .select({ id: disputes.id, createdAt: disputes.createdAt })
          .from(disputes)
          .where(and(eq(disputes.id, cursor), eq(disputes.userId, userId)))
          .limit(1);

        if (cursorRow) {
          baseConditions.push(
            lt(disputes.createdAt, cursorRow.createdAt),
          );
        }
      }

      const rows = await this.db
        .select()
        .from(disputes)
        .where(and(...baseConditions))
        .orderBy(desc(disputes.createdAt), desc(disputes.id))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const data = hasMore ? rows.slice(0, limit) : rows;
      const nextCursor = hasMore ? (data.at(-1)?.id ?? null) : null;

      return {
        data: data.map(toDisputeResponse),
        nextCursor,
        hasMore,
      };
    }

    // AGENT / ADMIN — offset-based pagination across all disputes
    const conditions = status ? [eq(disputes.status, status)] : [];

    const [countResult] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(disputes)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .limit(1);

    const total = countResult?.count ?? 0;
    const offset = (page - 1) * limit;

    const rows = await this.db
      .select()
      .from(disputes)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(disputes.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      data: rows.map(toDisputeResponse),
      total,
      page,
    };
  }

  async getById(
    userId: string,
    role: Role,
    disputeId: string,
  ): Promise<DisputeDetailResponse> {
    // Build the access condition
    const conditions =
      role === 'CUSTOMER'
        ? and(eq(disputes.id, disputeId), eq(disputes.userId, userId))
        : eq(disputes.id, disputeId);

    const [dispute] = await this.db
      .select()
      .from(disputes)
      .where(conditions)
      .limit(1);

    if (!dispute) {
      throw new AppError(404, 'DISPUTE_NOT_FOUND', 'Dispute not found');
    }

    const historyRows = await this.db
      .select()
      .from(disputeHistory)
      .where(eq(disputeHistory.disputeId, disputeId))
      .orderBy(asc(disputeHistory.timestamp));

    return {
      dispute: toDisputeResponse(dispute),
      history: historyRows.map(toHistoryItem),
    };
  }

  async updateStatus(
    actorId: string,
    actorRole: Role,
    disputeId: string,
    dto: UpdateDisputeStatus,
  ): Promise<DisputeResponse> {
    const [dispute] = await this.db
      .select()
      .from(disputes)
      .where(eq(disputes.id, disputeId))
      .limit(1);

    if (!dispute) {
      throw new AppError(404, 'DISPUTE_NOT_FOUND', 'Dispute not found');
    }

    assertValidTransition(
      dispute.status as Parameters<typeof assertValidTransition>[0],
      dto.status as Parameters<typeof assertValidTransition>[1],
      actorRole,
    );

    const setValues: {
      status: typeof dispute.status;
      agentNote?: string | null;
    } = {
      status: dto.status as typeof dispute.status,
    };

    if (dto.comment !== undefined) {
      setValues.agentNote = dto.comment;
    }

    // Update dispute + history + outbox notification atomically
    const updated = await this.db.transaction(async (tx) => {
      const [result] = await tx
        .update(disputes)
        .set(setValues)
        .where(eq(disputes.id, disputeId))
        .returning();

      if (!result) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to update dispute');
      }

      await tx.insert(disputeHistory).values({
        disputeId,
        actorId,
        fromStatus: dispute.status,
        toStatus: dto.status as typeof dispute.status,
        note: dto.comment ?? null,
      });

      if (dto.status === 'RESOLVED' || dto.status === 'REJECTED') {
        const title = dto.status === 'RESOLVED' ? 'Dispute resolved' : 'Dispute rejected';
        const body =
          dto.status === 'RESOLVED'
            ? 'Your dispute has been resolved in your favour.'
            : `Your dispute has been rejected.${dto.comment ? ` Note: ${dto.comment}` : ''}`;
        await this.enqueueNotification(tx, dispute.userId, disputeId, title, body);
      }

      return result;
    });

    return toDisputeResponse(updated);
  }

  async requestMoreInfo(
    actorId: string,
    actorRole: Role,
    disputeId: string,
    dto: RequestMoreInfo,
  ): Promise<DisputeResponse> {
    const [dispute] = await this.db
      .select()
      .from(disputes)
      .where(eq(disputes.id, disputeId))
      .limit(1);

    if (!dispute) {
      throw new AppError(404, 'DISPUTE_NOT_FOUND', 'Dispute not found');
    }

    assertValidTransition(dispute.status as 'UNDER_REVIEW', 'MORE_INFO_REQUESTED', actorRole);

    const updated = await this.db.transaction(async (tx) => {
      const [result] = await tx
        .update(disputes)
        .set({
          status: 'MORE_INFO_REQUESTED',
          agentNote: dto.message,
        })
        .where(eq(disputes.id, disputeId))
        .returning();

      if (!result) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to update dispute');
      }

      await tx.insert(disputeHistory).values({
        disputeId,
        actorId,
        fromStatus: 'UNDER_REVIEW',
        toStatus: 'MORE_INFO_REQUESTED',
        note: dto.message,
      });

      await this.enqueueNotification(
        tx,
        dispute.userId,
        disputeId,
        'More information requested',
        `The agent has requested additional information: ${dto.message}`,
      );

      return result;
    });

    return toDisputeResponse(updated);
  }

  async assignToAgent(
    agentId: string,
    agentRole: Role,
    disputeId: string,
  ): Promise<DisputeResponse> {
    const [dispute] = await this.db
      .select()
      .from(disputes)
      .where(eq(disputes.id, disputeId))
      .limit(1);

    if (!dispute) {
      throw new AppError(404, 'DISPUTE_NOT_FOUND', 'Dispute not found');
    }

    assertValidTransition(dispute.status as 'PENDING', 'UNDER_REVIEW', agentRole);

    const updated = await this.db.transaction(async (tx) => {
      const [result] = await tx
        .update(disputes)
        .set({
          status: 'UNDER_REVIEW',
          assignedTo: agentId,
        })
        .where(eq(disputes.id, disputeId))
        .returning();

      if (!result) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to assign dispute');
      }

      await tx.insert(disputeHistory).values({
        disputeId,
        actorId: agentId,
        fromStatus: 'PENDING',
        toStatus: 'UNDER_REVIEW',
        note: 'Assigned by agent',
      });

      return result;
    });

    return toDisputeResponse(updated);
  }
}
