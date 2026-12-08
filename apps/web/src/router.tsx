import { lazy, Suspense } from 'react';
import { Navigate, Outlet, createBrowserRouter } from 'react-router-dom';
import { AppLayout } from './layouts/AppLayout';
import { AgentLayout } from './layouts/AgentLayout';
import { useAuthStore } from './store/auth.store';

// ── Lazy page imports ─────────────────────────────────────────────────────────

const lazy_ = <T extends Record<string, React.ComponentType>>(
  factory: () => Promise<T>,
  name: keyof T,
) => lazy(() => factory().then((m) => ({ default: m[name] as React.ComponentType })));

const LoginPage          = lazy_(() => import('./pages/auth/LoginPage'),       'LoginPage');
const RegisterPage       = lazy_(() => import('./pages/auth/RegisterPage'),    'RegisterPage');
const DashboardPage      = lazy_(() => import('./pages/DashboardPage'),        'DashboardPage');
const TransactionsPage   = lazy_(() => import('./pages/TransactionsPage'),     'TransactionsPage');
const TransactionDetailPage = lazy_(() => import('./pages/TransactionDetailPage'), 'TransactionDetailPage');
const DisputesPage       = lazy_(() => import('./pages/DisputesPage'),         'DisputesPage');
const DisputeDetailPage  = lazy_(() => import('./pages/DisputeDetailPage'),    'DisputeDetailPage');
const MfaSetupPage       = lazy_(() => import('./pages/MfaSetupPage'),         'MfaSetupPage');
const AgentLoginPage     = lazy_(() => import('./pages/agent/AgentLoginPage'), 'AgentLoginPage');
const AgentQueuePage     = lazy_(() => import('./pages/agent/AgentQueuePage'), 'AgentQueuePage');
const DisputeReviewPage  = lazy_(() => import('./pages/agent/DisputeReviewPage'), 'DisputeReviewPage');
const AdminDashboardPage = lazy_(() => import('./pages/agent/AdminDashboardPage'), 'AdminDashboardPage');

// ── Shared fallback ───────────────────────────────────────────────────────────

function PageLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
    </div>
  );
}

function SuspensePage({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PageLoader />}>{children}</Suspense>;
}

// ── Route guards ──────────────────────────────────────────────────────────────

function ProtectedRoute() {
  const accessToken = useAuthStore((s) => s.accessToken);
  if (!accessToken) return <Navigate to="/login" replace />;
  return <Outlet />;
}

function AgentRoute() {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Navigate to="/agent/login" replace />;
  if (user.role !== 'AGENT' && user.role !== 'ADMIN') return <Navigate to="/login" replace />;
  return <Outlet />;
}

function AdminRoute() {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Navigate to="/agent/login" replace />;
  if (user.role !== 'ADMIN') return <Navigate to="/agent/queue" replace />;
  return <Outlet />;
}

// ─────────────────────────────────────────────────────────────────────────────

export const router = createBrowserRouter([
  // ── Customer portal ────────────────────────────────────────────────────────
  { path: '/login',    element: <SuspensePage><LoginPage /></SuspensePage> },
  { path: '/register', element: <SuspensePage><RegisterPage /></SuspensePage> },
  {
    path: '/',
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <Navigate to="/dashboard" replace /> },
          { path: 'dashboard',        element: <SuspensePage><DashboardPage /></SuspensePage> },
          { path: 'transactions',     element: <SuspensePage><TransactionsPage /></SuspensePage> },
          { path: 'transactions/:id', element: <SuspensePage><TransactionDetailPage /></SuspensePage> },
          { path: 'disputes',         element: <SuspensePage><DisputesPage /></SuspensePage> },
          { path: 'disputes/:id',     element: <SuspensePage><DisputeDetailPage /></SuspensePage> },
          { path: 'settings/mfa',     element: <SuspensePage><MfaSetupPage /></SuspensePage> },
        ],
      },
    ],
  },

  // ── Agent portal ───────────────────────────────────────────────────────────
  { path: '/agent/login', element: <SuspensePage><AgentLoginPage /></SuspensePage> },
  {
    element: <AgentRoute />,
    children: [
      {
        element: <AgentLayout />,
        children: [
          { path: '/agent/queue',        element: <SuspensePage><AgentQueuePage /></SuspensePage> },
          { path: '/agent/disputes/:id', element: <SuspensePage><DisputeReviewPage /></SuspensePage> },
        ],
      },
    ],
  },

  // ── Admin portal ───────────────────────────────────────────────────────────
  {
    element: <AdminRoute />,
    children: [
      {
        element: <AgentLayout />,
        children: [
          { path: '/admin/dashboard', element: <SuspensePage><AdminDashboardPage /></SuspensePage> },
        ],
      },
    ],
  },

  // ── 404 fallback ──────────────────────────────────────────────────────────
  { path: '*', element: <Navigate to="/dashboard" replace /> },
]);
