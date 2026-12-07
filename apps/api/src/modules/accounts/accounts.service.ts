import { eq, and, desc } from 'drizzle-orm';
import { AppError } from '../../shared/errors.js';
import { accounts, transactions } from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import type { AccountResponse, AccountSummaryResponse } from './accounts.schema.js';

export class AccountsService {
  constructor(private readonly db: Db) {}

  /**
   * Returns all accounts belonging to the authenticated user.
   */
  async getAccounts(userId: string): Promise<AccountResponse[]> {
    const rows = await this.db
      .select()
      .from(accounts)
      .where(eq(accounts.userId, userId))
      .orderBy(accounts.createdAt);

    return rows.map((row) => ({
      ...row,
      balance: String(row.balance),
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    }));
  }

  /**
   * Returns a single account owned by the user. Throws 404 if not found or not owned.
   */
  async getAccount(userId: string, accountId: string): Promise<AccountResponse> {
    const [row] = await this.db
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))
      .limit(1);

    if (!row) {
      throw new AppError(
        404,
        'ACCOUNT_NOT_FOUND',
        `Account ${accountId} not found or does not belong to you`,
      );
    }

    return {
      ...row,
      balance: String(row.balance),
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    };
  }

  /**
   * Returns the account with the last 5 transactions (overview card data).
   */
  async getAccountSummary(
    userId: string,
    accountId: string,
  ): Promise<AccountSummaryResponse> {
    const account = await this.getAccount(userId, accountId);

    const txRows = await this.db
      .select()
      .from(transactions)
      .where(eq(transactions.accountId, accountId))
      .orderBy(desc(transactions.date))
      .limit(5);

    const recentTransactions = txRows.map((tx) => ({
      ...tx,
      amount: String(tx.amount),
      date: tx.date instanceof Date ? tx.date.toISOString() : String(tx.date),
      description: tx.description ?? null,
    }));

    return { account, recentTransactions };
  }
}
