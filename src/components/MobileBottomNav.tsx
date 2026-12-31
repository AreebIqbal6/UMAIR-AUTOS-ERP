import React from 'react';
import {
  BookOpen,
  ChartLineUp,
  CheckSquare,
  Coins,
  FileText,
  House,
  Package,
  Plus,
} from '@phosphor-icons/react';
import { canSeeModule } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import type { MainNavId } from './TopNav';

interface MobileBottomNavProps {
  activeNav: MainNavId;
  onSelectNav: (nav: MainNavId) => void;
  pendingApprovalsCount?: number;
}

interface NavItemDef {
  id: MainNavId;
  label: string;
  icon: (active: boolean) => React.ReactNode;
  isCenterAction?: boolean;
  badge?: number;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeNav,
  onSelectNav,
  pendingApprovalsCount = 0,
}) => {
  const operatorRole = useErpStore((s) => s.operatorRole);
  const profileVisibility = useErpStore((s) => s.profileVisibility);

  const candidates: NavItemDef[] =
    operatorRole === 'counter'
      ? [
          {
            id: 'invoices',
            label: 'Bills',
            icon: (a) => <FileText size={19} weight={a ? 'fill' : 'regular'} />,
          },
          {
            id: 'invoices',
            label: 'Bill',
            icon: () => <Plus size={20} weight="bold" />,
            isCenterAction: true,
          },
          {
            id: 'stock',
            label: 'Stock',
            icon: (a) => <Package size={19} weight={a ? 'fill' : 'regular'} />,
          },
          {
            id: 'cash',
            label: 'Cash',
            icon: (a) => <Coins size={19} weight={a ? 'fill' : 'regular'} />,
          },
        ]
      : operatorRole === 'accountant'
        ? [
            {
              id: 'ledgers',
              label: 'Ledger',
              icon: (a) => <BookOpen size={19} weight={a ? 'fill' : 'regular'} />,
            },
            {
              id: 'cash',
              label: 'Cash',
              icon: (a) => <Coins size={19} weight={a ? 'fill' : 'regular'} />,
            },
            {
              id: 'reporting',
              label: 'Reports',
              icon: (a) => <ChartLineUp size={19} weight={a ? 'fill' : 'regular'} />,
            },
          ]
        : [
            {
              id: 'dashboard',
              label: 'Home',
              icon: (a) => <House size={19} weight={a ? 'fill' : 'regular'} />,
            },
            {
              id: 'stock',
              label: 'Stock',
              icon: (a) => <Package size={19} weight={a ? 'fill' : 'regular'} />,
            },
            {
              id: 'invoices',
              label: 'Bill',
              icon: () => <Plus size={20} weight="bold" />,
              isCenterAction: true,
            },
            {
              id: 'ledgers',
              label: 'Ledger',
              icon: (a) => <BookOpen size={19} weight={a ? 'fill' : 'regular'} />,
            },
            {
              id: 'approvals',
              label: 'Access',
              icon: (a) => <CheckSquare size={19} weight={a ? 'fill' : 'regular'} />,
              badge: pendingApprovalsCount,
            },
          ];

  const items = candidates.filter((item) =>
    canSeeModule(operatorRole, item.id, profileVisibility)
  );
  if (items.length === 0) return null;

  const gridColsClass =
    items.length <= 2
      ? 'grid-cols-2'
      : items.length === 3
        ? 'grid-cols-3'
        : items.length === 4
          ? 'grid-cols-4'
          : 'grid-cols-5';

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] px-1.5 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(15,42,77,0.08)] no-print"
    >
      <div className={`grid ${gridColsClass} items-center max-w-md mx-auto`}>
        {items.map((item, idx) => {
          const isActive = activeNav === item.id;
          if (item.isCenterAction) {
            return (
              <div key={`${item.id}-cta-${idx}`} className="flex justify-center">
                <button
                  type="button"
                  onClick={() => onSelectNav(item.id)}
                  aria-label="Open Bills"
                  className="inline-flex flex-col items-center justify-center -mt-4 w-12 h-12 rounded-full bg-[var(--brand-crimson)] text-white shadow-[0_6px_16px_rgba(154,109,22,0.35)] border-2 border-[var(--bg-surface)] cursor-pointer btn-press"
                >
                  {item.icon(isActive)}
                </button>
              </div>
            );
          }

          return (
            <button
              key={`${item.id}-${idx}`}
              type="button"
              onClick={() => onSelectNav(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] min-w-0 px-1 rounded-xl cursor-pointer transition-colors ${
                isActive
                  ? 'text-[var(--brand-crimson)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.icon(isActive)}
              <span className="text-[10px] leading-none truncate max-w-full">{item.label}</span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="absolute top-1 right-2.5 min-w-[14px] h-[14px] px-1 rounded-full bg-[var(--brand-crimson)] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
