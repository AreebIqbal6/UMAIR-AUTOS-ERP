import React from 'react';
import {
  BookOpen,
  CheckSquare,
  House,
  Package,
  Plus,
} from '@phosphor-icons/react';
import type { MainNavId } from './TopNav';

interface MobileBottomNavProps {
  activeNav: MainNavId;
  onSelectNav: (nav: MainNavId) => void;
  pendingApprovalsCount?: number;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeNav,
  onSelectNav,
  pendingApprovalsCount = 0,
}) => {
  const items: {
    id: MainNavId;
    label: string;
    icon: React.ReactNode;
    isCenterAction?: boolean;
    badge?: number;
  }[] = [
    { id: 'dashboard', label: 'Home', icon: <House size={19} weight={activeNav === 'dashboard' ? 'fill' : 'regular'} /> },
    { id: 'stock', label: 'Stock', icon: <Package size={19} weight={activeNav === 'stock' ? 'fill' : 'regular'} /> },
    { id: 'invoices', label: 'Bill', icon: <Plus size={20} weight="bold" />, isCenterAction: true },
    { id: 'ledgers', label: 'Ledger', icon: <BookOpen size={19} weight={activeNav === 'ledgers' ? 'fill' : 'regular'} /> },
    {
      id: 'approvals',
      label: 'Approvals',
      icon: <CheckSquare size={19} weight={activeNav === 'approvals' ? 'fill' : 'regular'} />,
      badge: pendingApprovalsCount,
    },
  ];

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] px-2 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(15,42,77,0.08)] no-print"
    >
      <div className="grid grid-cols-5 items-center max-w-md mx-auto">
        {items.map((item) => {
          const isActive = activeNav === item.id;
          if (item.isCenterAction) {
            return (
              <div key={item.id} className="flex justify-center">
                <button
                  type="button"
                  onClick={() => onSelectNav(item.id)}
                  aria-label="Open Bills"
                  className="inline-flex flex-col items-center justify-center -mt-4 w-13 h-13 rounded-full bg-[var(--brand-crimson)] text-white shadow-[0_6px_16px_rgba(198,40,40,0.35)] border-2 border-[var(--bg-surface)] cursor-pointer btn-press"
                >
                  {item.icon}
                </button>
              </div>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectNav(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl cursor-pointer transition-colors ${
                isActive
                  ? 'text-[var(--brand-crimson)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.icon}
              <span className="text-[10.5px] leading-none">{item.label}</span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="absolute top-1 right-3 min-w-[14px] h-[14px] px-1 rounded-full bg-[var(--brand-crimson)] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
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
