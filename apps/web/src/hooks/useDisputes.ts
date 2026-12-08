import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../lib/api-client';
import type {
  CreateDisputeInput,
  Dispute,
  DisputeDetailResponse,
  DisputeDocument,
  DisputeStatus,
  OffsetPage,
} from '../types';

export interface DisputeQuery {
  status?: DisputeStatus;
  page?: number;
  limit?: number;
}

export function useDisputes(query: DisputeQuery = {}) {
  return useQuery({
    queryKey: ['disputes', query],
    queryFn: async (): Promise<OffsetPage<Dispute>> => {
      const params: Record<string, string | number> = {
        page: query.page ?? 1,
        limit: query.limit ?? 10,
      };
      if (query.status) params['status'] = query.status;

      const { data } = await apiClient.get<OffsetPage<Dispute>>('/api/v1/disputes', { params });
      return data;
    },
  });
}

export function useDispute(id: string) {
  return useQuery({
    queryKey: ['dispute', id],
    queryFn: async (): Promise<DisputeDetailResponse> => {
      const { data } = await apiClient.get<DisputeDetailResponse>(`/api/v1/disputes/${id}`);
      return data;
    },
    enabled: Boolean(id),
  });
}

export function useCreateDispute() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateDisputeInput): Promise<Dispute> => {
      const { data } = await apiClient.post<Dispute>('/api/v1/disputes', input);
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['disputes'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
  });
}

export function useCancelDispute(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<Dispute> => {
      const { data } = await apiClient.delete<Dispute>(`/api/v1/disputes/${id}`);
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dispute', id] });
      void queryClient.invalidateQueries({ queryKey: ['disputes'] });
    },
  });
}

export function useUploadDocument(disputeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File): Promise<DisputeDocument> => {
      const formData = new FormData();
      formData.append('file', file);
      const { data } = await apiClient.post<DisputeDocument>(
        `/api/v1/disputes/${disputeId}/documents`,
        formData,
      );
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dispute', disputeId] });
    },
  });
}

export function useDocumentUrl(disputeId: string, docId: string, enabled = false) {
  return useQuery({
    queryKey: ['document-url', disputeId, docId],
    queryFn: async (): Promise<string> => {
      // GET /:id/documents returns presigned URLs — find the specific doc by id
      const { data } = await apiClient.get<{ data: DisputeDocument[] }>(
        `/api/v1/disputes/${disputeId}/documents`,
      );
      const doc = data.data.find((d) => d.id === docId);
      if (!doc?.url) throw new Error(`Document ${docId} not found`);
      return doc.url;
    },
    enabled,
    staleTime: 1000 * 60 * 10, // 10 min — URL valid for 15 min
  });
}
