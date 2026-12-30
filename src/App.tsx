import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { useErpStore } from './store/useErpStore';
import { fetchApiHealth, fetchAuthSession, fetchCloudBootstrap, resolveApiUrl } from './lib/apiClient';
import { sweepUnbackedInvoices, type FullErpBackupPayload } from './utils/autoBackup';
import { subscribeCrossTabSecurity } from './utils/authSecurity';
import {
  defaultHomeForRole,
  isRouteAllowedForRole,
  normalizeOperatorRole,
} from './schemas/erpSchemas';
import { registerSyncFlushListener } from './utils/safeSync';
import { AppSidebar } from './components/AppSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { VersionGate } from './components/VersionGate';
import { LoginView } from './views/LoginView';

const NewBillView = lazy(() =>
  import('./views/counter/NewBillView').then((m) => ({ default: m.NewBillView }))
);
const RecentBillsView = lazy(() =>
  import('./views/counter/RecentBillsView').then((m) => ({ default: m.RecentBillsView }))
);
const StockLookupView = lazy(() =>
  import('./views/counter/StockLookupView').then((m) => ({ default: m.StockLookupView }))
);
const CashDrawerView = lazy(() =>
  import('./views/counter/CashDrawerView').then((m) => ({ default: m.CashDrawerView }))
);
const CustomerKhataView = lazy(() =>
  import('./views/accountant/CustomerKhataView').then((m) => ({ default: m.CustomerKhataView }))
);
const SupplierKhataView = lazy(() =>
  import('./views/accountant/SupplierKhataView').then((m) => ({ default: m.SupplierKhataView }))
);
const ExpensesCashBankView = lazy(() =>
  import('./views/accountant/ExpensesCashBankView').then((m) => ({
    default: m.ExpensesCashBankView,
  }))
);
const ReportsExportsView = lazy(() =>
  import('./views/accountant/ReportsExportsView').then((m) => ({ default: m.ReportsExportsView }))
);
const AdminOverviewView = lazy(() =>
  import('./views/admin/AdminOverviewView').then((m) => ({ default: m.AdminOverviewView }))
);
const AdminInventoryView = lazy(() =>
  import('./views/admin/AdminInventoryView').then((m) => ({ default: m.AdminInventoryView }))
);
const AdminAuditView = lazy(() =>
  import('./views/admin/AdminAuditView').then((m) => ({ default: m.AdminAuditView }))
);
const AdminSettingsView = lazy(() =>
  import('./views/admin/AdminSettingsView').then((m) => ({ default: m.AdminSettingsView }))
);
const NotFoundView = lazy(() =>
  import('./views/NotFoundView').then((m) => ({ default: m.NotFoundView }))
);

const ROUTE_TITLES: Record<string, string> = {
  '/login': 'Sign In',
  '/': 'New Bill',
  '/bills': 'Recent Bills',
  '/stock': 'Stock & Rates',
  '/cash': 'Daily Cash Drawer',
  '/accountant': 'Customer Khata',
  '/accountant/customers': 'Customer Khata & Aging',
  '/accountant/suppliers': 'Supplier Khata',
  '/accountant/expenses': 'Expenses & Cash/Bank',
  '/accountant/reports': 'Reports & Exports',
  '/admin': 'Executive Overview',
  '/admin/inventory': 'Inventory & Batches',
  '/admin/audit': 'Approvals & Audit Log',
  '/admin/settings': 'Shop Settings',
};

const KNOWN_ROUTES = new Set(Object.keys(ROUTE_TITLES));

const ModuleSkeleton = () => (
  <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading screen">
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-24 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]" />
      ))}
    </div>
    <div className="h-72 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]" />
  </div>
);

export function App() {
  const {
    operatorRole,
    operatorName,
    shopSettings,
    approvals,
    authenticatedLocally,
    counterPrivacyHidden,
    setCounterPrivacyHidden,
    signOutLocalProfile,
    ensureCurrentDeviceRegistered,
    hydrateFromCloud,
    refreshSyncCount,
    runSyncFlush,
  } = useErpStore();

  const queryClient = useQueryClient();
  const [pathname, setPathname] = useState<string>(
    () => window.location.pathname.replace(/\/+$/, '') || '/'
  );
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('cadra_radiator_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    ensureCurrentDeviceRegistered();
  }, [ensureCurrentDeviceRegistered]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('cadra_radiator_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const navigate = useCallback((nextPath: string, replace = false) => {
    const clean = nextPath.replace(/\/+$/, '') || '/';
    if (replace) window.history.replaceState({}, '', clean);
    else if (window.location.pathname !== clean) window.history.pushState({}, '', clean);
    setPathname(clean);
  }, []);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname.replace(/\/+$/, '') || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const { data: apiHealth, isLoading: healthLoading } = useQuery({
    queryKey: ['api-health'],
    queryFn: fetchApiHealth,
    staleTime: 60_000,
  });

  const isCloudMode = apiHealth?.mode === 'neon-postgres';

  const {
    data: authSession,
    isLoading: sessionLoading,
    refetch: refetchAuthSession,
  } = useQuery({
    queryKey: ['auth-session'],
    queryFn: fetchAuthSession,
    enabled: isCloudMode,
    staleTime: 30_000,
  });

  const isSignedIn = isCloudMode ? Boolean(authSession?.email) : authenticatedLocally;

  const { data: cloudSnapshot } = useQuery({
    queryKey: ['cloud-bootstrap'],
    queryFn: fetchCloudBootstrap,
    enabled: isCloudMode && Boolean(authSession?.email),
    staleTime: 60_000,
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    if (cloudSnapshot && useErpStore.getState().pendingSyncCount === 0) {
      hydrateFromCloud(cloudSnapshot as Partial<FullErpBackupPayload>);
    }
  }, [cloudSnapshot, hydrateFromCloud]);

  useEffect(() => {
    if (authSession?.role) {
      useErpStore.setState({ operatorRole: normalizeOperatorRole(authSession.role) });
    }
  }, [authSession?.role]);

  useEffect(() => {
    return subscribeCrossTabSecurity({
      onRoleChanged: (role) => {
        useErpStore.setState({ operatorRole: role });
      },
      onSessionRevoked: (reason) => {
        void refetchAuthSession();
        void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
        toast(reason);
      },
    });
  }, [queryClient, refetchAuthSession]);

  useEffect(() => {
    registerSyncFlushListener((res) => {
      useErpStore.setState({ pendingSyncCount: res.remaining });
      if (res.flushed > 0) void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
    });
    return () => registerSyncFlushListener(null);
  }, [queryClient]);

  useEffect(() => {
    void refreshSyncCount();
    const sync = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void sweepUnbackedInvoices(useErpStore.getState().invoices);
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void runSyncFlush().then((res) => {
          if (res.flushed > 0) void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
        });
      }
    };
    sync();
    window.addEventListener('online', sync);
    const interval = window.setInterval(sync, 60_000);
    return () => {
      window.removeEventListener('online', sync);
      window.clearInterval(interval);
    };
  }, [queryClient, refreshSyncCount, runSyncFlush]);

  const effectivePath = (() => {
    if (healthLoading || (isCloudMode && sessionLoading)) return pathname;
    if (!isSignedIn) return '/login';
    if (pathname === '/login') return defaultHomeForRole(operatorRole);
    if (pathname === '/accountant') return '/accountant/customers';
    if (KNOWN_ROUTES.has(pathname) && !isRouteAllowedForRole(operatorRole, pathname)) {
      return defaultHomeForRole(operatorRole);
    }
    return pathname;
  })();

  // Unique <title> per route
  useEffect(() => {
    const label = !isSignedIn ? 'Sign In' : (ROUTE_TITLES[effectivePath] ?? 'Page Not Found');
    document.title = `${label} — ${shopSettings.shopName}`;
  }, [isSignedIn, effectivePath, shopSettings.shopName]);

  // Keep browser address bar synced with derived route guard (no synchronous setState)
  useEffect(() => {
    if (healthLoading || (isCloudMode && sessionLoading)) return;
    if (window.location.pathname !== effectivePath) {
      window.history.replaceState({}, '', effectivePath);
    }
  }, [healthLoading, isCloudMode, sessionLoading, effectivePath]);

  const showToast = useCallback((msg: string) => {
    toast(msg);
  }, []);

  const handleSignOut = async () => {
    if (isCloudMode) {
      try {
        await fetch(resolveApiUrl('/api/auth/sign-out'), { method: 'POST', credentials: 'include' });
      } catch {
        // continue local clear
      }
      await refetchAuthSession();
    }
    signOutLocalProfile();
    navigate('/login', true);
  };

  if (healthLoading || (isCloudMode && sessionLoading)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-muted)] text-[13px]">
        Loading {shopSettings.shopName}...
      </div>
    );
  }

  if (!isSignedIn || effectivePath === '/login') {
    return (
      <ErrorBoundary>
        <VersionGate />
        <Toaster position="bottom-right" richColors />
        <LoginView
          isCloudMode={isCloudMode}
          onSuccess={(role) => {
            void refetchAuthSession();
            void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
            navigate(defaultHomeForRole(role), true);
          }}
        />
      </ErrorBoundary>
    );
  }

  const resolvedTitle = ROUTE_TITLES[effectivePath] ?? 'Page Not Found';
  const pendingApprovals = approvals.filter((a) => a.status === 'pending').length;

  const renderScreen = () => {
    if (!KNOWN_ROUTES.has(effectivePath)) {
      return <NotFoundView onGoHome={() => navigate(defaultHomeForRole(operatorRole), true)} />;
    }
    switch (effectivePath) {
      case '/':
        return <NewBillView onShowToast={showToast} />;
      case '/bills':
        return <RecentBillsView onShowToast={showToast} />;
      case '/stock':
        return <StockLookupView onShowToast={showToast} />;
      case '/cash':
        return <CashDrawerView onShowToast={showToast} />;
      case '/accountant':
      case '/accountant/customers':
        return <CustomerKhataView onShowToast={showToast} />;
      case '/accountant/suppliers':
        return <SupplierKhataView onShowToast={showToast} />;
      case '/accountant/expenses':
        return <ExpensesCashBankView onShowToast={showToast} />;
      case '/accountant/reports':
        return <ReportsExportsView onShowToast={showToast} />;
      case '/admin':
        return <AdminOverviewView onNavigate={(p) => navigate(p)} onShowToast={showToast} />;
      case '/admin/inventory':
        return <AdminInventoryView onShowToast={showToast} />;
      case '/admin/audit':
        return <AdminAuditView onShowToast={showToast} />;
      case '/admin/settings':
        return <AdminSettingsView onShowToast={showToast} />;
      default:
        return <NotFoundView onGoHome={() => navigate(defaultHomeForRole(operatorRole), true)} />;
    }
  };

  return (
    <ErrorBoundary>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[var(--brand-navy)] focus:text-white"
      >
        Skip to main content
      </a>
      <VersionGate />
      <OfflineIndicator />
      <Toaster position="bottom-right" richColors />
      <AppSidebar
        role={operatorRole}
        operatorName={operatorName}
        shopName={shopSettings.shopName}
        currentPath={effectivePath}
        pageTitle={resolvedTitle}
        theme={theme}
        counterPrivacyHidden={counterPrivacyHidden}
        pendingCount={pendingApprovals}
        onNavigate={(p) => navigate(p)}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onTogglePrivacy={() => setCounterPrivacyHidden(!counterPrivacyHidden)}
        onSignOut={() => void handleSignOut()}
      >
        <Suspense fallback={<ModuleSkeleton />}>{renderScreen()}</Suspense>
      </AppSidebar>
    </ErrorBoundary>
  );
}
export default App;
