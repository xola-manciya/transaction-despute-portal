import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  timestamp,
  boolean,
  integer,
  numeric,
  index,
  uniqueIndex,
  jsonb,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// ─── Enums ───────────────────────────────────────────────────────────────────

export const roleEnum = pgEnum('role', ['CUSTOMER', 'AGENT', 'ADMIN']);

export const accountStatusEnum = pgEnum('account_status', ['ACTIVE', 'FROZEN', 'CLOSED']);

export const accountTypeEnum = pgEnum('account_type', [
  'CHEQUE',
  'SAVINGS',
  'CREDIT',
]);

export const transactionTypeEnum = pgEnum('transaction_type', [
  'DEBIT',
  'CREDIT',
  'TRANSFER',
]);

export const disputeReasonEnum = pgEnum('dispute_reason', [
  'UNAUTHORISED_TRANSACTION',
  'DUPLICATE_CHARGE',
  'INCORRECT_AMOUNT',
  'MERCHANT_NOT_RECOGNISED',
  'SERVICE_NOT_RECEIVED',
  'OTHER',
]);

export const disputeStatusEnum = pgEnum('dispute_status', [
  'PENDING',
  'UNDER_REVIEW',
  'MORE_INFO_REQUESTED',
  'RESOLVED',
  'REJECTED',
  'CANCELLED',
]);

// ─── Tables ──────────────────────────────────────────────────────────────────

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 255 }).unique().notNull(),
  passwordHash: text('password_hash').notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  role: roleEnum('role').notNull().default('CUSTOMER'),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  mfaSecret: varchar('mfa_secret', { length: 64 }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow().$onUpdate(() => new Date()),
});

export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  accountNumber: varchar('account_number', { length: 30 }).unique().notNull(),
  balance: numeric('balance', { precision: 15, scale: 2 })
    .notNull()
    .default('0.00'),
  currency: varchar('currency', { length: 3 }).notNull().default('ZAR'),
  type: accountTypeEnum('type').notNull(),
  status: accountStatusEnum('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    amount: numeric('amount', { precision: 15, scale: 2 }).notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('ZAR'),
    merchant: varchar('merchant', { length: 255 }).notNull(),
    category: varchar('category', { length: 50 }).notNull(),
    type: transactionTypeEnum('type').notNull(),
    reference: varchar('reference', { length: 50 }).unique().notNull(),
    date: timestamp('date').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('transactions_account_date_idx').on(table.accountId, table.date)],
);

export const disputes = pgTable(
  'disputes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    transactionId: uuid('transaction_id')
      .notNull()
      .references(() => transactions.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    assignedTo: uuid('assigned_to').references(() => users.id),
    reason: disputeReasonEnum('reason').notNull(),
    status: disputeStatusEnum('status').notNull().default('PENDING'),
    description: text('description').notNull(),
    agentNote: text('agent_note'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    // Customer list: filter by userId, order by createdAt
    index('disputes_user_created_idx').on(table.userId, table.createdAt),
    // Active-dispute check on create: WHERE transactionId = ? AND status NOT IN (...)
    index('disputes_transaction_id_idx').on(table.transactionId),
    // Agent queue: filter by status, order by createdAt
    index('disputes_status_created_idx').on(table.status, table.createdAt),
    // Agent queue: filter by assignedTo
    index('disputes_assigned_to_idx').on(table.assignedTo),
    // V-018: Partial unique index — one active dispute per transaction at DB level
    uniqueIndex('disputes_active_transaction_uniq')
      .on(table.transactionId)
      .where(sql`status IN ('PENDING', 'UNDER_REVIEW', 'MORE_INFO_REQUESTED')`),
  ],
);

export const disputeHistory = pgTable(
  'dispute_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    disputeId: uuid('dispute_id')
      .notNull()
      .references(() => disputes.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id),
    fromStatus: disputeStatusEnum('from_status').notNull(),
    toStatus: disputeStatusEnum('to_status').notNull(),
    note: text('note'),
    timestamp: timestamp('timestamp').notNull().defaultNow(),
  },
  (table) => [index('dispute_history_dispute_time_idx').on(table.disputeId, table.timestamp)],
);

export const disputeDocuments = pgTable(
  'dispute_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    disputeId: uuid('dispute_id')
      .notNull()
      .references(() => disputes.id, { onDelete: 'cascade' }),
    filename: varchar('filename', { length: 255 }).notNull(),
    storagePath: text('storage_path').notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id),
    uploadedAt: timestamp('uploaded_at').notNull().defaultNow(),
  },
  (table) => [
    // Document list for a dispute: WHERE disputeId = ?
    index('dispute_docs_dispute_id_idx').on(table.disputeId),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    disputeId: uuid('dispute_id').references(() => disputes.id),
    title: varchar('title', { length: 255 }).notNull(),
    body: text('body').notNull(),
    read: boolean('read').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('notifications_user_read_idx').on(
      table.userId,
      table.read,
      table.createdAt,
    ),
  ],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventType: varchar('event_type', { length: 50 }).notNull(),
    payload: jsonb('payload').notNull(),
    attempts: integer('attempts').notNull().default(0),
    processedAt: timestamp('processed_at'),
    failedAt: timestamp('failed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    // Relay query: WHERE processedAt IS NULL ORDER BY createdAt
    index('outbox_unprocessed_idx').on(table.processedAt, table.createdAt),
  ],
);
