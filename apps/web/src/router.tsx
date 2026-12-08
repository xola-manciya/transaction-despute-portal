import { Navigate, Outlet, createBrowserRouter } from 'react-router-dom';
import { AppLayout } from './layouts/AppLayout';
import { AgentLayout } from './layouts/AgentLayout';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { DashboardPage } from './pages/DashboardPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { TransactionDetailPage } from './pages/TransactionDetailPage';
import { DisputesPage } from './pages/DisputesPage';
import { DisputeDetailPage } from './pages/DisputeDetailPage';
import { AgentLoginPage } from './pages/agent/AgentLoginPage';
import { AgentQueuePage } from './pages/agent/AgentQueuePage';
import { DisputeReviewPage } from './pages/agent/DisputeReviewPage';
import { AdminDashboardPage } from './pages/agent/AdminDashboardPage';
import { MfaSetupPage } from './pages/MfaSetupPage';
import { useAuthStore } from './store/auth.store';

// ── Phase 5: Customer portal guard ──────────────────────────────────────────
function ProtectedRoute() {
  const accessToken = useAuthStore((s) => s.accessToken);
  if (!accessToken) {
    return <Navigate to="/login" replace />;
  }
  return <Outlet />;
}

// ── Phase 6: Agent portal guards ─────────────────────────────────────────────

/** Requires AGENT or ADMIN role */
function AgentRoute() {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Navigate to="/agent/login" replace />;
  if (user.role !== 'AGENT' && user.role !== 'ADMIN') {
    return <Navigate to="/login" replace />;
  }
  return <Outlet />;
}

/** Requires ADMIN role */
function AdminRoute() {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Navigate to="/agent/login" replace />;
  if (user.role !== 'ADMIN') return <Navigate to="/agent/queue" replace />;
  return <Outlet />;
}

// ─────────────────────────────────────────────────────────────────────────────

export const router = createBrowserRouter([
  // ── Customer portal (Phase 5) ──────────────────────────────────────────────
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  {
    path: '/',
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <Navigate to="/dashboard" replace /> },
          { path: 'dashboard', element: <DashboardPage /> },
          { path: 'transactions', element: <TransactionsPage /> },
          { path: 'transactions/:id', element: <TransactionDetailPage /> },
          { path: 'disputes', element: <DisputesPage /> },
          { path: 'disputes/:id', element: <DisputeDetailPage /> },
          { path: 'settings/mfa', element: <MfaSetupPage /> },
        ],
      },
    ],
  },

  // ── Agent portal login (public, Phase 6) ──────────────────────────────────
  { path: '/agent/login', element: <AgentLoginPage /> },

  // ── Agent portal (AGENT or ADMIN, Phase 6) ────────────────────────────────
  {
    element: <AgentRoute />,
    children: [
      {
        element: <AgentLayout />,
        children: [
          { path: '/agent/queue', element: <AgentQueuePage /> },
          { path: '/agent/disputes/:id', element: <DisputeReviewPage /> },
        ],
      },
    ],
  },

  // ── Admin portal (ADMIN only, Phase 6) ────────────────────────────────────
  {
    element: <AdminRoute />,
    children: [
      {
        element: <AgentLayout />,
        children: [{ path: '/admin/dashboard', element: <AdminDashboardPage /> }],
      },
    ],
  },

  // ── 404 fallback ──────────────────────────────────────────────────────────
  { path: '*', element: <Navigate to="/dashboard" replace /> },
]);
