import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, EyeSlash } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { useErpStore } from './store/useErpStore';
import { getTotalStock } from './engine/inventory';
import { computeCustomerBalance } from './engine/ledger';
import { fetchApiHealth, fetchAuthSession, fetchCloudBootstrap } from './lib/apiClient';
import { sweepUnbackedInvoices, type FullErpBackupPayload } from './utils/autoBackup';
import { subscribeCrossTabSecurity } from './utils/authSecurity';
import {
  canSeeModule,
  normalizeOperatorRole,
  OPERATOR_ROLES,
  OperatorRole,
  PROFILE_CLOUD_EMAILS,
  ROLE_LABELS,
} from './schemas/erpSchemas';
import { registerSyncFlushListener } from './utils/safeSync';
import { MainNavId, TopNav } from './components/TopNav';
import { FloatingDock } from './components/FloatingDock';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import { VersionGate } from './components/VersionGate';
import { PageHeader } from './components/PageHeader';
import { AppModals, ModalType } from './components/AppModals';
import { QuickCreateModals, QuickCreateType } from './components/QuickCreateModals';
import { AuthModal } from './components/AuthModal';
import { isEditableTarget } from './utils/keyboard';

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

const NAV_PATHS: Record<MainNavId, string> = {
  dashboard: '/',
  approvals: '/approvals',
  invoices: '/invoices',
  stock: '/stock',
  ledgers: '/ledgers',
  cash: '/cash',
  reporting: '/reporting',
  setup: '/setup',
};

function resolveNavFromPath(pathname: string): MainNavId | '404' {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const entry = (Object.entries(NAV_PATHS) as [MainNavId, string][]).find(([, p]) => p === clean);
  return entry ? entry[0] : '404';
}

export function App() {
  const {
    warehouses,
    products,
    customers,
    ledgerEntries,
    registeredDevices,
    currentDeviceId,
    operatorRole,
    profileVisibility,
    authenticatedLocally,
    authenticateLocalProfile,
    ensureCurrentDeviceRegistered,
    requestNewDeviceAccess,
    decideDeviceAccess,
    deleteDevice,
    hydrateFromCloud,
    refreshSyncCount,
    runSyncFlush,
  } = useErpStore();
  const queryClient = useQueryClient();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [gateRole, setGateRole] = useState<OperatorRole>('admin_1');
  const [gatePassword, setGatePassword] = useState('');
  const [showGatePassword, setShowGatePassword] = useState(false);
  const [gateBusy, setGateBusy] = useState(false);
  const [reqDevName, setReqDevName] = useState(() => useErpStore.getState().deviceName);
  const [reqOpName, setReqOpName] = useState('');
  const [reqDevRole, setReqDevRole] = useState<OperatorRole>('admin_2');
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

  // Live 12s poll for device registration/approvals across terminals
  const { data: liveDevices } = useQuery({
    queryKey: ['live-devices'],
    queryFn: async () => {
      const res = await fetch('/api/erp/devices', { cache: 'no-store', credentials: 'include' });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        ok?: boolean;
        devices?: import('./schemas/erpSchemas').RegisteredDevice[];
      };
      return json.ok && Array.isArray(json.devices) ? json.devices : null;
    },
    enabled: isCloudMode && Boolean(authSession?.email),
    refetchInterval: 12_000,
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
        void refetchAuthSession();
        void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
        toast(reason);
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

  const [routeState, setRouteState] = useState<MainNavId | '404'>(() =>
    resolveNavFromPath(window.location.pathname)
  );
  const [stockInitialTab, setStockInitialTab] = useState<'stock' | 'godams' | 'intake' | 'new-sku'>(
    'stock'
  );
  const [modal, setModal] = useState<ModalType>(null);
  const [quickCreateModal, setQuickCreateModal] = useState<QuickCreateType>(null);
  const [invoiceInitialTab, setInvoiceInitialTab] = useState<'desk' | 'builder' | 'aging'>('desk');
  const [selectedInvoiceDeepLink, setSelectedInvoiceDeepLink] = useState<string | undefined>(undefined);
  const [invoiceKeyCounter, setInvoiceKeyCounter] = useState(0);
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
    const onPop = () => setRouteState(resolveNavFromPath(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    registerSyncFlushListener((res) => {
      useErpStore.setState({ pendingSyncCount: res.remaining });
      if (res.flushed > 0) {
        void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
      }
    });
    return () => registerSyncFlushListener(null);
  }, [queryClient]);

  useEffect(() => {
    void refreshSyncCount();
    const handleAutoSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const latestInvoices = useErpStore.getState().invoices;
      void sweepUnbackedInvoices(latestInvoices);
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void runSyncFlush().then((res) => {
          if (res.flushed > 0) {
            void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
          }
        });
      }
    };
    handleAutoSync();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') handleAutoSync();
    };
    window.addEventListener('online', handleAutoSync);
    document.addEventListener('visibilitychange', handleVisibility);
    const interval = window.setInterval(handleAutoSync, 60_000);
    return () => {
      window.removeEventListener('online', handleAutoSync);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(interval);
    };
  }, [queryClient, refreshSyncCount, runSyncFlush]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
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
          if (target === 'invoices') {
            setInvoiceInitialTab('desk');
            setSelectedInvoiceDeepLink(undefined);
            setInvoiceKeyCounter((c) => c + 1);
          }
          setRouteState(target);
          const p = NAV_PATHS[target];
          if (window.location.pathname !== p) window.history.pushState({}, '', p);
          return;
        }
        const altKey = e.key.toLowerCase();
        if (altKey === 'n') {
          e.preventDefault();
          setInvoiceInitialTab('builder');
          setSelectedInvoiceDeepLink(undefined);
          setInvoiceKeyCounter((c) => c + 1);
          setRouteState('invoices');
          if (window.location.pathname !== '/invoices') window.history.pushState({}, '', '/invoices');
          return;
        }
        if (altKey === 't') {
          e.preventDefault();
          setTransferProductId(undefined);
          setModal('transfer');
          return;
        }
      }

      if (isEditableTarget(e.target) || modal) return;

      if (e.key.toLowerCase() === 'b' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setModal('brand-codes');
      } else if (e.key === '/' && routeState !== 'stock' && routeState !== 'invoices') {
        e.preventDefault();
        e.stopPropagation();
        window.setTimeout(() => setModal('search'), 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal, routeState]);

  const navigate = useCallback(
    (nav: MainNavId, stockTab: 'stock' | 'godams' | 'intake' | 'new-sku' = 'stock') => {
      if (nav === 'stock') setStockInitialTab(stockTab);
      setRouteState(nav);
      const targetPath = NAV_PATHS[nav];
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    },
    []
  );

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
    () => registeredDevices.filter((d) => d.status === 'pending').length,
    [registeredDevices]
  );

  const currentDevice = useMemo(
    () => registeredDevices.find((d) => d.id === currentDeviceId),
    [registeredDevices, currentDeviceId]
  );

  const openInvoiceBuilder = useCallback(() => {
    setInvoiceInitialTab('builder');
    setSelectedInvoiceDeepLink(undefined);
    setInvoiceKeyCounter((c) => c + 1);
    navigate('invoices');
  }, [navigate]);

  const openInvoiceAging = useCallback(() => {
    setInvoiceInitialTab('aging');
    setSelectedInvoiceDeepLink(undefined);
    setInvoiceKeyCounter((c) => c + 1);
    navigate('invoices');
  }, [navigate]);

  const openReceiveBatch = useCallback(() => {
    navigate('stock', 'intake');
  }, [navigate]);

  const openInvoiceById = useCallback(
    (id: string) => {
      setInvoiceInitialTab('desk');
      setSelectedInvoiceDeepLink(id);
      setInvoiceKeyCounter((c) => c + 1);
      navigate('invoices');
    },
    [navigate]
  );

  const openPartyLedger = useCallback(
    (partyId: string) => {
      setSelectedLedgerPartyId(partyId);
      setLedgerKeyCounter((c) => c + 1);
      navigate('ledgers');
    },
    [navigate]
  );

  const openTransferModal = useCallback((productId?: string) => {
    setTransferProductId(productId);
    setModal('transfer');
  }, []);

  const activeNav: MainNavId = routeState === '404' ? 'dashboard' : routeState;

  const headerMap: Record<MainNavId, { breadcrumbs: string[]; title: string }> = {
    dashboard: { breadcrumbs: ['Umair Autos', 'Home'], title: 'Shop Overview' },
    approvals: { breadcrumbs: ['Umair Autos', 'ADMIN 1 Security', 'Devices'], title: 'Device Approvals & Access' },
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
    const pageTitle =
      routeState === '404'
        ? 'Page Not Found — Umair Autos ERP (Karachi)'
        : `${headerMap[routeState].title} — Umair Autos ERP (Karachi)`;
    document.title = pageTitle;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) {
      descEl.setAttribute(
        'content',
        routeState === '404'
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

  const isSignedIn = isCloudMode ? Boolean(authSession?.email) : authenticatedLocally;
  if (!isSignedIn) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-4">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setGateBusy(true);
            try {
              if (isCloudMode) {
                const res = await fetch('/api/auth/sign-in/email', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-Device-Name': useErpStore.getState().deviceName,
                  },
                  credentials: 'include',
                  body: JSON.stringify({
                    email: PROFILE_CLOUD_EMAILS[gateRole],
                    password: gatePassword,
                  }),
                });
                const json = (await res.json().catch(() => ({}))) as {
                  message?: string;
                  error?: string;
                };
                if (!res.ok) {
                  toast(json.message || json.error || 'Incorrect password for selected profile.');
                  return;
                }
                useErpStore.setState({ operatorRole: gateRole, authenticatedLocally: true });
                setGatePassword('');
                await refetchAuthSession();
                await queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
                void runSyncFlush();
                toast(`Signed in to Neon Cloud as ${ROLE_LABELS[gateRole]}`);
                return;
              }
              const res = await authenticateLocalProfile(gateRole, gatePassword);
              if (res.ok) {
                setGatePassword('');
                toast(res.message);
              } else {
                toast(res.error);
              }
            } catch {
              toast('Network error contacting authentication service');
            } finally {
              setGateBusy(false);
            }
          }}
          className="w-full max-w-md cadra-card p-6 space-y-4"
        >
          <div className="text-center space-y-1">
            <img
              src="/brand/umair-autos-logo.png"
              alt="Umair Autos"
              width={200}
              height={32}
              className="h-8 w-auto mx-auto object-contain"
            />
            <h1 className="text-[18px] font-bold pt-2">Umair Autos ERP Login</h1>
            <p className="text-[12px] text-[var(--text-muted)] m-0">
              {isCloudMode
                ? 'Sign in with your profile to sync live with Neon Postgres'
                : 'Select your profile and enter password to open counter session'}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {OPERATOR_ROLES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setGateRole(r)}
                className={`py-2 px-2 rounded-xl text-[11px] font-semibold cursor-pointer border ${
                  gateRole === r
                    ? 'bg-[var(--brand-navy)] text-white border-[var(--brand-navy)]'
                    : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                {ROLE_LABELS[r]}
              </button>
            ))}
          </div>
          <div className="relative">
            <input
              type={showGatePassword ? 'text' : 'password'}
              required
              autoFocus
              value={gatePassword}
              onChange={(e) => setGatePassword(e.target.value)}
              placeholder="Enter Profile Password"
              className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
            />
            <button
              type="button"
              onClick={() => setShowGatePassword((v) => !v)}
              aria-label={showGatePassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {showGatePassword ? <EyeSlash size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <button
            type="submit"
            disabled={gateBusy}
            className="w-full py-2.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] disabled:opacity-50 text-white text-[13px] font-semibold cursor-pointer btn-press"
          >
            {gateBusy ? 'Signing In...' : `Sign In as ${ROLE_LABELS[gateRole]}`}
          </button>
          <Toaster position="bottom-right" theme={theme} richColors closeButton />
        </form>
      </div>
    );
  }

  if (currentDevice && currentDevice.status !== 'active') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-4">
        <div className="w-full max-w-md cadra-card p-6 space-y-4">
          <h1 className="text-[18px] font-bold text-[var(--brand-crimson)]">
            {currentDevice.status === 'revoked'
              ? 'Device Access Revoked'
              : 'Waiting for ADMIN 1 Approval'}
          </h1>
          <p className="text-[12.5px] text-[var(--text-secondary)] m-0">
            Terminal <strong>{currentDevice.deviceName}</strong> ({currentDevice.browserInfo}) is
            currently <strong>{currentDevice.status.toUpperCase()}</strong>. Only{' '}
            <strong>ADMIN 1 (Main)</strong> can approve this terminal from their own device.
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
                  {OPERATOR_ROLES.filter((r) => r !== 'admin_1').map((r) => (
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
                Send Access Request to ADMIN 1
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
        onOpenSearch={() => setModal('search')}
        onOpenAuth={() => setAuthModalOpen(true)}
        cloudSessionEmail={authSession?.email ?? null}
        cloudRoleLocked={Boolean(authSession?.email)}
      />

      {/* Mobile & Tablet Horizontal Capsule Strip covering all 9 routes */}
      <div className="lg:hidden px-4 py-1.5 overflow-x-auto no-scrollbar flex items-center gap-1.5 no-print">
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
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenSearch={() => setModal('search')}
        onQuickInvoice={openInvoiceBuilder}
        onOpenTransfer={() => openTransferModal()}
        onOpenGodams={() => navigate('stock', 'godams')}
        onOpenBrandCodes={() => setModal('brand-codes')}
      />

      <main id="main-content" className="w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-10 xl:pl-16 pt-2">
        <Suspense
          fallback={
            <div className="cadra-card p-6 text-[13px] text-[var(--text-muted)]">
              Loading module...
            </div>
          }
        >
          {routeState === '404' ? (
            <NotFoundView
              onGoHome={() => navigate('dashboard')}
              onNavigate={(nav) => navigate(nav)}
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
                    Section Hidden by ADMIN 1 (Main)
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-muted)] m-0">
                    Ask ADMIN 1 to enable this module in Approvals → Profile Permissions if needed.
                  </p>
                </div>
              ) : (
                <>
              {routeState === 'dashboard' && (
                <DashboardView
                  onNavigate={(nav) => navigate(nav, nav === 'stock' ? 'godams' : 'stock')}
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
                  initialTab={invoiceInitialTab}
                  initialInvoiceId={selectedInvoiceDeepLink}
                  onShowToast={showToast}
                />
              )}
              {routeState === 'stock' && (
                <InventoryView
                  key={stockInitialTab}
                  initialSubTab={stockInitialTab}
                  onOpenTransfer={(pid) => openTransferModal(pid)}
                  onOpenQuickModal={setQuickCreateModal}
                  onShowToast={showToast}
                />
              )}
              {routeState === 'ledgers' && (
                <LedgerView
                  key={ledgerKeyCounter}
                  initialPartyId={selectedLedgerPartyId}
                  onOpenInvoice={openInvoiceById}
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
      <VersionGate />

      {modal && (
        <AppModals
          key={modal}
          modal={modal}
          transferProductId={transferProductId}
          onClose={() => {
            setTransferProductId(undefined);
            setModal(null);
          }}
          onNavigate={(nav) => navigate(nav)}
          onQuickInvoice={openInvoiceBuilder}
          onOpenInvoice={openInvoiceById}
          onOpenPartyLedger={openPartyLedger}
          onShowToast={showToast}
        />
      )}

      <QuickCreateModals
        type={quickCreateModal}
        onClose={() => setQuickCreateModal(null)}
        onShowToast={showToast}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        cloudConnected={apiHealth?.mode === 'neon-postgres'}
        sessionEmail={authSession?.email ?? null}
        onAuthUpdated={() => {
          void refetchAuthSession();
          void queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
        }}
        onShowToast={showToast}
      />

      {operatorRole === 'admin_1' &&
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
