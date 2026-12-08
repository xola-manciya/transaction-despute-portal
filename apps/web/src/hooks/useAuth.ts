import { useMutation } from '@tanstack/react-query';
import { apiClient } from '../lib/api-client';
import type { AuthUser } from '../types';

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginResponse {
  accessToken: string;
  user: AuthUser;
}

export function useLogin() {
  return useMutation({
    mutationFn: async (input: LoginInput): Promise<LoginResponse> => {
      const { data } = await apiClient.post<LoginResponse>('/api/auth/login', input);
      return data;
    },
  });
}

export function useRegister() {
  return useMutation({
    mutationFn: async (input: RegisterInput): Promise<LoginResponse> => {
      // Register first
      await apiClient.post('/api/auth/register', input);
      // Then auto-login
      const { data } = await apiClient.post<LoginResponse>('/api/auth/login', {
        email: input.email,
        password: input.password,
      });
      return data;
    },
  });
}

export function useLogout() {
  return useMutation({
    mutationFn: async (): Promise<void> => {
      await apiClient.post('/api/auth/logout');
    },
  });
}
