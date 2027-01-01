import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PillElement, slidePill } from '../utils/pillMotion';
import { useErpStore } from '../store/useErpStore';
import { computeInvoiceAgingSummary } from '../engine/analytics';
import { canSeeModule, isAnyAdmin, isMainAdmin, ROLE_LABELS } from '../schemas/erpSchemas';
import { CURRENT_APP_VERSION } from '../utils/versionEnforcer';
import {
  ArrowsClockwise,
  Bell,
  BookOpen,
  ChartLineUp,
  CheckCircle,
  CheckSquare,
  Coins,
  Desktop,
  FileText,
  House,
  MagnifyingGlass,
  Moon,
  Package,
  Plus,
  SignOut,
  Sun,
  UserCheck,
  Warning,
} from '@phosphor-icons/react';

export type MainNavId =
  | 'dashboard'
  | 'approvals'
  | 'invoices'
  | 'stock'
  | 'ledgers'
  | 'cash'
  | 'reporting'
  | 'setup';

interface TopNavProps {
  activeNav: MainNavId;
  onSelectNav: (id: MainNavId) => void;
  onQuickInvoice: () => void;
  lowStockCount: number;
  openReceivablesCount: number;
  pendingApprovalsCount: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenSearch: () => void;
  onSignOut?: () => void;
  cloudSessionEmail?: string | null;
  cloudRoleLocked?: boolean;
  isCloudMode?: boolean;
  syncFetching?: boolean;
  pendingSyncCount?: number;
  lastSyncAt?: number | null;
  onManualSyncNow?: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  activeNav,
  onSelectNav,
  onQuickInvoice,
  lowStockCount,
  openReceivablesCount,
  pendingApprovalsCount,
  theme,
  onToggleTheme,
  onOpenSearch,
  onSignOut,
  cloudSessionEmail,
  cloudRoleLocked = false,
  isCloudMode = false,
  syncFetching = false,
  pendingSyncCount = 0,
  lastSyncAt = null,
  onManualSyncNow,
}) => {
  const {
    warehouses,
    operatorRole,
    profileVisibility,
    deviceName,
    ownerAlerts,
    invoices,
    customers,
    ledgerEntries,
    markAlertRead,
    markAllAlertsRead,
  } = useErpStore();
  const canBill = canSeeModule(operatorRole, 'invoices', profileVisibility);

  const unreadAlerts = useMemo(
    () => ownerAlerts.filter((a) => !a.read),
    [ownerAlerts]
  );

  const overdueCreditCount = useMemo(() => {
    const aging = computeInvoiceAgingSummary({ invoices, customers, ledgerEntries });
    return aging.overdueCount;
  }, [invoices, customers, ledgerEntries]);

  const [notifOpen, setNotifOpen] = useState(false);
  const navBoxRef = useRef<HTMLDivElement>(null);
  const navPillRef = useRef<PillElement>(null);
  const navBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const isFirstNavRender = useRef(true);

  useLayoutEffect(() => {
    const target = navBtnRefs.current[activeNav];
    if (navPillRef.current && navBoxRef.current && target) {
      slidePill(navPillRef.current, navBoxRef.current, target, !isFirstNavRender.current, 999);
      isFirstNavRender.current = false;
    }
  }, [activeNav]);

  const allNavItems: {
    id: MainNavId;
    label: string;
    icon: (active: boolean) => React.ReactNode;
    badge?: number;
  }[] = [
    {
      id: 'dashboard',
      label: 'Home',
      icon: (active) => <House size={15} weight={active ? 'fill' : 'regular'} />,
    },
    {
      id: 'invoices',
      label: 'Bills',
      icon: (active) => <FileText size={15} weight={active ? 'fill' : 'regular'} />,
    },
    {
      id: 'stock',
      label: 'Stock',
      icon: (active) => <Package size={15} weight={active ? 'fill' : 'regular'} />,
      badge: lowStockCount,
    },
    {
      id: 'ledgers',
      label: 'Ledger',
      icon: (active) => <BookOpen size={15} weight={active ? 'fill' : 'regular'} />,
      badge: openReceivablesCount,
    },
    {
      id: 'cash',
      label: 'Cash',
      icon: (active) => <Coins size={15} weight={active ? 'fill' : 'regular'} />,
    },
    {
      id: 'approvals',
      label: 'Approvals',
      icon: (active) => <CheckSquare size={15} weight={active ? 'fill' : 'regular'} />,
      badge: pendingApprovalsCount,
    },
    {
      id: 'reporting',
      label: 'Reports',
      icon: (active) => <ChartLineUp size={15} weight={active ? 'fill' : 'regular'} />,
    },
  ];
  const navItems = allNavItems.filter((item) =>
    canSeeModule(operatorRole, item.id, profileVisibility)
  );

  return (
    <header className="w-full max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-10 pt-3 sm:pt-3.5 pb-2.5 flex items-center justify-between gap-2 sm:gap-3">
      <button
        type="button"
        onClick={() =>
          onSelectNav(
            isAnyAdmin(operatorRole)
              ? 'dashboard'
              : operatorRole === 'accountant'
                ? 'ledgers'
                : 'invoices'
          )
        }
        className="flex items-center gap-2 text-left cursor-pointer group min-w-0 shrink"
        aria-label="Umair Autos Home"
      >
        <img
          src={theme === 'dark' ? '/brand/umair-autos-logo-dark.png' : '/brand/umair-autos-logo.png'}
          alt="Umair Autos — Wholesale Radiator Dealer"
          width={222}
          height={32}
          className="h-5 sm:h-8 max-w-[116px] sm:max-w-none w-auto object-contain object-left transition-transform duration-150 group-active:scale-95"
        />
      </button>

      {/* Invelo-inspired Dark Floating Capsule Bar with Sliding Crimson Active Pill */}
      <nav aria-label="Primary navigation" className="hidden lg:block">
        <div
          ref={navBoxRef}
          className="relative flex items-center gap-0.5 p-1 rounded-full bg-[var(--brand-navy)] dark:bg-[#191d27] border border-white/10 shadow-[var(--shadow-pill)]"
        >
          <div
            ref={navPillRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full bg-[var(--brand-crimson)]"
            style={{ clipPath: 'inset(0 100% 0 0 round 999px)' }}
          />
          {navItems.map((item) => {
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  navBtnRefs.current[item.id] = el;
                }}
                type="button"
                onClick={() => onSelectNav(item.id)}
                title={item.label}
                aria-current={isActive ? 'page' : undefined}
                className={`relative z-10 h-8 rounded-full flex items-center gap-1 px-2 text-[11.5px] font-semibold cursor-pointer transition-colors ${
                  isActive ? 'text-white' : 'text-slate-200 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  {item.icon(isActive)}
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`min-w-[16px] h-[16px] px-1 rounded-full text-[9.5px] font-bold flex items-center justify-center tabular-nums leading-none ${
                      isActive
                        ? 'bg-white/25 text-white'
                        : 'bg-[var(--brand-crimson)] text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="flex items-center gap-1 shrink-0 relative">
        {canBill && (
          <button
            type="button"
            onClick={onQuickInvoice}
            className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[11.5px] font-semibold shadow-[var(--shadow-pill)] cursor-pointer btn-press whitespace-nowrap"
          >
            <Plus size={13} weight="bold" />
            <span>New Invoice</span>
          </button>
        )}

        {isCloudMode && onManualSyncNow && (() => {
          const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
          const timeLabel = lastSyncAt
            ? new Date(lastSyncAt).toLocaleTimeString('en-PK', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })
            : 'connecting';
          const statusTitle = isOffline
            ? 'Offline — changes saved on this device. Click to retry.'
            : pendingSyncCount > 0
              ? `${pendingSyncCount} change(s) pending sync. Click to refresh.`
              : `Synced automatically every 5s · Last updated ${timeLabel}. Click to refresh.`;
          return (
            <button
              type="button"
              onClick={onManualSyncNow}
              title={statusTitle}
              aria-label={statusTitle}
              className={`hidden sm:inline-flex items-center gap-1 h-8 px-2 rounded-full border text-[10px] font-semibold cursor-pointer btn-press whitespace-nowrap ${
                isOffline
                  ? 'bg-[var(--brand-crimson-soft)] border-[var(--brand-crimson)]/40 text-[var(--brand-crimson)]'
                  : pendingSyncCount > 0
                    ? 'bg-[var(--accent-amber)]/15 border-[var(--accent-amber)]/40 text-[var(--accent-amber)]'
                    : 'bg-[var(--accent-emerald-soft)] border-[var(--accent-emerald)]/30 text-[var(--accent-emerald)]'
              }`}
            >
              {syncFetching || pendingSyncCount > 0 ? (
                <ArrowsClockwise size={12} weight="bold" className="animate-spin shrink-0" />
              ) : (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isOffline ? 'bg-[var(--brand-crimson)]' : 'bg-[var(--accent-emerald)]'
                  }`}
                />
              )}
              <span className="hidden sm:inline tabular-nums">
                {isOffline
                  ? 'Offline'
                  : pendingSyncCount > 0
                    ? `${pendingSyncCount} pending`
                    : 'Synced'}
              </span>
            </button>
          );
        })()}

        <button
          type="button"
          onClick={() => {
            if (isMainAdmin(operatorRole)) onSelectNav('setup');
          }}
          title={`Umair Autos ERP v${CURRENT_APP_VERSION}${isMainAdmin(operatorRole) ? ' — Click to check for updates' : ''}`}
          className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-mono font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
        >
          v{CURRENT_APP_VERSION}
        </button>

        <span
          title={`Signed in as ${ROLE_LABELS[operatorRole]} · v${CURRENT_APP_VERSION}${cloudRoleLocked ? ' (cloud session)' : ''}`}
          className={`hidden xl:inline-flex items-center gap-1 px-2 py-1.5 rounded-full border text-[10.5px] font-semibold whitespace-nowrap ${
            isAnyAdmin(operatorRole)
              ? 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)]'
              : 'bg-[var(--accent-amber)]/20 border-[var(--accent-amber)] text-[var(--accent-amber)]'
          }`}
        >
          <UserCheck size={12} weight="bold" />
          <span>
            {operatorRole === 'admin1'
              ? 'Admin 1'
              : operatorRole === 'admin2'
                ? 'Admin 2'
                : operatorRole === 'counter'
                  ? 'Cashier'
                  : 'Accountant'}
          </span>
        </span>

        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search (Ctrl+K)"
          className="xl:hidden w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-pill)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer btn-press"
        >
          <MagnifyingGlass size={15} />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle theme"
          className="xl:hidden w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-pill)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer btn-press"
        >
          {theme === 'light' ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        {isAnyAdmin(operatorRole) && (
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            aria-label="Notifications"
            className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-pill)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer btn-press"
          >
            <Bell size={16} />
            {(lowStockCount > 0 ||
              openReceivablesCount > 0 ||
              pendingApprovalsCount > 0 ||
              unreadAlerts.length > 0 ||
              overdueCreditCount > 0) && (
              <span className="absolute top-1.5 right-2 sm:top-2 sm:right-2.5 w-1.5 h-1.5 rounded-full bg-[var(--brand-crimson)]" />
            )}
          </button>
        )}

        {notifOpen && isAnyAdmin(operatorRole) && (
          <div className="absolute right-0 top-11 z-40 w-[min(22rem,calc(100vw-24px))] cadra-card p-3.5 shadow-[var(--shadow-tooltip)]">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--border-subtle)]">
              <div>
                <span className="text-[12.5px] font-semibold text-[var(--text-primary)] block">
                  Owner Activity &amp; Shop Alerts
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                  <Desktop size={11} />
                  Terminal: <strong className="text-[var(--text-primary)]">{deviceName}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                {unreadAlerts.length > 0 && (
                  <button
                    type="button"
                    onClick={markAllAlertsRead}
                    className="text-[10.5px] font-semibold text-[var(--accent-blue)] hover:underline cursor-pointer"
                  >
                    Mark read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="space-y-1.5 text-[12px] max-h-80 overflow-y-auto pr-0.5">
              {overdueCreditCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectNav('invoices');
                    setNotifOpen(false);
                  }}
                  className="w-full text-left flex items-start gap-2.5 p-2 rounded-xl bg-[var(--brand-crimson-soft)]/60 hover:bg-[var(--brand-crimson-soft)] cursor-pointer"
                >
                  <Warning size={15} weight="fill" className="text-[var(--brand-crimson)] mt-0.5 shrink-0" />
                  <div>
                    <div className="font-semibold text-[var(--brand-crimson)]">
                      {overdueCreditCount} overdue credit bill{overdueCreditCount > 1 ? 's' : ''} past due
                    </div>
                    <div className="text-[10.5px] text-[var(--text-secondary)]">
                      Decided payment time exceeded · Open Invoice Desk
                    </div>
                  </div>
                </button>
              )}

              {ownerAlerts.slice(0, 5).map((al) => (
                <div
                  key={al.id}
                  onClick={() => markAlertRead(al.id)}
                  className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                    al.read
                      ? 'bg-[var(--bg-surface-subtle)]/50 border-transparent opacity-70'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-semibold text-[11.5px] text-[var(--text-primary)] truncate">
                      {al.title}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full bg-[var(--brand-navy)]/10 dark:bg-white/10 text-[9px] font-bold text-[var(--text-secondary)] shrink-0">
                      {al.deviceName}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)] truncate mt-0.5">
                    {al.detail}
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={() => {
                  onSelectNav('approvals');
                  setNotifOpen(false);
                }}
                className="w-full text-left flex items-start gap-2.5 p-2 rounded-xl hover:bg-[var(--bg-surface-subtle)] cursor-pointer"
              >
                <CheckSquare size={15} weight="fill" className="text-[var(--accent-blue)] mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium text-[var(--text-primary)]">
                    {pendingApprovalsCount} pending owner approvals
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Review discounts, bilty vouchers &amp; stock write-offs
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectNav('stock');
                  setNotifOpen(false);
                }}
                className="w-full text-left flex items-start gap-2.5 p-2 rounded-xl hover:bg-[var(--bg-surface-subtle)] cursor-pointer"
              >
                <Warning size={15} weight="fill" className="text-[var(--brand-crimson)] mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium text-[var(--text-primary)]">
                    {lowStockCount} SKUs at or below reorder point
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Check all {warehouses.length} warehouses and receive batches
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectNav('ledgers');
                  setNotifOpen(false);
                }}
                className="w-full text-left flex items-start gap-2.5 p-2 rounded-xl hover:bg-[var(--bg-surface-subtle)] cursor-pointer"
              >
                <CheckCircle size={15} weight="fill" className="text-[var(--accent-emerald)] mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium text-[var(--text-primary)]">
                    {openReceivablesCount} customer ledgers with receivable balance
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Update Cash, Bank receipts, or send WhatsApp reminder
                  </div>
                </div>
              </button>
            </div>
          </div>
        )}

        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            title={cloudSessionEmail ? `Signed in: ${cloudSessionEmail} — Sign out` : 'Sign out'}
            aria-label="Sign out"
            className="inline-flex items-center gap-1 h-8 sm:h-9 px-2 sm:px-2.5 rounded-full border bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--brand-crimson)] hover:border-[var(--brand-crimson)]/40 shadow-[var(--shadow-pill)] text-[10.5px] sm:text-[11px] font-semibold cursor-pointer btn-press whitespace-nowrap"
          >
            <SignOut size={14} weight="bold" className="shrink-0" />
            <span>Sign Out</span>
          </button>
        )}

        {isMainAdmin(operatorRole) && (
          <button
            type="button"
            onClick={() => onSelectNav('setup')}
            title={`Operator Role, Backup & System Setup (v${CURRENT_APP_VERSION})`}
            aria-label="Operator Role & System Setup"
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full border flex items-center justify-center text-[11px] sm:text-[11.5px] font-bold cursor-pointer btn-press ${
              activeNav === 'setup'
                ? 'bg-[var(--brand-crimson)] text-white border-[var(--brand-crimson)]'
                : 'bg-[var(--brand-navy)] text-white border-[var(--border-subtle)]'
            }`}
          >
            UA
          </button>
        )}
      </div>
    </header>
  );
};
