import axios from 'axios';

const API_BASE_URL = import.meta.env['VITE_API_BASE_URL'] ?? 'http://localhost:3000';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // Send httpOnly cookie for refresh token
});

// Request interceptor — attach Authorization header
apiClient.interceptors.request.use((config) => {
  // Token is retrieved from Zustand store; imported here would cause circular deps,
  // so the store sets it directly on the client's defaults instead.
  return config;
});

// Response interceptor — silent 401 refresh (stub: logic implemented in Phase 2)
apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    // Phase 2: check if 401, call /api/auth/refresh, retry original request
    return Promise.reject(error);
  },
);
