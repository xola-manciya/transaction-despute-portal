import { create } from 'zustand';
import { apiClient } from '../lib/api-client';

export interface AuthUser {
  userId: string;
  email: string;
  name: string;
  role: 'CUSTOMER' | 'AGENT' | 'ADMIN';
}

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  setAuth: (user: AuthUser, accessToken: string) => void;
  clearAuth: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  setAuth: (user, accessToken) => {
    apiClient.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
    set({ user, accessToken });
  },
  clearAuth: () => {
    delete apiClient.defaults.headers.common['Authorization'];
    set({ user: null, accessToken: null });
  },
}));
