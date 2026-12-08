import { useQuery } from '@tanstack/react-query';
import type { Dispute, DisputeDocument, DisputeHistoryEntry } from '../../types';
import { apiClient } from '../../lib/api-client';

export interface AgentDispute extends Dispute {
  customer?: { name: string; email: string };
  transaction?: {
    amount: number;
    merchant: string;
    type: string;
    date: string;
    reference: string;
  };
}

export interface AgentDisputeDetail {
  dispute: AgentDispute;
  history: DisputeHistoryEntry[];
  documents: DisputeDocument[];
}

export function useAgentDispute(disputeId: string) {
  return useQuery({
    queryKey: ['agent-dispute', disputeId] as const,
    queryFn: async (): Promise<AgentDisputeDetail> => {
      const { data } = await apiClient.get<AgentDisputeDetail>(`/api/v1/disputes/${disputeId}`);
      return data;
    },
    enabled: Boolean(disputeId),
  });
}
