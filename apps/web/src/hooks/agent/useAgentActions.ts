import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { DisputeStatus } from '../../types';
import { apiClient } from '../../lib/api-client';

export function useAssignDispute() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (disputeId: string) => {
      const { data } = await apiClient.post<unknown>(`/api/v1/disputes/${disputeId}/assign`);
      return data;
    },
    onSuccess: (_data, disputeId) => {
      void queryClient.invalidateQueries({ queryKey: ['agent-dispute', disputeId] });
      void queryClient.invalidateQueries({ queryKey: ['agent-queue'] });
    },
  });
}

type AgentStatusAction = Extract<DisputeStatus, 'RESOLVED' | 'REJECTED' | 'UNDER_REVIEW'>;

export interface UpdateStatusInput {
  disputeId: string;
  status: AgentStatusAction;
  comment?: string;
}

export function useUpdateDisputeStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ disputeId, status, comment }: UpdateStatusInput) => {
      const { data } = await apiClient.patch<unknown>(`/api/v1/disputes/${disputeId}/status`, {
        status,
        comment,
      });
      return data;
    },
    onSuccess: (_data, { disputeId }) => {
      void queryClient.invalidateQueries({ queryKey: ['agent-dispute', disputeId] });
      void queryClient.invalidateQueries({ queryKey: ['agent-queue'] });
    },
  });
}

export interface RequestMoreInfoInput {
  disputeId: string;
  message: string;
}

export function useRequestMoreInfo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ disputeId, message }: RequestMoreInfoInput) => {
      const { data } = await apiClient.post<unknown>(`/api/v1/disputes/${disputeId}/request-info`, {
        message,
      });
      return data;
    },
    onSuccess: (_data, { disputeId }) => {
      void queryClient.invalidateQueries({ queryKey: ['agent-dispute', disputeId] });
      void queryClient.invalidateQueries({ queryKey: ['agent-queue'] });
    },
  });
}
