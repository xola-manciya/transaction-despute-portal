import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../lib/api-client';
import { useMfaSetup, useMfaActivate, useMfaDisable } from '../hooks/useAuth';

const codeSchema = z.object({
  code: z
    .string()
    .length(6, 'Enter the 6-digit code from your authenticator app')
    .regex(/^\d+$/, 'Digits only'),
});
type CodeForm = z.infer<typeof codeSchema>;

function CodeInput({ onSubmit, isPending, error, label, buttonLabel }: {
  onSubmit: (code: string) => void;
  isPending: boolean;
  error?: string | null;
  label: string;
  buttonLabel: string;
}) {
  const { register, handleSubmit, formState: { errors }, reset } = useForm<CodeForm>({
    resolver: zodResolver(codeSchema),
  });
  const submit = (data: CodeForm) => { onSubmit(data.code); reset(); };
  return (
    <form onSubmit={handleSubmit(submit)} noValidate className="mt-4 space-y-3 max-w-xs">
      <div>
        <label htmlFor="mfa-code" className="block text-sm font-medium text-gray-700 mb-1">
          {label}
        </label>
        <input
          id="mfa-code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          {...register('code')}
          className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-center tracking-widest font-mono focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          placeholder="000000"
        />
        {errors.code && <p className="mt-1 text-xs text-red-600">{errors.code.message}</p>}
        {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      </div>
      <button
        type="submit"
        disabled={isPending}
        className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {isPending ? 'Please wait…' : buttonLabel}
      </button>
    </form>
  );
}

export function MfaSetupPage() {
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [activated, setActivated] = useState(false);
  const [disablePrompt, setDisablePrompt] = useState(false);

  const setup = useMfaSetup();
  const activate = useMfaActivate();
  const disable = useMfaDisable();

  const { data: statusData, refetch } = useQuery({
    queryKey: ['mfa-status'],
    queryFn: async () => {
      const { data } = await apiClient.get<{ mfaEnabled: boolean }>('/api/auth/mfa/status');
      return data;
    },
  });

  const mfaEnabled = statusData?.mfaEnabled ?? false;

  const handleSetup = async () => {
    const result = await setup.mutateAsync();
    setQrCode(result.qrCode);
  };

  const handleActivate = async (code: string) => {
    await activate.mutateAsync(code);
    setQrCode(null);
    setActivated(true);
    void refetch();
  };

  const handleDisable = async (code: string) => {
    await disable.mutateAsync(code);
    setDisablePrompt(false);
    void refetch();
  };

  const activateError =
    activate.error &&
    ((activate.error as { response?: { data?: { detail?: string } } }).response?.data?.detail ??
      'Invalid code. Please try again.');

  const disableError =
    disable.error &&
    ((disable.error as { response?: { data?: { detail?: string } } }).response?.data?.detail ??
      'Invalid code. Please try again.');

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Two-Factor Authentication</h1>
        <p className="mt-1 text-sm text-gray-500">
          Add an extra layer of security to your account using an authenticator app.
        </p>
      </div>

      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 space-y-4">
        {/* Status badge */}
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
              mfaEnabled ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'
            }`}
          >
            {mfaEnabled ? 'Enabled' : 'Disabled'}
          </span>
          <span className="text-sm text-gray-600">
            {mfaEnabled
              ? 'Your account is protected with two-factor authentication.'
              : 'Two-factor authentication is not enabled on your account.'}
          </span>
        </div>

        {/* Not enabled — setup flow */}
        {!mfaEnabled && !activated && (
          <>
            {!qrCode && (
              <button
                type="button"
                onClick={() => void handleSetup()}
                disabled={setup.isPending}
                className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {setup.isPending ? 'Generating…' : 'Set up authenticator app'}
              </button>
            )}

            {qrCode && (
              <div className="space-y-4">
                <p className="text-sm text-gray-700">
                  Scan this QR code with <strong>Google Authenticator</strong>, <strong>Authy</strong>, or any TOTP app:
                </p>
                <div className="inline-block rounded-lg border border-gray-200 p-3 bg-white">
                  <img src={qrCode} alt="MFA QR code" className="h-48 w-48" />
                </div>
                <p className="text-sm text-gray-600">
                  After scanning, enter the 6-digit code to confirm:
                </p>
                <CodeInput
                  onSubmit={(code) => void handleActivate(code)}
                  isPending={activate.isPending}
                  error={activateError || null}
                  label="Verification code"
                  buttonLabel="Activate"
                />
              </div>
            )}
          </>
        )}

        {/* Just activated */}
        {activated && (
          <div className="rounded-md bg-green-50 border border-green-200 px-4 py-3">
            <p className="text-sm font-medium text-green-800">
              Two-factor authentication is now active. Your next login will require a code.
            </p>
          </div>
        )}

        {/* Already enabled — disable flow */}
        {mfaEnabled && !disablePrompt && (
          <button
            type="button"
            onClick={() => setDisablePrompt(true)}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Disable two-factor authentication
          </button>
        )}

        {mfaEnabled && disablePrompt && (
          <div className="space-y-3">
            <p className="text-sm text-gray-700">
              Enter a code from your authenticator app to confirm:
            </p>
            <CodeInput
              onSubmit={(code) => void handleDisable(code)}
              isPending={disable.isPending}
              error={disableError || null}
              label="Verification code"
              buttonLabel="Disable MFA"
            />
            <button
              type="button"
              onClick={() => setDisablePrompt(false)}
              className="text-sm text-gray-500 hover:text-gray-700"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
