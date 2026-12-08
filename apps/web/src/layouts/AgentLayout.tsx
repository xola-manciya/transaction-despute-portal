import { useMutation } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { apiClient } from '../lib/api-client';
import { useAuthStore } from '../store/auth.store';

function RoleBadge({ role }: { role: string }) {
  const styles =
    role === 'ADMIN'
      ? 'bg-purple-500 text-white'
      : 'bg-blue-500 text-white';
  return (
    <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold ${styles}`}>
      {role}
    </span>
  );
}

export function AgentLayout() {
  const user = useAuthStore((s) => s.user);
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const navigate = useNavigate();

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await apiClient.post('/api/auth/logout');
    },
    onSettled: () => {
      clearAuth();
      void navigate('/agent/login');
    },
  });

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-2 rounded text-sm font-medium transition-colors ${
      isActive
        ? 'bg-slate-700 text-white'
        : 'text-slate-300 hover:bg-slate-700 hover:text-white'
    }`;

  return (
    <div className="min-h-screen bg-slate-50 text-left">
      {/* Top navigation bar */}
      <nav className="bg-slate-800 shadow-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-14 items-center justify-between">
            {/* Branding */}
            <div className="flex items-center gap-6">
              <Link to="/agent/queue" className="text-sm font-bold text-white tracking-wide">
                Nisa Finance — Agent Portal
              </Link>
              <div className="hidden sm:flex items-center gap-1">
                <NavLink to="/agent/queue" className={navLinkClass}>
                  Queue
                </NavLink>
                {user?.role === 'ADMIN' && (
                  <NavLink to="/admin/dashboard" className={navLinkClass}>
                    Admin Dashboard
                  </NavLink>
                )}
              </div>
            </div>

            {/* User info + logout */}
            <div className="flex items-center gap-3">
              {user && (
                <>
                  <span className="hidden sm:block text-sm text-slate-300">
                    {user.name}
                  </span>
                  <RoleBadge role={user.role} />
                </>
              )}
              <button
                onClick={() => logoutMutation.mutate()}
                disabled={logoutMutation.isPending}
                className="rounded bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-600 disabled:opacity-60 transition-colors"
              >
                {logoutMutation.isPending ? 'Logging out…' : 'Logout'}
              </button>
            </div>
          </div>

          {/* Mobile nav */}
          <div className="sm:hidden pb-2 flex gap-1">
            <NavLink to="/agent/queue" className={navLinkClass}>
              Queue
            </NavLink>
            {user?.role === 'ADMIN' && (
              <NavLink to="/admin/dashboard" className={navLinkClass}>
                Dashboard
              </NavLink>
            )}
          </div>
        </div>
      </nav>

      {/* Page content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <Outlet />
      </main>
    </div>
  );
}
