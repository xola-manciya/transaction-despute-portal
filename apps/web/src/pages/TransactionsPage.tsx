import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useTransactions, type TransactionQuery } from '../hooks/useTransactions';
import { PageLoader, LoadingSpinner } from '../components/LoadingSpinner';
import { EmptyState } from '../components/EmptyState';
import type { Transaction, TransactionType } from '../types';

function formatAmount(value: string): string {
  const num = parseFloat(value);
  return isNaN(num) ? '0.00' : num.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function TransactionRow({ tx }: { readonly tx: Transaction }) {
  const isDebit = tx.type === 'DEBIT';
  const isCredit = tx.type === 'CREDIT';
  return (
    <tr className="hover:bg-gray-50 transition-colors">
      <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">
        {new Date(tx.date).toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: '2-digit' })}
      </td>
      <td className="px-4 py-3">
        <div className="text-sm font-medium text-gray-900 truncate max-w-48">{tx.merchant}</div>
        {tx.description && (
          <div className="text-xs text-gray-400 truncate max-w-48">{tx.description}</div>
        )}
      </td>
      <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">{tx.category}</td>
      <td
        className={`px-4 py-3 text-sm font-semibold text-right whitespace-nowrap ${
          isDebit ? 'text-red-600' : isCredit ? 'text-green-600' : 'text-gray-700'
        }`}
      >
        {isDebit ? '−' : isCredit ? '+' : ''}
        {tx.currency} {formatAmount(tx.amount)}
      </td>
      <td className="px-4 py-3">
        {tx.hasActiveDispute && (
          <span className="inline-flex items-center rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-700">
            Disputed
          </span>
        )}
      </td>
      <td className="px-4 py-3 text-right">
        <Link
          to={`/transactions/${tx.id}`}
          className="text-sm font-medium text-indigo-600 hover:underline"
        >
          View
        </Link>
      </td>
    </tr>
  );
}

const typeOptions: Array<{ label: string; value: TransactionType | '' }> = [
  { label: 'All types', value: '' },
  { label: 'Debit', value: 'DEBIT' },
  { label: 'Credit', value: 'CREDIT' },
  { label: 'Transfer', value: 'TRANSFER' },
];

export function TransactionsPage() {
  const [search, setSearch] = useState('');
  const [type, setType] = useState<TransactionType | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const debouncedSearch = useDebounce(search, 300);

  const buildQuery = useCallback((): TransactionQuery => {
    const q: TransactionQuery = { limit: 20 };
    if (type) q.type = type;
    if (debouncedSearch) q.search = debouncedSearch;
    if (dateFrom) q.dateFrom = dateFrom;
    if (dateTo) q.dateTo = dateTo;
    return q;
  }, [type, debouncedSearch, dateFrom, dateTo]);

  const { data, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useTransactions(buildQuery());

  const allTxs: Transaction[] = data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">Transactions</h1>

      {/* Filter bar */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            placeholder="Search merchant or description…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as TransactionType | '')}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            {typeOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            placeholder="From"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            placeholder="To"
          />
        </div>
      </div>

      {/* Results */}
      {isLoading && <PageLoader />}
      {isError && (
        <p className="text-sm text-red-600">Failed to load transactions. Please refresh.</p>
      )}
      {!isLoading && allTxs.length === 0 && (
        <EmptyState
          title="No transactions found"
          description="Try adjusting your filters or search term."
        />
      )}

      {allTxs.length > 0 && (
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-100">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Date</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Merchant</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Category</th>
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wide text-gray-500">Amount</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {allTxs.map((tx) => (
                  <TransactionRow key={tx.id} tx={tx} />
                ))}
              </tbody>
            </table>
          </div>

          {/* Load more */}
          {hasNextPage && (
            <div className="flex justify-center px-4 py-4 border-t border-gray-100">
              <button
                type="button"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
                className="inline-flex items-center gap-2 rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                {isFetchingNextPage ? (
                  <>
                    <LoadingSpinner size="sm" />
                    Loading…
                  </>
                ) : (
                  'Load more'
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
