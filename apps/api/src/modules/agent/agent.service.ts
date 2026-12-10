import { and, eq, inArray, asc, sql } from 'drizzle-orm';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { S3Client } from '@aws-sdk/client-s3';
import {
  disputes,
  disputeHistory,
  disputeDocuments,
  users,
  transactions,
} from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import { AppError } from '../../shared/errors.js';
import { config } from '../../shared/config.js';
import type {
  AgentQueueItem,
  AgentQueueQuery,
  AgentQueueResponse,
  AgentDisputeDetail,
} from './agent.schema.js';
import type { Role } from '../../shared/types.js';

const OPEN_STATUSES = ['PENDING', 'UNDER_REVIEW', 'MORE_INFO_REQUESTED'] as const;
const PRESIGNED_URL_EXPIRY = 3600; // 1 hour

export class AgentService {
  constructor(
    private readonly db: Db,
    private readonly s3: S3Client,
  ) {}

  private async getPresignedUrl(key: string): Promise<string> {
    const command = new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key });
    return getSignedUrl(this.s3, command, { expiresIn: PRESIGNED_URL_EXPIRY });
  }

  async getQueue(
    agentId: string,
    role: Role,
    query: AgentQueueQuery,
  ): Promise<AgentQueueResponse> {
    const { status, assignedToMe, page, limit } = query;

    // Build filters
    const conditions = [inArray(disputes.status, [...OPEN_STATUSES])];

    if (status) {
      conditions.push(eq(disputes.status, status));
    }

    if (role === 'AGENT' && assignedToMe) {
      conditions.push(eq(disputes.assignedTo, agentId));
    }

    // Count total matching rows
    const [countResult] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(disputes)
      .where(and(...conditions))
      .limit(1);

    const total = countResult?.count ?? 0;
    const offset = (page - 1) * limit;

    // Fetch the page, joining users (customer) and transactions
    const rows = await this.db
      .select({
        disputeId: disputes.id,
        status: disputes.status,
        reason: disputes.reason,
        createdAt: disputes.createdAt,
        assignedTo: disputes.assignedTo,
        // M-02: Mask both name and email in the queue listing — PII should not
        // be visible until the dispute is assigned to a specific agent.
        customerName: sql<string>`regexp_replace(${users.name}, '(.).*', '\\1***')`,
        customerEmail: sql<string>`regexp_replace(${users.email}, '(.).*@', '\\1***@')`,
        transactionAmount: transactions.amount,
        transactionMerchant: transactions.merchant,
      })
      .from(disputes)
      .innerJoin(users, eq(disputes.userId, users.id))
      .innerJoin(transactions, eq(disputes.transactionId, transactions.id))
      .where(and(...conditions))
      .orderBy(asc(disputes.createdAt)) // oldest first = work queue order
      .limit(limit)
      .offset(offset);

    // Resolve assigned agent names where applicable
    const assignedAgentIds = [...new Set(rows.map((r) => r.assignedTo).filter(Boolean) as string[])];
    const agentMap = new Map<string, string>();

    if (assignedAgentIds.length > 0) {
      const agentRows = await this.db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, assignedAgentIds));

      for (const a of agentRows) {
        agentMap.set(a.id, a.name);
      }
    }

    const now = Date.now();
    const data: AgentQueueItem[] = rows.map((r) => {
      const createdAt = r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt);
      const daysOpen = Math.floor((now - createdAt.getTime()) / (1000 * 60 * 60 * 24));

      return {
        disputeId: r.disputeId,
        customer: { name: r.customerName, email: r.customerEmail },
        transaction: { amount: String(r.transactionAmount), merchant: r.transactionMerchant },
        reason: r.reason as AgentQueueItem['reason'],
        status: r.status as AgentQueueItem['status'],
        daysOpen,
        assignedAgent: r.assignedTo
          ? { userId: r.assignedTo, name: agentMap.get(r.assignedTo) ?? 'Unknown' }
          : null,
        createdAt: createdAt.toISOString(),
      };
    });

    return { data, total, page, limit };
  }

  async getDisputeDetail(
    agentId: string,
    role: Role,
    disputeId: string,
  ): Promise<AgentDisputeDetail> {
    // Fetch dispute
    const [dispute] = await this.db
      .select()
      .from(disputes)
      .where(eq(disputes.id, disputeId))
      .limit(1);

    if (!dispute) {
      throw new AppError(404, 'DISPUTE_NOT_FOUND', 'Dispute not found');
    }

    // Only the assigned agent or an ADMIN may access the full dispute detail with PII
    if (role !== 'ADMIN' && dispute.assignedTo !== agentId) {
      throw new AppError(403, 'FORBIDDEN', 'You are not assigned to this dispute');
    }

    // Fetch history
    const historyRows = await this.db
      .select()
      .from(disputeHistory)
      .where(eq(disputeHistory.disputeId, disputeId))
      .orderBy(asc(disputeHistory.timestamp));

    // Fetch documents with presigned URLs
    const docRows = await this.db
      .select()
      .from(disputeDocuments)
      .where(eq(disputeDocuments.disputeId, disputeId));

    const documents = await Promise.all(
      docRows.map(async (doc) => ({
        id: doc.id,
        disputeId: doc.disputeId,
        filename: doc.filename,
        contentType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        uploadedById: doc.uploadedBy,
        createdAt:
          doc.uploadedAt instanceof Date
            ? doc.uploadedAt.toISOString()
            : String(doc.uploadedAt),
        url: await this.getPresignedUrl(doc.storagePath),
      })),
    );

    // Fetch transaction (via join with account for context)
    const [txRow] = await this.db
      .select({
        id: transactions.id,
        amount: transactions.amount,
        currency: transactions.currency,
        merchant: transactions.merchant,
        category: transactions.category,
        type: transactions.type,
        reference: transactions.reference,
        date: transactions.date,
        accountId: transactions.accountId,
      })
      .from(transactions)
      .where(eq(transactions.id, dispute.transactionId))
      .limit(1);

    if (!txRow) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Related transaction not found');
    }

    // Fetch customer info
    const [customerRow] = await this.db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, dispute.userId))
      .limit(1);

    if (!customerRow) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Related customer not found');
    }

    return {
      id: dispute.id,
      transactionId: dispute.transactionId,
      customerId: dispute.userId,
      agentId: dispute.assignedTo ?? null,
      status: dispute.status as AgentDisputeDetail['status'],
      reason: dispute.reason as AgentDisputeDetail['reason'],
      description: dispute.description,
      agentNote: dispute.agentNote ?? null,
      createdAt:
        dispute.createdAt instanceof Date
          ? dispute.createdAt.toISOString()
          : String(dispute.createdAt),
      updatedAt:
        dispute.updatedAt instanceof Date
          ? dispute.updatedAt.toISOString()
          : String(dispute.updatedAt),
      history: historyRows.map((h) => ({
        id: h.id,
        disputeId: h.disputeId,
        fromStatus: h.fromStatus as AgentDisputeDetail['history'][number]['fromStatus'],
        toStatus: h.toStatus as AgentDisputeDetail['history'][number]['toStatus'],
        comment: h.note ?? null,
        changedById: h.actorId,
        createdAt:
          h.timestamp instanceof Date ? h.timestamp.toISOString() : String(h.timestamp),
      })),
      documents,
      transaction: {
        id: txRow.id,
        amount: String(txRow.amount),
        currency: txRow.currency,
        merchant: txRow.merchant,
        category: txRow.category,
        type: txRow.type,
        reference: txRow.reference,
        date: txRow.date instanceof Date ? txRow.date.toISOString() : String(txRow.date),
      },
      customer: { id: customerRow.id, name: customerRow.name, email: customerRow.email },
    };
  }
}
