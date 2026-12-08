import { and, or, eq, desc, lt, lte, gte, ilike, sql, inArray } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { AppError } from '../../shared/errors.js';
import { transactions, accounts, disputes } from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import type {
  TransactionListQuery,
  TransactionListResponse,
  TransactionDetailResponse,
} from './transactions.schema.js';

/** Non-terminal dispute statuses that count as "active". */
const ACTIVE_STATUSES = ['PENDING', 'UNDER_REVIEW', 'MORE_INFO_REQUESTED'] as const;

export class TransactionsService {
  constructor(private readonly db: Db) {}

  /**
   * Returns a cursor-paginated, filtered list of transactions.
   *
   * @param scopeUserId - Restrict to accounts owned by this user.
   *                      Pass `null` for AGENT/ADMIN (no ownership filter).
   */
  async list(
    scopeUserId: string | null,
    query: TransactionListQuery,
  ): Promise<TransactionListResponse> {
    const {
      accountId,
      type,
      dateFrom,
      dateTo,
      merchant,
      amountMin,
      amountMax,
      search,
      cursor,
      limit,
    } = query;

    // ── Build WHERE conditions ──────────────────────────────────────────────
    const conditions: SQL[] = [];

    if (scopeUserId !== null) {
      conditions.push(eq(accounts.userId, scopeUserId));
    }

    if (accountId) {
      conditions.push(eq(transactions.accountId, accountId));
    }

    if (type) {
      conditions.push(eq(transactions.type, type));
    }

    if (dateFrom) {
      conditions.push(gte(transactions.date, new Date(dateFrom)));
    }

    if (dateTo) {
      conditions.push(lte(transactions.date, new Date(dateTo)));
    }

    if (merchant) {
      const escapedMerchant = merchant.replace(/[\\%_]/g, '\\$&');
      conditions.push(ilike(transactions.merchant, `%${escapedMerchant}%`));
    }

    if (amountMin !== undefined) {
      // Use sql template so Postgres handles numeric coercion correctly
      conditions.push(sql`${transactions.amount} >= ${amountMin}`);
    }

    if (amountMax !== undefined) {
      conditions.push(sql`${transactions.amount} <= ${amountMax}`);
    }

    if (search) {
      // L-05: Escape LIKE metacharacters so a search for "50%" or "a_b" is
      // treated as a literal string, not a wildcard pattern.
      const escapedSearch = search.replace(/[\\%_]/g, '\\$&');
      conditions.push(
        or(
          ilike(transactions.merchant, `%${escapedSearch}%`),
          ilike(transactions.description, `%${escapedSearch}%`),
        )!,
      );
    }

    // ── Cursor: resolve the cursor row's date for stable pagination ─────────
    if (cursor) {
      const cursorConditions: SQL[] = [eq(transactions.id, cursor)];
      if (scopeUserId !== null) {
        cursorConditions.push(eq(accounts.userId, scopeUserId));
      }

      const [cursorRow] = await this.db
        .select({ id: transactions.id, date: transactions.date })
        .from(transactions)
        .innerJoin(accounts, eq(transactions.accountId, accounts.id))
        .where(and(...cursorConditions))
        .limit(1);

      // L-02: Reject an unrecognised or un-owned cursor instead of silently
      // restarting from page 1.
      if (!cursorRow) {
        throw new AppError(400, 'INVALID_CURSOR', 'Cursor is not valid or does not belong to you');
      }

      // Return rows that are chronologically before the cursor row.
      // For rows sharing the same timestamp, use id as a stable tie-breaker.
      conditions.push(
        or(
          lt(transactions.date, cursorRow.date),
          and(eq(transactions.date, cursorRow.date), lt(transactions.id, cursor))!,
        )!,
      );
    }

    // ── Main query (fetch limit + 1 to determine hasMore) ──────────────────
    const rows = await this.db
      .select({
        id: transactions.id,
        accountId: transactions.accountId,
        amount: transactions.amount,
        currency: transactions.currency,
        merchant: transactions.merchant,
        category: transactions.category,
        type: transactions.type,
        reference: transactions.reference,
        date: transactions.date,
        description: transactions.description,
        // Correlated subquery: true if any active dispute references this transaction
        hasActiveDispute: sql<boolean>`EXISTS (
          SELECT 1 FROM disputes
          WHERE disputes.transaction_id = transactions.id
          AND disputes.status IN ('PENDING', 'UNDER_REVIEW', 'MORE_INFO_REQUESTED')
        )`,
      })
      .from(transactions)
      .innerJoin(accounts, eq(transactions.accountId, accounts.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(transactions.date), desc(transactions.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? (data[data.length - 1]?.id ?? null) : null;

    return {
      data: data.map((row) => ({
        id: row.id,
        accountId: row.accountId,
        amount: String(row.amount),
        currency: row.currency,
        merchant: row.merchant,
        category: row.category,
        type: row.type,
        reference: row.reference,
        date: row.date instanceof Date ? row.date.toISOString() : String(row.date),
        description: row.description ?? null,
        hasActiveDispute: Boolean(row.hasActiveDispute),
      })),
      nextCursor,
      hasMore,
    };
  }

  /**
   * Returns a single transaction with its active dispute summary.
   * Throws 404 if the transaction does not exist or (for CUSTOMER) is not owned by scopeUserId.
   *
   * @param scopeUserId - Restrict to accounts owned by this user.
   *                      Pass `null` for AGENT/ADMIN.
   */
  async getById(
    scopeUserId: string | null,
    transactionId: string,
  ): Promise<TransactionDetailResponse> {
    // ── Fetch transaction (with ownership check) ───────────────────────────
    const txConditions: SQL[] = [eq(transactions.id, transactionId)];
    if (scopeUserId !== null) {
      txConditions.push(eq(accounts.userId, scopeUserId));
    }

    const [row] = await this.db
      .select({
        id: transactions.id,
        accountId: transactions.accountId,
        amount: transactions.amount,
        currency: transactions.currency,
        merchant: transactions.merchant,
        category: transactions.category,
        type: transactions.type,
        reference: transactions.reference,
        date: transactions.date,
        description: transactions.description,
      })
      .from(transactions)
      .innerJoin(accounts, eq(transactions.accountId, accounts.id))
      .where(and(...txConditions))
      .limit(1);

    if (!row) {
      throw new AppError(
        404,
        'TRANSACTION_NOT_FOUND',
        `Transaction ${transactionId} not found or does not belong to you`,
      );
    }

    // ── Fetch the active dispute for this transaction (if any) ─────────────
    const [dispute] = await this.db
      .select({
        id: disputes.id,
        status: disputes.status,
        createdAt: disputes.createdAt,
      })
      .from(disputes)
      .where(
        and(
          eq(disputes.transactionId, transactionId),
          inArray(disputes.status, [...ACTIVE_STATUSES]),
        ),
      )
      .limit(1);

    return {
      id: row.id,
      accountId: row.accountId,
      amount: String(row.amount),
      currency: row.currency,
      merchant: row.merchant,
      category: row.category,
      type: row.type,
      reference: row.reference,
      date: row.date instanceof Date ? row.date.toISOString() : String(row.date),
      description: row.description ?? null,
      hasActiveDispute: dispute !== undefined,
      dispute: dispute
        ? {
            id: dispute.id,
            status: dispute.status,
            createdAt:
              dispute.createdAt instanceof Date
                ? dispute.createdAt.toISOString()
                : String(dispute.createdAt),
          }
        : null,
    };
  }
}
