import React, { useState } from 'react';
import {
  BookOpen,
  ChartBar,
  ClipboardText,
  Eye,
  EyeSlash,
  Gauge,
  GearSix,
  List,
  Moon,
  Package,
  Receipt,
  ShieldCheck,
  SignOut,
  Sun,
  Truck,
  Wallet,
  X,
} from '@phosphor-icons/react';
import { OperatorRole, ROLE_LABELS } from '../schemas/erpSchemas';
import { getRuntimeLabel } from '../utils/updater';
import { CURRENT_APP_VERSION } from '../utils/versionEnforcer';

export interface NavEntry {
  path: string;
  label: string;
  icon: React.ReactNode;
  group?: string;
}

function getNavEntriesForRole(role: OperatorRole): NavEntry[] {
  if (role === 'counter') {
    return [
      { path: '/', label: 'New Bill', icon: <Receipt size={18} /> },
      { path: '/bills', label: 'Recent Bills', icon: <ClipboardText size={18} /> },
      { path: '/stock', label: 'Stock & Rates', icon: <Package size={18} /> },
      { path: '/cash', label: 'Daily Cash Drawer', icon: <Wallet size={18} /> },
    ];
  }
  if (role === 'accountant') {
    return [
      { path: '/accountant/customers', label: 'Customer Khata', icon: <BookOpen size={18} /> },
      { path: '/accountant/suppliers', label: 'Supplier Khata', icon: <Truck size={18} /> },
      { path: '/accountant/expenses', label: 'Expenses & Cash/Bank', icon: <Wallet size={18} /> },
      { path: '/accountant/reports', label: 'Reports & Exports', icon: <ChartBar size={18} /> },
    ];
  }
  return [
    { path: '/admin', label: 'Overview', icon: <Gauge size={18} />, group: 'Owner' },
    { path: '/admin/inventory', label: 'Inventory & Batches', icon: <Package size={18} />, group: 'Owner' },
    { path: '/admin/audit', label: 'Approvals & Audit', icon: <ShieldCheck size={18} />, group: 'Owner' },
    { path: '/admin/settings', label: 'Shop Settings', icon: <GearSix size={18} />, group: 'Owner' },
    { path: '/', label: 'New Bill', icon: <Receipt size={18} />, group: 'Counter' },
    { path: '/bills', label: 'Recent Bills', icon: <ClipboardText size={18} />, group: 'Counter' },
    { path: '/stock', label: 'Stock & Rates', icon: <Package size={18} />, group: 'Counter' },
    { path: '/cash', label: 'Daily Cash Drawer', icon: <Wallet size={18} />, group: 'Counter' },
    { path: '/accountant/customers', label: 'Customer Khata', icon: <BookOpen size={18} />, group: 'Accounts' },
    { path: '/accountant/suppliers', label: 'Supplier Khata', icon: <Truck size={18} />, group: 'Accounts' },
    { path: '/accountant/expenses', label: 'Expenses & Cash/Bank', icon: <Wallet size={18} />, group: 'Accounts' },
    { path: '/accountant/reports', label: 'Reports & Exports', icon: <ChartBar size={18} />, group: 'Accounts' },
  ];
}

interface AppSidebarProps {
  role: OperatorRole;
  operatorName: string;
  shopName: string;
  currentPath: string;
  pageTitle: string;
  theme: 'light' | 'dark';
  counterPrivacyHidden: boolean;
  pendingCount?: number;
  onNavigate: (path: string) => void;
  onToggleTheme: () => void;
  onTogglePrivacy: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  role,
  operatorName,
  shopName,
  currentPath,
  pageTitle,
  theme,
  counterPrivacyHidden,
  pendingCount = 0,
  onNavigate,
  onToggleTheme,
  onTogglePrivacy,
  onSignOut,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const items = getNavEntriesForRole(role);
  const grouped: { group: string | null; entries: NavEntry[] }[] = [];
  for (const item of items) {
    const g = item.group ?? null;
    const existing = grouped.find((x) => x.group === g);
    if (existing) existing.entries.push(item);
    else grouped.push({ group: g, entries: [item] });
  }

  const handleGo = (path: string) => {
    onNavigate(path);
    setMobileOpen(false);
  };

  const renderLinks = () => (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
      {grouped.map((sec) => (
        <div key={sec.group ?? 'main'} className="space-y-1">
          {sec.group && (
            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--text-muted)]">
              {sec.group}
            </div>
          )}
          {sec.entries.map((entry) => {
            const active = currentPath === entry.path;
            const showBadge = entry.path === '/admin/audit' && pendingCount > 0;
            return (
              <button
                key={entry.path}
                type="button"
                onClick={() => handleGo(entry.path)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-colors cursor-pointer text-left ${
                  active
                    ? 'bg-[var(--brand-navy)] text-white font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0">{entry.icon}</span>
                  <span className="truncate">{entry.label}</span>
                </span>
                {showBadge && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--accent-coral)] text-white tabular-nums">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Flat Labeled Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-60 shrink-0 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] sticky top-0 h-screen no-print">
        <div className="h-14 px-4 flex items-center gap-2.5 border-b border-[var(--border-subtle)]">
          <img
            src="/brand/umair-autos-logo.png"
            alt={shopName}
            width={150}
            height={24}
            className="h-6 w-auto object-contain"
          />
        </div>
        {renderLinks()}
        <div className="p-3 border-t border-[var(--border-subtle)] space-y-2">
          <div className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)]">
            <div className="text-[12px] font-semibold text-[var(--text-primary)] truncate">
              {operatorName || ROLE_LABELS[role]}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)]">{ROLE_LABELS[role]}</div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-[12px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--accent-coral-soft)] hover:text-[var(--accent-coral)] hover:border-[var(--accent-coral)] transition-colors cursor-pointer"
          >
            <SignOut size={15} />
            <span>Sign Out</span>
          </button>
          <div className="text-center text-[10.5px] text-[var(--text-muted)]">
            {role === 'admin' ? (
              <button
                type="button"
                onClick={() => handleGo('/admin/settings')}
                className="hover:text-[var(--text-primary)] transition-colors cursor-pointer font-mono"
                title="Open Software Version & Auto-Updates"
              >
                v{CURRENT_APP_VERSION} · {getRuntimeLabel()}
              </button>
            ) : (
              <span className="font-mono">
                v{CURRENT_APP_VERSION} · {getRuntimeLabel()}
              </span>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-black/50 backdrop-blur-[2px] no-print"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="w-64 max-w-[82vw] h-full bg-[var(--bg-surface)] flex flex-col border-r border-[var(--border-subtle)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--border-subtle)]">
              <img
                src="/brand/umair-autos-logo.png"
                alt={shopName}
                width={130}
                height={22}
                className="h-5 w-auto object-contain"
              />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>
            {renderLinks()}
            <div className="p-3 border-t border-[var(--border-subtle)] space-y-2">
              <button
                type="button"
                onClick={onSignOut}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer"
              >
                <SignOut size={15} />
                <span>Sign Out</span>
              </button>
              <div className="text-center text-[10.5px] text-[var(--text-muted)] font-mono">
                v{CURRENT_APP_VERSION} · {getRuntimeLabel()}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 px-4 lg:px-6 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden w-9 h-9 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer"
            >
              <List size={18} />
            </button>
            <h1 className="text-[16px] sm:text-[18px] font-bold tracking-[-0.015em] text-[var(--text-primary)] truncate">
              {pageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {role === 'admin' && (
              <button
                type="button"
                onClick={onTogglePrivacy}
                title={counterPrivacyHidden ? 'Show profit & cost numbers' : 'Hide profit & cost numbers (counter privacy)'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
              >
                {counterPrivacyHidden ? <Eye size={14} /> : <EyeSlash size={14} />}
                <span className="hidden sm:inline">
                  {counterPrivacyHidden ? 'Show Profit' : 'Hide Profit'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="w-9 h-9 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </header>

        <main id="main-content" className="flex-1 min-w-0 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
