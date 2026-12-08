import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { useAgentQueue } from '../../hooks/agent/useAgentQueue';
import type { DisputeStatus } from '../../types';

const STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'UNDER_REVIEW', label: 'Under Review' },
  { value: 'MORE_INFO_REQUESTED', label: 'More Info Requested' },
];

const REASON_LABELS: Record<string, string> = {
  UNAUTHORISED_TRANSACTION: 'Unauthorised Transaction',
  DUPLICATE_CHARGE: 'Duplicate Charge',
  INCORRECT_AMOUNT: 'Incorrect Amount',
  MERCHANT_NOT_RECOGNISED: 'Merchant Not Recognised',
  SERVICE_NOT_RECEIVED: 'Service Not Received',
  OTHER: 'Other',
};

function formatCurrency(amount: number) {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(amount);
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-ZA', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function AgentQueuePage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<DisputeStatus | ''>('');
  const [assignedToMe, setAssignedToMe] = useState(false);
  const [page, setPage] = useState(1);
  const limit = 20;

  const { data, isLoading, isError, error } = useAgentQueue({
    ...(status ? { status } : {}),
    assignedToMe,
    page,
    limit,
  });

  const totalPages = data ? Math.ceil(data.total / (data.limit || 20)) : 1;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Dispute Queue</h1>
        <p className="mt-1 text-sm text-slate-500">
          Active disputes requiring agent review. Auto-refreshes every 30 seconds.
        </p>
      </div>

      {/* Filter bar */}
      <div className="mb-4 flex flex-wrap items-center gap-4 rounded-lg bg-white border border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <label htmlFor="status-filter" className="text-sm font-medium text-slate-700">
            Status
          </label>
          <select
            id="status-filter"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as DisputeStatus | '');
              setPage(1);
            }}
            className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-500"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={assignedToMe}
            onChange={(e) => {
              setAssignedToMe(e.target.checked);
              setPage(1);
            }}
            className="h-4 w-4 rounded border-slate-300 text-slate-800 focus:ring-slate-500"
          />
          <span className="text-sm font-medium text-slate-700">Assigned to me</span>
        </label>

        {data && (
          <span className="ml-auto text-sm text-slate-500">
            {data.total} dispute{data.total !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      {/* Loading state */}
      {isLoading && (
        <div className="flex items-center justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-slate-800" />
        </div>
      )}

      {/* Error state */}
      {isError && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3">
          <p className="text-sm text-red-700">
            Failed to load queue:{' '}
            {(error as { message?: string })?.message ?? 'Unknown error'}
          </p>
        </div>
      )}

      {/* Table */}
      {data && !isLoading && (
        <>
          {data.data.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 rounded-lg bg-white border border-slate-200">
              <svg
                className="mb-3 h-12 w-12 text-slate-300"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                />
              </svg>
              <p className="text-sm font-medium text-slate-500">No disputes in the queue</p>
              <p className="mt-1 text-xs text-slate-400">
                {status || assignedToMe
                  ? 'Try adjusting your filters.'
                  : 'All caught up!'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="min-w-full divide-y divide-slate-200 text-left">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      ID
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Customer
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Merchant
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Amount
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Reason
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Status
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Opened
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.data.map((item) => (
                    <tr key={item.disputeId} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">
                        {item.disputeId.slice(0, 8)}…
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-sm font-medium text-slate-900">
                          {item.customer.name}
                        </p>
                        <p className="text-xs text-slate-500">{item.customer.email}</p>
                      </td>
                      <td className="px-4 py-3 text-sm text-slate-700">
                        {item.transaction.merchant}
                      </td>
                      <td className="px-4 py-3 text-sm font-medium text-slate-900 whitespace-nowrap">
                        {formatCurrency(item.transaction.amount)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {REASON_LABELS[item.reason] ?? item.reason}
                      </td>
                      <td className="px-4 py-3">
                        <Badge status={item.status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {typeof item.daysOpen === 'number'
                          ? `${item.daysOpen}d ago`
                          : formatDate(item.disputeId)}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => void navigate(`/agent/disputes/${item.disputeId}`)}
                          className="rounded bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 transition-colors"
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between">
              <p className="text-sm text-slate-500">
                Page {data.page} of {totalPages}
              </p>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Prev
                </button>
                {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
                  const pageNum = i + 1;
                  return (
                    <button
                      key={pageNum}
                      onClick={() => setPage(pageNum)}
                      className={`rounded border px-3 py-1.5 text-sm transition-colors ${
                        page === pageNum
                          ? 'border-slate-800 bg-slate-800 text-white'
                          : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
