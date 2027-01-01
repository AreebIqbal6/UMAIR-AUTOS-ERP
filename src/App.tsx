import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { useErpStore } from './store/useErpStore';
import { getTotalStock } from './engine/inventory';
import { computeCustomerBalance } from './engine/ledger';
import {
  fetchApiHealth,
  fetchAuthSession,
  fetchCloudBootstrap,
  getDesktopAuthHeaders,
  resetBootstrapEtagCache,
  resolveApiUrl,
  setDesktopSessionToken,
} from './lib/apiClient';
import { sweepUnbackedInvoices, type FullErpBackupPayload } from './utils/autoBackup';
import { subscribeCrossTabSecurity } from './utils/authSecurity';
import {
  canSeeModule,
  canTransferStock,
  isAnyAdmin,
  isMainAdmin,
  normalizeOperatorRole,
  OPERATOR_ROLES,
  OperatorRole,
  ROLE_LABELS,
} from './schemas/erpSchemas';
import { registerSyncFlushListener } from './utils/safeSync';
import { MainNavId, TopNav } from './components/TopNav';
import { FloatingDock } from './components/FloatingDock';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PageHeader } from './components/PageHeader';
import { AppModals, ModalType } from './components/AppModals';
import { QuickCreateModals, QuickCreateType } from './components/QuickCreateModals';
import { LoginView } from './views/LoginView';
import { isEditableTarget } from './utils/keyboard';
import {
  buildRolePath,
  getDefaultRouteForRole,
  type InvoiceSubTab,
  type LedgerSubTab,
  resolveRoleRoute,
  type StockSubTab,
} from './utils/rbacRoutes';

const DashboardView = lazy(() =>
  import('./views/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const ApprovalsView = lazy(() =>
  import('./views/ApprovalsView').then((m) => ({ default: m.ApprovalsView }))
);
const InventoryView = lazy(() =>
  import('./views/InventoryView').then((m) => ({ default: m.InventoryView }))
);
const InvoiceView = lazy(() =>
  import('./views/InvoiceView').then((m) => ({ default: m.InvoiceView }))
);
const LedgerView = lazy(() =>
  import('./views/LedgerView').then((m) => ({ default: m.LedgerView }))
);
const CashExpenseView = lazy(() =>
  import('./views/CashExpenseView').then((m) => ({ default: m.CashExpenseView }))
);
const ReportingView = lazy(() =>
  import('./views/ReportingView').then((m) => ({ default: m.ReportingView }))
);
const SetupOpeningView = lazy(() =>
  import('./views/SetupOpeningView').then((m) => ({ default: m.SetupOpeningView }))
);
const NotFoundView = lazy(() =>
  import('./views/NotFoundView').then((m) => ({ default: m.NotFoundView }))
);

export function App() {
  const {
    warehouses,
    products,
    customers,
    ledgerEntries,
    approvals,
    pendingSyncCount,
    registeredDevices,
    currentDeviceId,
    operatorRole,
    profileVisibility,
    authenticatedLocally,
    signOutLocalProfile,
    ensureCurrentDeviceRegistered,
    requestNewDeviceAccess,
    decideDeviceAccess,
    deleteDevice,
    hydrateFromCloud,
    refreshSyncCount,
    runSyncFlush,
  } = useErpStore();
  const queryClient = useQueryClient();
  const [reqDevName, setReqDevName] = useState(() => useErpStore.getState().deviceName);
  const [reqOpName, setReqOpName] = useState('');
  const [reqDevRole, setReqDevRole] = useState<OperatorRole>('counter');
  const [dismissedPendingIds, setDismissedPendingIds] = useState<string[]>([]);

  useEffect(() => {
    ensureCurrentDeviceRegistered();
  }, [ensureCurrentDeviceRegistered]);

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

  const {
    data: cloudSnapshot,
    isFetching: bootstrapFetching,
    dataUpdatedAt: bootstrapUpdatedAt,
    refetch: refetchCloudBootstrap,
  } = useQuery({
    queryKey: ['cloud-bootstrap', authSession?.email ?? 'anon', authSession?.role ?? 'none'],
    queryFn: fetchCloudBootstrap,
    enabled: isCloudMode && Boolean(authSession?.email) && isMainAdmin(operatorRole),
    staleTime: 0,
    refetchInterval: 5_000,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    if (cloudSnapshot && useErpStore.getState().pendingSyncCount === 0) {
      hydrateFromCloud(cloudSnapshot as Partial<FullErpBackupPayload>);
    }
  }, [cloudSnapshot, hydrateFromCloud]);

  // Live 5s poll for device registration/approvals across terminals
  const { data: liveDevices, refetch: refetchLiveDevices } = useQuery({
    queryKey: ['live-devices'],
    queryFn: async () => {
      const res = await fetch(resolveApiUrl('/api/erp/devices'), {
        cache: 'no-store',
        credentials: 'include',
        headers: await getDesktopAuthHeaders(),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        ok?: boolean;
        devices?: import('./schemas/erpSchemas').RegisteredDevice[];
      };
      return json.ok && Array.isArray(json.devices) ? json.devices : null;
    },
    enabled: isCloudMode && Boolean(authSession?.email) && isMainAdmin(operatorRole),
    staleTime: 0,
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    if (liveDevices && useErpStore.getState().pendingSyncCount === 0) {
      useErpStore.setState({ registeredDevices: liveDevices });
    }
  }, [liveDevices]);

  // Enforce server-authenticated role when signed into Neon Auth so UI cannot self-escalate
  useEffect(() => {
    const r = authSession?.role;
    if (r) {
      useErpStore.setState({ operatorRole: normalizeOperatorRole(r) });
    }
  }, [authSession?.role]);

  useEffect(() => {
    return subscribeCrossTabSecurity({
      onRoleChanged: (role, fromDevice) => {
        useErpStore.setState({ operatorRole: role });
        toast(`Role synced to ${role.replace('_', ' ')} (${fromDevice})`);
      },
      onSessionRevoked: (reason) => {
        resetBootstrapEtagCache();
        void refetchAuthSession();
        void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
        toast(reason);
      },
      onRemoteStateMutation: () => {
        resetBootstrapEtagCache();
        void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
        void queryClient.invalidateQueries({ queryKey: ['live-devices'] });
      },
    });
  }, [queryClient, refetchAuthSession]);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('cadra_radiator_theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [stockInitialTab, setStockInitialTab] = useState<StockSubTab>('stock');
  const [stockKeyCounter, setStockKeyCounter] = useState(0);
  const [modal, setModal] = useState<ModalType>(null);
  const [searchSeed, setSearchSeed] = useState('');
  const [quickCreateModal, setQuickCreateModal] = useState<QuickCreateType>(null);
  const [invoiceInitialTab, setInvoiceInitialTab] = useState<InvoiceSubTab>('desk');
  const [selectedInvoiceDeepLink, setSelectedInvoiceDeepLink] = useState<string | undefined>(undefined);
  const [invoiceKeyCounter, setInvoiceKeyCounter] = useState(0);
  const [ledgerInitialTab, setLedgerInitialTab] = useState<LedgerSubTab>('flow');
  const [selectedLedgerPartyId, setSelectedLedgerPartyId] = useState<string>('ALL');
  const [ledgerKeyCounter, setLedgerKeyCounter] = useState(0);
  const [transferProductId, setTransferProductId] = useState<string | undefined>(undefined);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('cadra_radiator_theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  useEffect(() => {
    const onPop = () => {
      const next = window.location.pathname || '/';
      setPathname(next);
      const r = resolveRoleRoute(next, useErpStore.getState().operatorRole, useErpStore.getState().profileVisibility);
      if (r.invoiceTab) {
        setInvoiceInitialTab(r.invoiceTab);
        setInvoiceKeyCounter((c) => c + 1);
      }
      if (r.stockTab) {
        setStockInitialTab(r.stockTab);
        setStockKeyCounter((c) => c + 1);
      }
      if (r.ledgerTab) {
        setLedgerInitialTab(r.ledgerTab);
        setLedgerKeyCounter((c) => c + 1);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    registerSyncFlushListener((res) => {
      useErpStore.setState({ pendingSyncCount: res.remaining });
      if (res.authExpired) {
        void refetchAuthSession();
        toast('Session expired — please sign in again to resume cloud sync.');
      }
      if (res.droppedConflicts && res.droppedConflicts.length > 0) {
        resetBootstrapEtagCache();
        void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
        void queryClient.invalidateQueries({ queryKey: ['live-devices'] });
        toast(`Sync refreshed from server: ${res.droppedConflicts[0].reason}`);
      } else if (res.flushed > 0) {
        resetBootstrapEtagCache();
        void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
        void queryClient.invalidateQueries({ queryKey: ['live-devices'] });
      }
    });
    return () => registerSyncFlushListener(null);
  }, [queryClient, refetchAuthSession]);

  useEffect(() => {
    void refreshSyncCount();
    const handleAutoSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const latestInvoices = useErpStore.getState().invoices;
      void sweepUnbackedInvoices(latestInvoices);
      if (
        (typeof navigator === 'undefined' || navigator.onLine) &&
        useErpStore.getState().pendingSyncCount > 0
      ) {
        void runSyncFlush().then((res) => {
          if (res.flushed > 0) {
            resetBootstrapEtagCache();
            void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
            void queryClient.invalidateQueries({ queryKey: ['live-devices'] });
          }
        });
      }
    };
    handleAutoSync();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') handleAutoSync();
    };
    window.addEventListener('online', handleAutoSync);
    window.addEventListener('focus', handleAutoSync);
    document.addEventListener('visibilitychange', handleVisibility);
    const interval = window.setInterval(handleAutoSync, 5_000);
    return () => {
      window.removeEventListener('online', handleAutoSync);
      window.removeEventListener('focus', handleAutoSync);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(interval);
    };
  }, [queryClient, refreshSyncCount, runSyncFlush]);

  const isSignedIn = isCloudMode ? Boolean(authSession?.email) : authenticatedLocally;
  const resolvedRoute = useMemo(
    () => resolveRoleRoute(pathname, operatorRole, profileVisibility),
    [pathname, operatorRole, profileVisibility]
  );
  const routeState: MainNavId | '404' = resolvedRoute.notFound ? '404' : resolvedRoute.nav;

  const navigate = useCallback(
    (
      nav: MainNavId,
      sub?: { invoiceTab?: InvoiceSubTab; stockTab?: StockSubTab; ledgerTab?: LedgerSubTab }
    ) => {
      if (!canSeeModule(operatorRole, nav, profileVisibility)) {
        toast(`Access restricted: ${ROLE_LABELS[operatorRole]} cannot open that module.`);
        return;
      }
      const targetPath = buildRolePath(operatorRole, nav, sub);
      const check = resolveRoleRoute(targetPath, operatorRole, profileVisibility);
      if (!check.allowed) {
        toast(check.deniedReason || 'Access restricted for your role.');
        return;
      }
      if (sub?.stockTab) {
        setStockInitialTab(sub.stockTab);
        setStockKeyCounter((c) => c + 1);
      }
      if (sub?.invoiceTab) {
        setInvoiceInitialTab(sub.invoiceTab);
        setSelectedInvoiceDeepLink(undefined);
        setInvoiceKeyCounter((c) => c + 1);
      }
      if (sub?.ledgerTab) {
        setLedgerInitialTab(sub.ledgerTab);
        setSelectedLedgerPartyId('ALL');
        setLedgerKeyCounter((c) => c + 1);
      }
      setPathname(check.canonicalPath);
      if (window.location.pathname !== check.canonicalPath) {
        window.history.pushState({}, '', check.canonicalPath);
      }
    },
    [operatorRole, profileVisibility]
  );

  // Sync browser address bar strictly with /login or canonical role-prefixed path & notify on denied access
  useEffect(() => {
    if (healthLoading || (isCloudMode && sessionLoading)) return;
    if (!isSignedIn) {
      if (window.location.pathname !== '/login') {
        window.history.replaceState({}, '', '/login');
      }
      return;
    }
    if (!resolvedRoute.allowed) {
      toast(resolvedRoute.deniedReason || 'Access restricted for your role.');
    }
    if (window.location.pathname !== resolvedRoute.canonicalPath) {
      window.history.replaceState({}, '', resolvedRoute.canonicalPath);
    }
  }, [healthLoading, isCloudMode, sessionLoading, isSignedIn, resolvedRoute]);

  const handleSignOut = useCallback(async () => {
    if (isCloudMode) {
      try {
        await fetch(resolveApiUrl('/api/auth/sign-out'), {
          method: 'POST',
          headers: await getDesktopAuthHeaders(),
          credentials: 'include',
        });
      } catch {
        // continue local clear
      }
      await setDesktopSessionToken(null, false);
      resetBootstrapEtagCache();
      queryClient.removeQueries({ queryKey: ['cloud-bootstrap'] });
      queryClient.removeQueries({ queryKey: ['live-devices'] });
      queryClient.setQueryData(['auth-session'], { email: null, role: null, name: null });
      await refetchAuthSession();
    }
    signOutLocalProfile();
    window.history.replaceState({}, '', '/login');
    setPathname('/login');
    toast('Signed out cleanly');
  }, [isCloudMode, queryClient, refetchAuthSession, signOutLocalProfile]);

  useEffect(() => {
    if (!isSignedIn) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchSeed('');
        setModal((m) => (m === 'search' ? null : 'search'));
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const navByDigit: Record<string, MainNavId> = {
          '1': 'dashboard',
          '2': 'approvals',
          '3': 'invoices',
          '4': 'stock',
          '5': 'ledgers',
          '6': 'cash',
          '7': 'reporting',
          '8': 'setup',
        };
        if (navByDigit[e.key]) {
          e.preventDefault();
          const target = navByDigit[e.key];
          navigate(target, target === 'invoices' ? { invoiceTab: 'desk' } : undefined);
          return;
        }
        const altKey = e.key.toLowerCase();
        if (altKey === 'n') {
          e.preventDefault();
          navigate('invoices', { invoiceTab: 'builder' });
          return;
        }
        if (altKey === 't') {
          e.preventDefault();
          if (canTransferStock(operatorRole)) {
            setTransferProductId(undefined);
            setModal('transfer');
          } else {
            toast('Access restricted: Only Admin 1 & Admin 2 can transfer stock.');
          }
          return;
        }
      }

      if (isEditableTarget(e.target) || modal) return;

      if (e.key.toLowerCase() === 'b' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (canSeeModule(operatorRole, 'stock', profileVisibility)) {
          e.preventDefault();
          setModal('brand-codes');
        }
      } else if (e.key === '/') {
        e.preventDefault();
        e.stopPropagation();
        setSearchSeed('/');
        window.setTimeout(() => setModal('search'), 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSignedIn, modal, navigate, operatorRole, profileVisibility]);

  const showToast = useCallback((msg: string) => {
    toast(msg);
  }, []);

  const lowStockCount = useMemo(
    () => products.filter((p) => getTotalStock(p) <= p.reorderPoint).length,
    [products]
  );

  const totalUnits = useMemo(
    () => products.reduce((s, p) => s + getTotalStock(p), 0),
    [products]
  );

  const openReceivablesCount = useMemo(
    () =>
      customers.filter((c) => computeCustomerBalance(c, ledgerEntries).netReceivable > 0).length,
    [customers, ledgerEntries]
  );

  const pendingApprovalsCount = useMemo(
    () =>
      registeredDevices.filter((d) => d.status === 'pending').length +
      approvals.filter((a) => a.status === 'pending').length,
    [registeredDevices, approvals]
  );

  const handleManualSyncNow = useCallback(async () => {
    const flushed = await runSyncFlush();
    resetBootstrapEtagCache();
    await Promise.all([refetchCloudBootstrap(), refetchLiveDevices()]);
    if (flushed.status === 'offline') {
      toast('Offline mode — bills are saved locally in IndexedDB.');
    } else if (flushed.remaining > 0) {
      toast(`Synced cloud data · ${flushed.remaining} change(s) pending retry.`);
    } else {
      toast('Cloud synced across all devices.');
    }
  }, [refetchCloudBootstrap, refetchLiveDevices, runSyncFlush]);

  const currentDevice = useMemo(
    () => registeredDevices.find((d) => d.id === currentDeviceId),
    [registeredDevices, currentDeviceId]
  );

  const openInvoiceBuilder = useCallback(() => {
    navigate('invoices', { invoiceTab: 'builder' });
  }, [navigate]);

  const openInvoiceAging = useCallback(() => {
    navigate('invoices', { invoiceTab: 'aging' });
  }, [navigate]);

  const openReceiveBatch = useCallback(() => {
    navigate('stock', { stockTab: 'intake' });
  }, [navigate]);

  const openInvoiceById = useCallback(
    (id: string) => {
      setInvoiceInitialTab('desk');
      setSelectedInvoiceDeepLink(id);
      setInvoiceKeyCounter((c) => c + 1);
      const targetPath = buildRolePath(operatorRole, 'invoices', { invoiceTab: 'desk' });
      setPathname(targetPath);
      if (window.location.pathname !== targetPath) window.history.pushState({}, '', targetPath);
    },
    [operatorRole]
  );

  const openPartyLedger = useCallback(
    (partyId: string) => {
      setLedgerInitialTab('receivables');
      setSelectedLedgerPartyId(partyId);
      setLedgerKeyCounter((c) => c + 1);
      const targetPath = buildRolePath(operatorRole, 'ledgers', { ledgerTab: 'receivables' });
      setPathname(targetPath);
      if (window.location.pathname !== targetPath) window.history.pushState({}, '', targetPath);
    },
    [operatorRole]
  );

  const openTransferModal = useCallback(
    (productId?: string) => {
      if (!canTransferStock(operatorRole)) {
        toast('Access restricted: Only Admin 1 & Admin 2 can transfer stock.');
        return;
      }
      setTransferProductId(productId);
      setModal('transfer');
    },
    [operatorRole]
  );

  const activeNav: MainNavId = routeState === '404' ? 'dashboard' : routeState;

  const headerMap: Record<MainNavId, { breadcrumbs: string[]; title: string }> = {
    dashboard: { breadcrumbs: ['Umair Autos', 'Home'], title: 'Shop Overview' },
    approvals: { breadcrumbs: ['Umair Autos', 'Owner Security', 'Devices'], title: 'Device Approvals & Access' },
    invoices: { breadcrumbs: ['Umair Autos', 'Counter Billing', 'Bills'], title: 'Bills & Invoices' },
    stock: { breadcrumbs: ['Umair Autos', 'Karachi Inventory', 'All Godowns'], title: 'Stock & Godowns' },
    ledgers: { breadcrumbs: ['Umair Autos', 'Cash Flow & Accounts', 'Ledger'], title: 'Ledger, Cash Flow & Bank' },
    cash: { breadcrumbs: ['Umair Autos', 'Physical Drawer', 'Cash'], title: 'Cash Drawer & Expenses' },
    reporting: { breadcrumbs: ['Umair Autos', 'Profit & Loss', 'Reports'], title: 'Profit & Sales Reports' },
    setup: { breadcrumbs: ['Umair Autos', 'Shop Settings', 'Opening Setup'], title: 'Shop Setup & Backups' },
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [routeState]);

  useEffect(() => {
    const pageTitle = !isSignedIn
      ? 'Sign In — Umair Autos ERP (Karachi)'
      : routeState === '404'
        ? 'Page Not Found — Umair Autos ERP (Karachi)'
        : `${headerMap[routeState].title} — Umair Autos ERP (Karachi)`;
    document.title = pageTitle;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) {
      descEl.setAttribute(
        'content',
        !isSignedIn
          ? 'Sign in to Umair Autos Wholesale Radiator Dealer ERP (Karachi).'
          : routeState === '404'
            ? 'Requested module not found in Umair Autos Wholesale Radiator Dealer ERP (Karachi).'
            : `${headerMap[routeState].title} for Umair Autos — Madina Plaza, M.A. Jinnah Road, Karachi (A Maxim Thermal Enterprise).`
      );
    }
  });

  const showLegacyPageHeader = !['dashboard', 'approvals', 'invoices'].includes(activeNav);

  const mobileSecondaryItems: { id: MainNavId; label: string; badge?: number }[] = (
    [
      { id: 'dashboard' as const, label: 'Home' },
      { id: 'invoices' as const, label: 'Bills' },
      { id: 'stock' as const, label: 'Stock', badge: lowStockCount },
      { id: 'ledgers' as const, label: 'Ledger', badge: openReceivablesCount },
      { id: 'cash' as const, label: 'Cash' },
      { id: 'approvals' as const, label: 'Approvals', badge: pendingApprovalsCount },
      { id: 'reporting' as const, label: 'Reports' },
      { id: 'setup' as const, label: 'Setup' },
    ] satisfies { id: MainNavId; label: string; badge?: number }[]
  ).filter((m) => canSeeModule(operatorRole, m.id, profileVisibility));

  useEffect(() => {
    if (!healthLoading && !(isCloudMode && sessionLoading) && !isSignedIn) {
      document.title = 'Sign In — Umair Autos ERP (Karachi)';
    }
  }, [healthLoading, isCloudMode, sessionLoading, isSignedIn]);

  if (healthLoading || (isCloudMode && sessionLoading)) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-4">
        <div className="cadra-card p-6 text-center space-y-2 max-w-sm w-full">
          <img
            src="/brand/umair-autos-logo.png"
            alt="Umair Autos"
            width={200}
            height={32}
            className="h-8 w-auto mx-auto object-contain"
          />
          <p className="text-[12.5px] text-[var(--text-muted)] m-0 pt-2">
            Connecting to Umair Autos Cloud Counter...
          </p>
        </div>
      </div>
    );
  }

  if (!isSignedIn) {
    return (
      <>
        <LoginView
          isCloudMode={isCloudMode}
          onSuccess={(role, email) => {
            resetBootstrapEtagCache();
            useErpStore.setState({ operatorRole: role, authenticatedLocally: true });
            if (email) {
              queryClient.setQueryData(['auth-session'], { email, role });
            }
            const home = getDefaultRouteForRole(role);
            if (home.invoiceTab) {
              setInvoiceInitialTab(home.invoiceTab);
              setInvoiceKeyCounter((c) => c + 1);
            }
            if (home.ledgerTab) {
              setLedgerInitialTab(home.ledgerTab);
              setLedgerKeyCounter((c) => c + 1);
            }
            window.history.replaceState({}, '', home.canonicalPath);
            setPathname(home.canonicalPath);
            void refetchAuthSession();
            void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
            void runSyncFlush();
          }}
        />
        <Toaster position="bottom-right" theme={theme} richColors closeButton />
      </>
    );
  }

  if (currentDevice && currentDevice.status !== 'active') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-4">
        <div className="w-full max-w-md cadra-card p-6 space-y-4">
          <h1 className="text-[18px] font-bold text-[var(--brand-crimson)]">
            {currentDevice.status === 'revoked'
              ? 'Device Access Revoked'
              : 'Waiting for Owner Approval'}
          </h1>
          <p className="text-[12.5px] text-[var(--text-secondary)] m-0">
            Terminal <strong>{currentDevice.deviceName}</strong> ({currentDevice.browserInfo}) is
            currently <strong>{currentDevice.status.toUpperCase()}</strong>. Only{' '}
            <strong>Owner</strong> can approve this terminal from their own device.
          </p>
          {currentDevice.status === 'pending' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const res = requestNewDeviceAccess({
                  deviceName: reqDevName,
                  requestedBy: reqOpName || 'Counter Operator',
                  requestedRole: reqDevRole,
                });
                toast(res.ok ? res.message : res.error);
              }}
              className="space-y-2.5 text-[12px]"
            >
              <input
                type="text"
                required
                value={reqDevName}
                onChange={(e) => setReqDevName(e.target.value)}
                placeholder="Device / Counter Name (e.g. Korangi Counter 2)"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={reqOpName}
                  onChange={(e) => setReqOpName(e.target.value)}
                  placeholder="Your Name"
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
                <select
                  value={reqDevRole}
                  onChange={(e) => setReqDevRole(e.target.value as OperatorRole)}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                >
                  {OPERATOR_ROLES.filter((r) => !isAnyAdmin(r)).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-full bg-[var(--brand-navy)] text-white text-[12.5px] font-semibold cursor-pointer btn-press"
              >
                Send Access Request to Owner
              </button>
            </form>
          )}
          <button
            type="button"
            onClick={() => void queryClient.invalidateQueries({ queryKey: ['live-devices'] })}
            className="w-full py-2 rounded-full border border-[var(--border-subtle)] text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer"
          >
            Check Approval Status
          </button>
          <Toaster position="bottom-right" theme={theme} richColors closeButton />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-24 lg:pb-14">
      <OfflineIndicator />

      <TopNav
        activeNav={activeNav}
        onSelectNav={(id) => {
          if (id === 'invoices') {
            setInvoiceInitialTab('desk');
          }
          navigate(id);
        }}
        onQuickInvoice={openInvoiceBuilder}
        lowStockCount={lowStockCount}
        openReceivablesCount={openReceivablesCount}
        pendingApprovalsCount={pendingApprovalsCount}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenSearch={() => {
          setSearchSeed('');
          setModal('search');
        }}
        onSignOut={() => void handleSignOut()}
        cloudSessionEmail={authSession?.email ?? null}
        cloudRoleLocked={Boolean(authSession?.email)}
        isCloudMode={isCloudMode}
        syncFetching={bootstrapFetching}
        pendingSyncCount={pendingSyncCount}
        lastSyncAt={bootstrapUpdatedAt || null}
        onManualSyncNow={() => void handleManualSyncNow()}
      />

      {/* Mobile & Tablet Horizontal Capsule Strip covering role-allowed routes */}
      <div className="lg:hidden w-full max-w-full px-3 sm:px-6 py-1.5 overflow-x-auto no-scrollbar flex items-center gap-1.5 no-print">
        {mobileSecondaryItems.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => navigate(m.id)}
            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors ${
              routeState === m.id
                ? 'bg-[var(--brand-crimson)] text-white'
                : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
            }`}
          >
            <span>{m.label}</span>
            {m.badge !== undefined && m.badge > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-[10px] tabular-nums">
                {m.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      <FloatingDock
        theme={theme}
        canBill={canSeeModule(operatorRole, 'invoices', profileVisibility)}
        canTransfer={canTransferStock(operatorRole)}
        canStock={canSeeModule(operatorRole, 'stock', profileVisibility)}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenSearch={() => {
          setSearchSeed('');
          setModal('search');
        }}
        onQuickInvoice={openInvoiceBuilder}
        onOpenTransfer={() => openTransferModal()}
        onOpenGodams={() => navigate('stock', { stockTab: 'godams' })}
        onOpenBrandCodes={() => setModal('brand-codes')}
      />

      <main id="main-content" className="w-full max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-10 xl:pl-16 pt-2 pb-24 lg:pb-10">
        <Suspense
          fallback={
            <div className="cadra-card p-6 text-[13px] text-[var(--text-muted)]">
              Loading module...
            </div>
          }
        >
          {routeState === '404' ? (
            <NotFoundView
              onGoHome={() => {
                const home = getDefaultRouteForRole(operatorRole);
                navigate(home.nav, {
                  invoiceTab: home.invoiceTab,
                  ledgerTab: home.ledgerTab,
                });
              }}
            />
          ) : (
            <>
              {showLegacyPageHeader && (
                <PageHeader
                  breadcrumbs={headerMap[activeNav].breadcrumbs}
                  title={headerMap[activeNav].title}
                  lowStockCount={lowStockCount}
                  totalUnits={totalUnits}
                  totalSkus={products.length}
                  warehouseCount={warehouses.length}
                />
              )}

              {!canSeeModule(operatorRole, activeNav, profileVisibility) ? (
                <div className="cadra-card p-8 text-center space-y-2">
                  <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
                    Section Hidden by Owner
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-muted)] m-0">
                    Ask Owner to enable this module in Approvals → Profile Permissions if needed.
                  </p>
                </div>
              ) : (
                <>
              {routeState === 'dashboard' && (
                <DashboardView
                  onNavigate={(nav) => navigate(nav, nav === 'stock' ? { stockTab: 'godams' } : undefined)}
                  onOpenAging={openInvoiceAging}
                  onOpenInvoice={openInvoiceById}
                  onOpenPartyLedger={openPartyLedger}
                  onQuickInvoice={openInvoiceBuilder}
                  onOpenReceiveBatch={openReceiveBatch}
                  onOpenQuickModal={setQuickCreateModal}
                  onOpenTransfer={() => openTransferModal()}
                />
              )}
              {routeState === 'approvals' && <ApprovalsView onShowToast={showToast} />}
              {routeState === 'invoices' && (
                <InvoiceView
                  key={invoiceKeyCounter}
                  initialTab={resolvedRoute.invoiceTab ?? invoiceInitialTab}
                  initialInvoiceId={selectedInvoiceDeepLink}
                  onShowToast={showToast}
                />
              )}
              {routeState === 'stock' && (
                <InventoryView
                  key={stockKeyCounter}
                  initialSubTab={resolvedRoute.stockTab ?? stockInitialTab}
                  onOpenTransfer={(pid) => openTransferModal(pid)}
                  onOpenQuickModal={setQuickCreateModal}
                  onShowToast={showToast}
                />
              )}
              {routeState === 'ledgers' && (
                <LedgerView
                  key={ledgerKeyCounter}
                  initialPartyId={selectedLedgerPartyId}
                  initialTab={resolvedRoute.ledgerTab ?? ledgerInitialTab}
                  onOpenInvoice={
                    canSeeModule(operatorRole, 'invoices', profileVisibility)
                      ? openInvoiceById
                      : undefined
                  }
                  onOpenQuickModal={setQuickCreateModal}
                  onShowToast={showToast}
                />
              )}
              {routeState === 'cash' && <CashExpenseView onShowToast={showToast} />}
              {routeState === 'reporting' && <ReportingView onShowToast={showToast} />}
              {routeState === 'setup' && (
                <SetupOpeningView
                  onShowToast={showToast}
                  cloudRoleLocked={Boolean(authSession?.email)}
                />
              )}
                </>
              )}
            </>
          )}
        </Suspense>
      </main>

      <MobileBottomNav
        activeNav={activeNav}
        pendingApprovalsCount={pendingApprovalsCount}
        onSelectNav={(nav) => navigate(nav)}
      />

      {modal && (
        <AppModals
          key={`${modal}-${searchSeed}`}
          modal={modal}
          initialSearchQuery={modal === 'search' ? searchSeed : ''}
          transferProductId={transferProductId}
          onClose={() => {
            setTransferProductId(undefined);
            setSearchSeed('');
            setModal(null);
          }}
          onNavigate={(nav, sub) => navigate(nav, sub)}
          onQuickInvoice={openInvoiceBuilder}
          onOpenInvoice={openInvoiceById}
          onOpenPartyLedger={openPartyLedger}
          onOpenQuickModal={setQuickCreateModal}
          onOpenTransfer={() => openTransferModal()}
          onOpenBrandCodes={() => setModal('brand-codes')}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onSignOut={() => void handleSignOut()}
          onShowToast={showToast}
        />
      )}

      <QuickCreateModals
        type={quickCreateModal}
        onClose={() => setQuickCreateModal(null)}
        onShowToast={showToast}
      />

      {isMainAdmin(operatorRole) &&
        (() => {
          const pendingPopup = registeredDevices.find(
            (d) => d.status === 'pending' && !dismissedPendingIds.includes(d.id)
          );
          if (!pendingPopup) return null;
          return (
            <div className="fixed bottom-5 right-5 z-50 w-full max-w-sm cadra-card p-4 border-2 border-[var(--brand-crimson)] shadow-[var(--shadow-dock)] space-y-2.5 animate-[modalIn_180ms_ease-out] no-print">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--brand-crimson)]">
                    New Device Access Request
                  </div>
                  <div className="text-[14px] font-bold text-[var(--text-primary)]">
                    {pendingPopup.deviceName}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-secondary)]">
                    User: <strong>{pendingPopup.requestedBy}</strong> ·{' '}
                    {ROLE_LABELS[pendingPopup.requestedRole]}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDismissedPendingIds((prev) => [...prev, pendingPopup.id])}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Later
                </button>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await decideDeviceAccess(pendingPopup.id, 'active');
                    toast(res.ok ? res.message : res.error);
                  }}
                  className="flex-1 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white text-[11.5px] font-semibold cursor-pointer"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await decideDeviceAccess(pendingPopup.id, 'revoked');
                    toast(res.ok ? res.message : res.error);
                  }}
                  className="px-3 py-1.5 rounded-full border border-[var(--brand-crimson)]/40 text-[var(--brand-crimson)] text-[11.5px] font-semibold cursor-pointer"
                >
                  Reject
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = deleteDevice(pendingPopup.id);
                    toast(res.ok ? res.message : res.error);
                  }}
                  className="px-3 py-1.5 rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[11.5px] font-semibold cursor-pointer"
                >
                  Delete
                </button>
              </div>
            </div>
          );
        })()}

      <Toaster position="bottom-right" theme={theme} richColors closeButton />
    </div>
  );
}

export default App;
