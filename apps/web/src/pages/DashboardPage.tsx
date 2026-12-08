import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/auth.store';
import { useAccounts } from '../hooks/useAccounts';
import { useTransactions } from '../hooks/useTransactions';
import { PageLoader } from '../components/LoadingSpinner';
import { EmptyState } from '../components/EmptyState';
import type { Account, Transaction } from '../types';

function maskAccountNumber(accountNumber: string): string {
  const parts = accountNumber.split('-');
  const last = parts[parts.length - 1];
  return `•••• ${last ?? '????'}`;
}

function formatAmount(value: string): string {
  const num = parseFloat(value);
  return isNaN(num) ? '0.00' : num.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const accountTypeLabel: Record<Account['type'], string> = {
  CHEQUE: 'Cheque Account',
  SAVINGS: 'Savings Account',
  CREDIT: 'Credit Account',
};

function AccountCard({ account }: { readonly account: Account }) {
  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
            {accountTypeLabel[account.type]}
          </p>
          <p className="mt-1 text-sm text-gray-600">{maskAccountNumber(account.accountNumber)}</p>
        </div>
        <span
          className={`text-xs px-2 py-0.5 rounded-full font-medium ${
            account.status === 'ACTIVE'
              ? 'bg-green-100 text-green-700'
              : 'bg-red-100 text-red-700'
          }`}
        >
          {account.status}
        </span>
      </div>
      <p className="mt-4 text-2xl font-bold text-gray-900">
        {account.currency} {formatAmount(account.balance)}
      </p>
    </div>
  );
}

function TransactionRow({ tx }: { readonly tx: Transaction }) {
  const isDebit = tx.type === 'DEBIT';
  const isCredit = tx.type === 'CREDIT';
  return (
    <tr className="hover:bg-gray-50">
      <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">
        {new Date(tx.date).toLocaleDateString('en-ZA', { day: '2-digit', month: 'short' })}
      </td>
      <td className="px-4 py-3 text-sm text-gray-900 max-w-48 truncate">{tx.merchant}</td>
      <td className="px-4 py-3 text-sm text-gray-500">{tx.category}</td>
      <td
        className={`px-4 py-3 text-sm font-medium text-right whitespace-nowrap ${
          isDebit ? 'text-red-600' : isCredit ? 'text-green-600' : 'text-gray-700'
        }`}
      >
        {isDebit ? '−' : isCredit ? '+' : ''}
        {tx.currency} {formatAmount(tx.amount)}
      </td>
      <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap capitalize">
        {tx.type.toLowerCase()}
      </td>
    </tr>
  );
}

export function DashboardPage() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const accounts = useAccounts();
  const transactions = useTransactions({ limit: 10 });

  const recentTxs = transactions.data?.pages[0]?.data ?? [];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Welcome back, {user?.name ?? 'Customer'}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Here&apos;s a summary of your accounts and recent activity.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void navigate('/transactions')}
          className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          Dispute a Transaction
        </button>
      </div>

      {/* Accounts */}
      <section>
        <h2 className="text-base font-semibold text-gray-900 mb-4">My Accounts</h2>
        {accounts.isLoading && <PageLoader />}
        {accounts.isError && (
          <p className="text-sm text-red-600">Failed to load accounts. Please refresh.</p>
        )}
        {accounts.data && accounts.data.length === 0 && (
          <EmptyState title="No accounts found" description="Your accounts will appear here." />
        )}
        {accounts.data && accounts.data.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {accounts.data.map((account) => (
              <AccountCard key={account.id} account={account} />
            ))}
          </div>
        )}
      </section>

      {/* Recent transactions */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-gray-900">Recent Transactions</h2>
          <Link to="/transactions" className="text-sm font-medium text-indigo-600 hover:underline">
            View all
          </Link>
        </div>

        {transactions.isLoading && <PageLoader />}
        {transactions.isError && (
          <p className="text-sm text-red-600">Failed to load transactions. Please refresh.</p>
        )}
        {!transactions.isLoading && recentTxs.length === 0 && (
          <EmptyState title="No transactions yet" description="Your transaction history will appear here." />
        )}
        {recentTxs.length > 0 && (
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-100">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Date</th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Merchant</th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Category</th>
                    <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wide text-gray-500">Amount</th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Type</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {recentTxs.map((tx) => (
                    <TransactionRow key={tx.id} tx={tx} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
