import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, API_BASE_URL } from '../lib/api-client';
import { useAuthStore } from '../store/auth.store';
import type { Notification, NotificationsResponse } from '../types';

export function useNotifications(page = 1) {
  return useQuery({
    queryKey: ['notifications', page],
    queryFn: async (): Promise<NotificationsResponse> => {
      const { data } = await apiClient.get<NotificationsResponse>('/api/notifications', {
        params: { page, limit: 20 },
      });
      return data;
    },
    refetchInterval: 60_000, // poll every minute as fallback
  });
}

export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (notificationId: string): Promise<void> => {
      await apiClient.patch(`/api/notifications/${notificationId}/read`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useMarkAllRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<void> => {
      const cached = queryClient.getQueryData<NotificationsResponse>(['notifications', 1]);
      const unread = cached?.data.filter((n: Notification) => !n.read) ?? [];
      await Promise.all(unread.map((n) => apiClient.patch(`/api/notifications/${n.id}/read`)));
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useNotificationStream(): void {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((s) => s.accessToken);

  useEffect(() => {
    if (!accessToken) return;

    const url = new URL(`${API_BASE_URL}/api/notifications/stream`);
    url.searchParams.set('token', accessToken);

    const es = new EventSource(url.toString(), { withCredentials: true });

    es.onmessage = (event: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(event.data) as Record<string, unknown>;
        if (parsed['type'] === 'ping') return;
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      } catch {
        // ignore malformed events
      }
    };

    return () => {
      es.close();
    };
  }, [accessToken, queryClient]);
}
