import axios, { type InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../store/auth.store';

const API_BASE_URL = import.meta.env['VITE_API_BASE_URL'] ?? 'http://localhost:3000';

export { API_BASE_URL };

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // Send httpOnly cookie for refresh token
});

// Request interceptor — attach Authorization header from Zustand store
apiClient.interceptors.request.use((config) => {
  const { accessToken } = useAuthStore.getState();
  if (accessToken) {
    config.headers.set('Authorization', `Bearer ${accessToken}`);
  }
  return config;
});

// ── Silent refresh state ──────────────────────────────────────────────────────

type RetryConfig = InternalAxiosRequestConfig & { _retry?: boolean };

let isRefreshing = false;
let refreshQueue: Array<() => void> = [];

function notifyQueue(): void {
  refreshQueue.forEach((cb) => cb());
  refreshQueue = [];
}

// Response interceptor — silent 401 refresh
apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error)) return Promise.reject(error);

    const status = error.response?.status;
    const config = error.config as RetryConfig | undefined;

    // Only intercept 401s that haven't been retried yet
    if (status !== 401 || !config || config._retry) {
      return Promise.reject(error);
    }

    // M-01: If the refresh call itself returns 401, the queue drains on success
    // only — so it hangs forever. Break out immediately when the failing request
    // IS the refresh endpoint.
    if (config.url?.includes('/auth/refresh')) {
      isRefreshing = false;
      refreshQueue = [];
      useAuthStore.getState().clearAuth();
      window.location.href = '/login';
      return Promise.reject(error);
    }

    // If a refresh is already in flight, queue this request until it resolves
    if (isRefreshing) {
      return new Promise<void>((resolve) => {
        refreshQueue.push(resolve);
      }).then(() => apiClient(config));
    }

    config._retry = true;
    isRefreshing = true;

    try {
      const { data } = await apiClient.post<{ accessToken: string }>('/api/v1/auth/refresh');
      const { user, setAuth } = useAuthStore.getState();
      if (user) {
        setAuth(user, data.accessToken);
      }
      notifyQueue();
      // The request interceptor will attach the new token on retry
      return apiClient(config);
    } catch {
      useAuthStore.getState().clearAuth();
      window.location.href = '/login';
      return Promise.reject(error);
    } finally {
      isRefreshing = false;
    }
  },
);
