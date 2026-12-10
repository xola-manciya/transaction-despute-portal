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

export interface MfaChallengeResponse {
  mfaRequired: true;
  mfaToken: string;
}

export type LoginResult = LoginResponse | MfaChallengeResponse;

export function isMfaChallenge(r: LoginResult): r is MfaChallengeResponse {
  return 'mfaRequired' in r && r.mfaRequired === true;
}

export interface MfaVerifyInput {
  mfaToken: string;
  code: string;
}

export function useLogin() {
  return useMutation({
    mutationFn: async (input: LoginInput): Promise<LoginResult> => {
      const { data } = await apiClient.post<LoginResult>('/api/v1/auth/login', input);
      return data;
    },
  });
}

export function useMfaVerify() {
  return useMutation({
    mutationFn: async (input: MfaVerifyInput): Promise<LoginResponse> => {
      const { data } = await apiClient.post<LoginResponse>('/api/v1/auth/mfa/verify', input);
      return data;
    },
  });
}

// VF-016: Register returns 201 (tokens) on success or 202 (silent conflict) when
// the email is already taken. The caller must check for silentConflict before
// accessing accessToken.
export type RegisterResponse = LoginResponse | { silentConflict: true; message: string };

export function useRegister() {
  return useMutation({
    mutationFn: async (input: RegisterInput): Promise<RegisterResponse> => {
      const { data } = await apiClient.post<RegisterResponse>('/api/v1/auth/register', input);
      return data;
    },
  });
}

export function useLogout() {
  return useMutation({
    mutationFn: async (): Promise<void> => {
      await apiClient.post('/api/v1/auth/logout');
    },
  });
}

export function useMfaSetup() {
  return useMutation({
    mutationFn: async (): Promise<{ qrCode: string }> => {
      const { data } = await apiClient.post<{ qrCode: string }>('/api/v1/auth/mfa/setup', {});
      return data;
    },
  });
}

export function useMfaActivate() {
  return useMutation({
    mutationFn: async (code: string): Promise<{ mfaEnabled: boolean }> => {
      const { data } = await apiClient.post<{ mfaEnabled: boolean }>('/api/v1/auth/mfa/activate', { code });
      return data;
    },
  });
}

export function useMfaDisable() {
  return useMutation({
    mutationFn: async (code: string): Promise<{ mfaEnabled: boolean }> => {
      const { data } = await apiClient.post<{ mfaEnabled: boolean }>('/api/v1/auth/mfa/disable', { code });
      return data;
    },
  });
}
