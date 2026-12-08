import { useNavigate } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { useAgentQueue } from '../../hooks/agent/useAgentQueue';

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

interface StatCardProps {
  title: string;
  value: string | number;
  description?: string;
  accent?: 'default' | 'green' | 'orange' | 'blue';
}

function StatCard({ title, value, description, accent = 'default' }: StatCardProps) {
  const accentStyles: Record<string, string> = {
    default: 'bg-slate-800 text-white',
    green: 'bg-green-600 text-white',
    orange: 'bg-orange-500 text-white',
    blue: 'bg-blue-600 text-white',
  };
  const style = accentStyles[accent] ?? accentStyles['default'];

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className={`px-5 py-4 ${style}`}>
        <p className="text-xs font-semibold uppercase tracking-wide opacity-80">{title}</p>
        <p className="mt-1 text-3xl font-bold">{value}</p>
      </div>
      {description && (
        <div className="px-5 py-2.5">
          <p className="text-xs text-slate-500">{description}</p>
        </div>
      )}
    </div>
  );
}

export function AdminDashboardPage() {
  const navigate = useNavigate();

  // Fetch all open disputes (no filters, high limit for recent activity)
  const { data, isLoading, isError, error } = useAgentQueue({ limit: 100 });

  const openDisputes = data?.data ?? [];
  const totalOpen = data?.total ?? 0;

  // Breakdown by status
  const pendingCount = openDisputes.filter((d) => d.status === 'PENDING').length;
  const underReviewCount = openDisputes.filter((d) => d.status === 'UNDER_REVIEW').length;
  const moreInfoCount = openDisputes.filter((d) => d.status === 'MORE_INFO_REQUESTED').length;

  // Recent activity — last 20 by order returned
  const recentActivity = openDisputes.slice(0, 20);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Admin Dashboard</h1>
        <p className="mt-1 text-sm text-slate-500">
          Overview of all open disputes and recent activity.
        </p>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="flex items-center justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-slate-800" />
        </div>
      )}

      {/* Error */}
      {isError && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 mb-6">
          <p className="text-sm text-red-700">
            Failed to load data:{' '}
            {(error as { message?: string })?.message ?? 'Unknown error'}
          </p>
        </div>
      )}

      {data && (
        <>
          {/* Stat cards */}
          <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              title="Total Open Disputes"
              value={totalOpen}
              description="Pending + Under Review + More Info"
              accent="default"
            />
            <StatCard
              title="Pending Review"
              value={pendingCount}
              description="Unassigned, awaiting an agent"
              accent="orange"
            />
            <StatCard
              title="Under Review"
              value={underReviewCount + moreInfoCount}
              description={`${underReviewCount} reviewing · ${moreInfoCount} awaiting info`}
              accent="blue"
            />
            <StatCard
              title="Avg Resolution Time"
              value="N/A"
              description="Requires historical closed data"
              accent="green"
            />
          </div>

          {/* Status breakdown bar */}
          {totalOpen > 0 && (
            <div className="mb-8 rounded-lg border border-slate-200 bg-white px-5 py-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-700">Status Breakdown</h2>
              <div className="flex gap-4 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="inline-block h-3 w-3 rounded-full bg-yellow-400" />
                  <span className="text-sm text-slate-600">
                    Pending: <strong>{pendingCount}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-block h-3 w-3 rounded-full bg-blue-500" />
                  <span className="text-sm text-slate-600">
                    Under Review: <strong>{underReviewCount}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-block h-3 w-3 rounded-full bg-orange-400" />
                  <span className="text-sm text-slate-600">
                    More Info Needed: <strong>{moreInfoCount}</strong>
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Recent activity table */}
          <div>
            <h2 className="mb-3 text-base font-semibold text-slate-900">Recent Activity</h2>
            {recentActivity.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-white py-16">
                <p className="text-sm text-slate-500">No open disputes at this time.</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="min-w-full divide-y divide-slate-200 text-left">
                  <thead className="bg-slate-50">
                    <tr>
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
                        Status
                      </th>
                      <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Assigned Agent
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
                    {recentActivity.map((item) => (
                      <tr key={item.disputeId} className="hover:bg-slate-50 transition-colors">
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
                        <td className="px-4 py-3">
                          <Badge status={item.status} />
                        </td>
                        <td className="px-4 py-3 text-sm text-slate-600">
                          {item.assignedAgent ? (
                            <span>{item.assignedAgent.name}</span>
                          ) : (
                            <span className="text-slate-400 italic">Unassigned</span>
                          )}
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
          </div>
        </>
      )}
    </div>
  );
}
