import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDisputes } from '../hooks/useDisputes';
import { Badge } from '../components/Badge';
import { PageLoader } from '../components/LoadingSpinner';
import { EmptyState } from '../components/EmptyState';
import type { Dispute, DisputeStatus } from '../types';

const statusOptions: Array<{ label: string; value: DisputeStatus | '' }> = [
  { label: 'All statuses', value: '' },
  { label: 'Pending', value: 'PENDING' },
  { label: 'Under Review', value: 'UNDER_REVIEW' },
  { label: 'More Info Needed', value: 'MORE_INFO_REQUESTED' },
  { label: 'Resolved', value: 'RESOLVED' },
  { label: 'Rejected', value: 'REJECTED' },
  { label: 'Cancelled', value: 'CANCELLED' },
];

const reasonLabels: Record<string, string> = {
  UNAUTHORISED_TRANSACTION: 'Unauthorised Transaction',
  DUPLICATE_CHARGE: 'Duplicate Charge',
  INCORRECT_AMOUNT: 'Incorrect Amount',
  MERCHANT_NOT_RECOGNISED: 'Merchant Not Recognised',
  SERVICE_NOT_RECEIVED: 'Service Not Received',
  OTHER: 'Other',
};

function DisputeRow({ dispute }: { readonly dispute: Dispute }) {
  const navigate = useNavigate();
  const shortId = dispute.id.substring(0, 8).toUpperCase();
  return (
    <tr
      className="hover:bg-gray-50 cursor-pointer transition-colors"
      onClick={() => void navigate(`/disputes/${dispute.id}`)}
    >
      <td className="px-4 py-3">
        <span className="font-mono text-xs text-gray-500">#{shortId}</span>
      </td>
      <td className="px-4 py-3 text-sm text-gray-700">
        {reasonLabels[dispute.reason] ?? dispute.reason}
      </td>
      <td className="px-4 py-3 text-sm text-gray-500 max-w-xs">
        <p className="truncate">{dispute.description}</p>
      </td>
      <td className="px-4 py-3">
        <Badge status={dispute.status} />
      </td>
      <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">
        {new Date(dispute.createdAt).toLocaleDateString('en-ZA', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })}
      </td>
      <td className="px-4 py-3 text-right">
        <Link
          to={`/disputes/${dispute.id}`}
          className="text-sm font-medium text-indigo-600 hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          View →
        </Link>
      </td>
    </tr>
  );
}

export function DisputesPage() {
  const [statusFilter, setStatusFilter] = useState<DisputeStatus | ''>('');
  const [page, setPage] = useState(1);

  const { data, isLoading, isError } = useDisputes({
    ...(statusFilter ? { status: statusFilter } : {}),
    page,
    limit: 10,
  });

  const disputes = data?.data ?? [];
  const totalPages = data?.totalPages ?? 1;

  const handleStatusChange = (value: DisputeStatus | '') => {
    setStatusFilter(value);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h1 className="text-2xl font-bold text-gray-900">My Disputes</h1>
        <Link
          to="/transactions"
          className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          + Raise New Dispute
        </Link>
      </div>

      {/* Filter */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
        <div className="flex items-center gap-3">
          <label
            htmlFor="statusFilter"
            className="text-sm font-medium text-gray-700 whitespace-nowrap"
          >
            Filter by status:
          </label>
          <select
            id="statusFilter"
            value={statusFilter}
            onChange={(e) => handleStatusChange(e.target.value as DisputeStatus | '')}
            className="rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            {statusOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isLoading && <PageLoader />}
      {isError && (
        <p className="text-sm text-red-600">Failed to load disputes. Please refresh.</p>
      )}
      {!isLoading && disputes.length === 0 && (
        <EmptyState
          title="No disputes found"
          description={
            statusFilter
              ? 'No disputes match the selected status.'
              : 'You have not raised any disputes yet.'
          }
          action={
            <Link
              to="/transactions"
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Browse Transactions
            </Link>
          }
        />
      )}

      {disputes.length > 0 && (
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-100">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                    ID
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                    Reason
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                    Description
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                    Status
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                    Opened
                  </th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {disputes.map((d) => (
                  <DisputeRow key={d.id} dispute={d} />
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100">
              <p className="text-sm text-gray-500">
                Page {page} of {totalPages}
                {data && <span> &middot; {data.total} total</span>}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="rounded border border-gray-300 px-3 py-1 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="rounded border border-gray-300 px-3 py-1 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
