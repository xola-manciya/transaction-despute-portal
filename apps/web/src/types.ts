// Shared TypeScript types for the web app

export type Role = 'CUSTOMER' | 'AGENT' | 'ADMIN';
export type AccountType = 'CHEQUE' | 'SAVINGS' | 'CREDIT';
export type AccountStatus = 'ACTIVE' | 'FROZEN';
export type TransactionType = 'DEBIT' | 'CREDIT' | 'TRANSFER';
export type DisputeStatus =
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'MORE_INFO_REQUESTED'
  | 'RESOLVED'
  | 'REJECTED'
  | 'CANCELLED';
export type DisputeReason =
  | 'UNAUTHORISED_TRANSACTION'
  | 'DUPLICATE_CHARGE'
  | 'INCORRECT_AMOUNT'
  | 'MERCHANT_NOT_RECOGNISED'
  | 'SERVICE_NOT_RECEIVED'
  | 'OTHER';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface Account {
  id: string;
  userId: string;
  accountNumber: string;
  balance: string;
  currency: string;
  type: AccountType;
  status: AccountStatus;
  createdAt: string;
}

export interface AccountDetail extends Account {
  recentTransactions: Transaction[];
}

export interface Transaction {
  id: string;
  accountId: string;
  amount: string;
  currency: string;
  merchant: string;
  category: string;
  type: TransactionType;
  reference: string;
  date: string;
  description: string | null;
  createdAt: string;
  hasActiveDispute?: boolean;
  dispute?: {
    id: string;
    status: DisputeStatus;
  };
}

export interface Dispute {
  id: string;
  transactionId: string;
  userId: string;
  assignedTo: string | null;
  reason: DisputeReason;
  status: DisputeStatus;
  description: string;
  agentNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DisputeHistoryEntry {
  id: string;
  disputeId: string;
  actor: {
    userId: string;
    name: string;
    role: string;
  };
  fromStatus: DisputeStatus;
  toStatus: DisputeStatus;
  note: string | null;
  timestamp: string;
}

export interface DisputeDocument {
  id: string;
  filename: string;
  contentType: string;
  mimeType?: string;
  sizeBytes: number;
  uploadedById: string;
  uploadedAt?: string;
  createdAt: string;
  url: string;
}

export interface DisputeDetailResponse {
  dispute: Dispute;
  history: DisputeHistoryEntry[];
  documents: DisputeDocument[];
}

export interface Notification {
  id: string;
  userId: string;
  disputeId: string | null;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface CursorPage<T> {
  data: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface OffsetPage<T> {
  data: T[];
  total: number;
  page: number;
  totalPages: number;
}

export interface NotificationsResponse extends OffsetPage<Notification> {
  unreadCount: number;
}

export interface CreateDisputeInput {
  transactionId: string;
  reason: DisputeReason;
  description: string;
}
