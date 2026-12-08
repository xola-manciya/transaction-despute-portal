import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { apiClient } from '../lib/api-client';
import type { CursorPage, Transaction, TransactionType } from '../types';

export interface TransactionQuery {
  accountId?: string;
  type?: TransactionType;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
}

export function useTransactions(query: TransactionQuery = {}) {
  return useInfiniteQuery({
    queryKey: ['transactions', query],
    queryFn: async ({ pageParam }: { pageParam: string | undefined }): Promise<CursorPage<Transaction>> => {
      const params: Record<string, string | number> = {
        limit: query.limit ?? 20,
      };
      if (pageParam) params['cursor'] = pageParam;
      if (query.accountId) params['accountId'] = query.accountId;
      if (query.type) params['type'] = query.type;
      if (query.dateFrom) params['dateFrom'] = query.dateFrom;
      if (query.dateTo) params['dateTo'] = query.dateTo;
      if (query.search) params['search'] = query.search;

      const { data } = await apiClient.get<CursorPage<Transaction>>('/api/v1/transactions', { params });
      return data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage: CursorPage<Transaction>): string | undefined =>
      lastPage.nextCursor ?? undefined,
  });
}

export function useTransaction(id: string) {
  return useQuery({
    queryKey: ['transaction', id],
    queryFn: async (): Promise<Transaction> => {
      const { data } = await apiClient.get<Transaction>(`/api/v1/transactions/${id}`);
      return data;
    },
    enabled: Boolean(id),
  });
}
