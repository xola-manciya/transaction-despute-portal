import type { DisputeStatus } from '../types';

interface BadgeProps {
  status: DisputeStatus;
}

const statusConfig: Record<DisputeStatus, { label: string; classes: string }> = {
  PENDING: { label: 'Pending', classes: 'bg-yellow-100 text-yellow-800' },
  UNDER_REVIEW: { label: 'Under Review', classes: 'bg-blue-100 text-blue-800' },
  MORE_INFO_REQUESTED: { label: 'More Info Needed', classes: 'bg-orange-100 text-orange-800' },
  RESOLVED: { label: 'Resolved', classes: 'bg-green-100 text-green-800' },
  REJECTED: { label: 'Rejected', classes: 'bg-red-100 text-red-800' },
  CANCELLED: { label: 'Cancelled', classes: 'bg-gray-100 text-gray-600' },
};

export function Badge({ status }: BadgeProps) {
  const config = statusConfig[status];
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${config.classes}`}
    >
      {config.label}
    </span>
  );
}
