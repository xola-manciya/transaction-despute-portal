import { useQuery } from '@tanstack/react-query';
import type { DisputeDocument, DisputeHistoryEntry, DisputeStatus, DisputeReason } from '../../types';
import { apiClient } from '../../lib/api-client';

// Flat shape returned by GET /api/v1/agent/disputes/:id
export interface AgentDisputeDetail {
  id: string;
  transactionId: string;
  customerId: string;
  agentId: string | null;
  status: DisputeStatus;
  reason: DisputeReason;
  description: string;
  agentNote: string | null;
  createdAt: string;
  updatedAt: string;
  history: DisputeHistoryEntry[];
  documents: DisputeDocument[];
  transaction: {
    id: string;
    amount: string;
    currency: string;
    merchant: string;
    category: string;
    type: string;
    reference: string;
    date: string;
  };
  customer: {
    id: string;
    name: string;
    email: string;
  };
}

export function useAgentDispute(disputeId: string) {
  return useQuery({
    queryKey: ['agent-dispute', disputeId] as const,
    queryFn: async (): Promise<AgentDisputeDetail> => {
      const { data } = await apiClient.get<AgentDisputeDetail>(`/api/v1/agent/disputes/${disputeId}`);
      return data;
    },
    enabled: Boolean(disputeId),
  });
}
