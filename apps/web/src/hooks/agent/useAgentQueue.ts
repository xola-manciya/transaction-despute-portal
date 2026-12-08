import { useQuery } from '@tanstack/react-query';
import type { DisputeStatus } from '../../types';
import { apiClient } from '../../lib/api-client';

export interface AgentQueueQuery {
  status?: DisputeStatus | undefined;
  assignedToMe?: boolean | undefined;
  page?: number | undefined;
  limit?: number | undefined;
}

export interface QueueItem {
  disputeId: string;
  customer: { name: string; email: string };
  transaction: { amount: number; merchant: string };
  reason: string;
  status: DisputeStatus;
  daysOpen: number;
  assignedAgent: { userId: string; name: string } | null;
}

export interface QueueResponse {
  data: QueueItem[];
  total: number;
  page: number;
  totalPages: number;
}

export function useAgentQueue(query: AgentQueueQuery = {}) {
  return useQuery({
    queryKey: ['agent-queue', query] as const,
    queryFn: async (): Promise<QueueResponse> => {
      const params: Record<string, string | number> = {};
      if (query.status !== undefined) params['status'] = query.status;
      if (query.assignedToMe) params['assignedTo'] = 'me';
      if (query.page !== undefined) params['page'] = query.page;
      if (query.limit !== undefined) params['limit'] = query.limit;
      const { data } = await apiClient.get<QueueResponse>('/api/v1/agent/queue', { params });
      return data;
    },
    refetchInterval: 30000,
  });
}
