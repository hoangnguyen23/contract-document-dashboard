import React, { Suspense, lazy } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { AppLayout } from './components/layout/AppLayout';
import { LoginPage } from './features/auth/LoginPage';
import { usePermission } from './hooks/usePermission';

const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage'));
const SearchPage = lazy(() => import('./features/search/SearchPage'));
const CustomersPage = lazy(() => import('./features/customers/CustomersPage'));
const CustomerDetailPage = lazy(() => import('./features/customers/CustomerDetailPage'));
const DossiersPage = lazy(() => import('./features/dossiers/DossiersPage'));
const DossierDetailPage = lazy(() => import('./features/dossiers/DossierDetailPage'));
const AuditLogsPage = lazy(() => import('./features/audit/AuditLogsPage'));
const UsersPage = lazy(() => import('./features/admin/UsersPage'));
const BranchesPage = lazy(() => import('./features/admin/BranchesPage'));
const DocumentTypesPage = lazy(() => import('./features/admin/DocumentTypesPage'));
const DossierTypesPage = lazy(() => import('./features/admin/DossierTypesPage'));
const AccessAlertsPage = lazy(() => import('./features/security/AccessAlertsPage'));
const AccessRequestsPage = lazy(() => import('./features/security/AccessRequestsPage'));
const PaperStoragePage = lazy(() => import('./features/paper/PaperStoragePage'));
const RetentionPage = lazy(() => import('./features/retention/RetentionPage'));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage'));
const AiAccuracyPage = lazy(() => import('./features/admin/AiAccuracyPage'));
const DossierCoverPage = lazy(() => import('./features/dossiers/DossierCoverPage'));
const MyWorkPage = lazy(() => import('./features/work/MyWorkPage'));
const NetworkPage = lazy(() => import('./features/insights/NetworkPage'));
const BoardPage = lazy(() => import('./features/insights/BoardPage'));
const InsightsPage = lazy(() => import('./features/insights/InsightsPage'));
const AuditChainPage = lazy(() => import('./features/audit/AuditChainPage'));
const AbbreviationsPage = lazy(() => import('./features/admin/AbbreviationsPage'));

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } },
});

function Spinner({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center h-64 text-slate-400">
      <div className="flex flex-col items-center gap-3">
        <div className="h-7 w-7 rounded-full border-[2.5px] border-slate-200 border-t-indigo-500 dark:border-slate-800 dark:border-t-indigo-400 animate-spin" />
        <span className="text-[13px] font-medium text-slate-500 dark:text-slate-400">{label}</span>
      </div>
    </div>
  );
}

const page = (node: React.ReactNode) => <Suspense fallback={<Spinner label="Đang tải trang..." />}>{node}</Suspense>;

function Guard({ allow, children }: { allow: boolean; children: React.ReactNode }) {
  return allow ? <>{children}</> : <Navigate to="/dashboard" replace />;
}

/** Where to go after signing in: the page that sent the user to the login screen, if it is one of ours. */
export function nextPath(search: string): string {
  const next = new URLSearchParams(search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') ? next : '/dashboard';
}

/** Sends a signed-out visitor to the login page and remembers the page they wanted, e.g. a dossier opened from a QR code. */
function ToLogin() {
  const location = useLocation();
  const target = location.pathname + location.search;
  return <Navigate to={target === '/' ? '/login' : `/login?next=${encodeURIComponent(target)}`} replace />;
}

function AppRoutes() {
  const { isAuthenticated, isLoading } = useAuth();
  const { canViewAudit, canManageSystem } = usePermission();
  const location = useLocation();
  if (isLoading) return <div className="min-h-screen grid place-items-center bg-[#f4f6f9] dark:bg-slate-950"><Spinner label="Đang nạp phiên làm việc..." /></div>;
  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to={nextPath(location.search)} replace /> : <LoginPage />} />
      <Route path="/dossiers/:id/cover" element={isAuthenticated ? page(<DossierCoverPage />) : <ToLogin />} />
      <Route path="/" element={isAuthenticated ? <AppLayout /> : <ToLogin />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={page(<DashboardPage />)} />
        <Route path="search" element={page(<SearchPage />)} />
        <Route path="customers" element={page(<CustomersPage />)} />
        <Route path="customers/:id" element={page(<CustomerDetailPage />)} />
        <Route path="dossiers" element={page(<DossiersPage />)} />
        <Route path="dossiers/:id" element={page(<DossierDetailPage />)} />
        <Route path="audit-logs" element={<Guard allow={canViewAudit}>{page(<AuditLogsPage />)}</Guard>} />
        <Route path="paper-storage" element={page(<PaperStoragePage />)} />
        <Route path="access-requests" element={page(<AccessRequestsPage />)} />
        <Route path="retention" element={<Guard allow={canViewAudit}>{page(<RetentionPage />)}</Guard>} />
        <Route path="access-alerts" element={<Guard allow={canViewAudit}>{page(<AccessAlertsPage />)}</Guard>} />
        <Route path="users" element={<Guard allow={canManageSystem}>{page(<UsersPage />)}</Guard>} />
        <Route path="branches" element={<Guard allow={canManageSystem}>{page(<BranchesPage />)}</Guard>} />
        <Route path="document-types" element={<Guard allow={canManageSystem}>{page(<DocumentTypesPage />)}</Guard>} />
        <Route path="ai-accuracy" element={<Guard allow={canManageSystem}>{page(<AiAccuracyPage />)}</Guard>} />
        <Route path="dossier-types" element={<Guard allow={canManageSystem}>{page(<DossierTypesPage />)}</Guard>} />
        <Route path="settings" element={page(<SettingsPage />)} />
        <Route path="my-work" element={page(<MyWorkPage />)} />
        <Route path="network" element={page(<NetworkPage />)} />
        <Route path="board" element={page(<BoardPage />)} />
        <Route path="insights" element={page(<InsightsPage />)} />
        <Route path="audit-chain" element={<Guard allow={canManageSystem}>{page(<AuditChainPage />)}</Guard>} />
        <Route path="abbreviations" element={page(<AbbreviationsPage />)} />
      </Route>
      <Route path="*" element={isAuthenticated ? <Navigate to="/" replace /> : <ToLogin />} />
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
