import { useEffect, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { queryClient } from './lib/query-client';
import { router } from './router';
import { apiClient } from './lib/api-client';
import { useAuthStore, type AuthUser } from './store/auth.store';

function AuthGate({ children }: { children: React.ReactNode }) {
  const { accessToken, setAuth } = useAuthStore();
  const [restoring, setRestoring] = useState(!accessToken);

  useEffect(() => {
    if (accessToken) { setRestoring(false); return; }
    apiClient
      .post<{ accessToken: string; user: AuthUser }>('/api/v1/auth/refresh')
      .then(({ data }) => setAuth(data.user, data.accessToken))
      .catch(() => {/* no valid session — will redirect to login */})
      .finally(() => setRestoring(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (restoring) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
      </div>
    );
  }

  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthGate>
        <RouterProvider router={router} />
      </AuthGate>
    </QueryClientProvider>
  );
}
