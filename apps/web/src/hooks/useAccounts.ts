import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../lib/api-client';
import type { Account, AccountDetail } from '../types';

export function useAccounts() {
  return useQuery({
    queryKey: ['accounts'],
    queryFn: async (): Promise<Account[]> => {
      const { data } = await apiClient.get<Account[]>('/api/v1/accounts');
      return data;
    },
  });
}

export function useAccount(id: string) {
  return useQuery({
    queryKey: ['account', id],
    queryFn: async (): Promise<AccountDetail> => {
      const { data } = await apiClient.get<AccountDetail>(`/api/v1/accounts/${id}`);
      return data;
    },
    enabled: Boolean(id),
  });
}
