import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store';
import { useLogin, useMfaVerify, isMfaChallenge } from '../../hooks/useAuth';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const mfaSchema = z.object({
  code: z
    .string()
    .length(6, 'Enter the 6-digit code from your authenticator app')
    .regex(/^\d+$/, 'Code must be digits only'),
});

type LoginFormData = z.infer<typeof loginSchema>;
type MfaFormData = z.infer<typeof mfaSchema>;

export function LoginPage() {
  const { accessToken, setAuth } = useAuthStore();
  const navigate = useNavigate();
  const loginMutation = useLogin();
  const mfaVerify = useMfaVerify();

  // When MFA is required after password check passes
  const [mfaToken, setMfaToken] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormData>({ resolver: zodResolver(loginSchema) });

  const {
    register: registerMfa,
    handleSubmit: handleMfaSubmit,
    formState: { errors: mfaErrors, isSubmitting: mfaSubmitting },
    setFocus,
  } = useForm<MfaFormData>({ resolver: zodResolver(mfaSchema) });

  if (accessToken) return <Navigate to="/dashboard" replace />;

  const onLoginSubmit = async (formData: LoginFormData) => {
    try {
      const result = await loginMutation.mutateAsync(formData);
      if (isMfaChallenge(result)) {
        setMfaToken(result.mfaToken);
        // Focus the code input on next tick
        setTimeout(() => setFocus('code'), 50);
      } else {
        setAuth(result.user, result.accessToken);
        void navigate('/dashboard');
      }
    } catch {
      // error shown via mutation.error below
    }
  };

  const onMfaSubmit = async (formData: MfaFormData) => {
    if (!mfaToken) return;
    try {
      const result = await mfaVerify.mutateAsync({ mfaToken, code: formData.code });
      setAuth(result.user, result.accessToken);
      void navigate('/dashboard');
    } catch {
      // error shown via mfaVerify.error below
    }
  };

  const loginApiError =
    loginMutation.error &&
    (loginMutation.error as { response?: { data?: { detail?: string } } }).response?.data?.detail;

  const mfaApiError =
    mfaVerify.error &&
    (mfaVerify.error as { response?: { data?: { detail?: string } } }).response?.data?.detail;

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-bold text-indigo-700">Dispute Portal</h1>
          <p className="mt-1 text-sm text-gray-500">Transaction Dispute Portal</p>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-8">
          {/* ── Step 1: email + password ────────────────────────────────── */}
          {!mfaToken && (
            <>
              <h2 className="text-lg font-semibold text-gray-900 mb-6">Sign in to your account</h2>

              <form onSubmit={handleSubmit(onLoginSubmit)} noValidate className="space-y-4">
                <div>
                  <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
                    Email
                  </label>
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    {...register('email')}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    placeholder="you@example.com"
                  />
                  {errors.email && (
                    <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">
                    Password
                  </label>
                  <input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    {...register('password')}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    placeholder="••••••••"
                  />
                  {errors.password && (
                    <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
                  )}
                </div>

                {loginMutation.isError && (
                  <div className="rounded-md bg-red-50 border border-red-200 px-4 py-3">
                    <p className="text-sm text-red-700">
                      {loginApiError ?? 'Invalid email or password. Please try again.'}
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting || loginMutation.isPending}
                  className="w-full rounded-md bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loginMutation.isPending ? 'Signing in…' : 'Sign in'}
                </button>
              </form>

              <p className="mt-6 text-center text-sm text-gray-500">
                Don&apos;t have an account?{' '}
                <Link to="/register" className="font-medium text-indigo-600 hover:underline">
                  Register
                </Link>
              </p>
            </>
          )}

          {/* ── Step 2: TOTP code ───────────────────────────────────────── */}
          {mfaToken && (
            <>
              <div className="flex items-center gap-3 mb-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-50">
                  <svg className="h-5 w-5 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
                  </svg>
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">Two-factor authentication</h2>
                  <p className="text-sm text-gray-500">Enter the code from your authenticator app</p>
                </div>
              </div>

              <form onSubmit={handleMfaSubmit(onMfaSubmit)} noValidate className="space-y-4">
                <div>
                  <label htmlFor="code" className="block text-sm font-medium text-gray-700 mb-1">
                    6-digit code
                  </label>
                  <input
                    id="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    {...registerMfa('code')}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm text-center tracking-widest text-lg font-mono focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    placeholder="000000"
                  />
                  {mfaErrors.code && (
                    <p className="mt-1 text-xs text-red-600">{mfaErrors.code.message}</p>
                  )}
                </div>

                {mfaVerify.isError && (
                  <div className="rounded-md bg-red-50 border border-red-200 px-4 py-3">
                    <p className="text-sm text-red-700">
                      {mfaApiError ?? 'Invalid code. Please try again.'}
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={mfaSubmitting || mfaVerify.isPending}
                  className="w-full rounded-md bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {mfaVerify.isPending ? 'Verifying…' : 'Verify'}
                </button>

                <button
                  type="button"
                  onClick={() => setMfaToken(null)}
                  className="w-full text-center text-sm text-gray-500 hover:text-gray-700"
                >
                  ← Back to login
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
