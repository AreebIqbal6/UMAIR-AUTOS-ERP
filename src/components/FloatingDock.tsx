import React from 'react';
import {
  ArrowsLeftRight,
  Globe,
  MagnifyingGlass,
  Moon,
  Plus,
  Sun,
  Tag,
} from '@phosphor-icons/react';

interface FloatingDockProps {
  theme: 'light' | 'dark';
  canBill?: boolean;
  canTransfer?: boolean;
  canStock?: boolean;
  onToggleTheme: () => void;
  onOpenSearch: () => void;
  onQuickInvoice: () => void;
  onOpenTransfer: () => void;
  onOpenGodams: () => void;
  onOpenBrandCodes: () => void;
}

export const FloatingDock: React.FC<FloatingDockProps> = ({
  theme,
  canBill = true,
  canTransfer = true,
  canStock = true,
  onToggleTheme,
  onOpenSearch,
  onQuickInvoice,
  onOpenTransfer,
  onOpenGodams,
  onOpenBrandCodes,
}) => {
  const buttons = [
    {
      id: 'search',
      label: 'Search (Ctrl+K or /)',
      icon: <MagnifyingGlass size={16} />,
      onClick: onOpenSearch,
      show: true,
    },
    {
      id: 'add',
      label: 'New Invoice (Alt+N)',
      icon: <Plus size={16} />,
      onClick: onQuickInvoice,
      show: canBill,
    },
    {
      id: 'transfer',
      label: 'Transfer Stock (Alt+T)',
      icon: <ArrowsLeftRight size={16} />,
      onClick: onOpenTransfer,
      show: canTransfer,
    },
    {
      id: 'theme',
      label: theme === 'light' ? 'Dark Mode' : 'Light Mode',
      icon: theme === 'light' ? <Sun size={16} /> : <Moon size={16} />,
      onClick: onToggleTheme,
      show: true,
    },
    {
      id: 'sites',
      label: 'Warehouses (Alt+5)',
      icon: <Globe size={16} />,
      onClick: onOpenGodams,
      show: canStock,
    },
    {
      id: 'brand-codes',
      label: 'Brand Initials & Codes (B)',
      icon: <Tag size={16} />,
      onClick: onOpenBrandCodes,
      show: canStock,
    },
  ].filter((btn) => btn.show);

  return (
    <aside
      aria-label="Quick utilities"
      className="fixed left-3.5 top-1/2 -translate-y-1/2 z-30 hidden xl:flex flex-col items-center gap-1.5 py-2 px-1.5 rounded-full bg-[var(--bg-dock)] border border-white/10 shadow-[var(--shadow-dock)]"
    >
      {buttons.map((btn) => (
        <div key={btn.id} className="relative group">
          <button
            type="button"
            onClick={btn.onClick}
            aria-label={btn.label}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-dock)] hover:text-[var(--text-dock-active)] hover:bg-[var(--bg-dock-hover)] cursor-pointer btn-press"
          >
            {btn.icon}
          </button>
          <span className="pointer-events-none opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-[opacity,transform] duration-150 ease-out absolute left-11 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg bg-[var(--bg-dock)] text-white text-[11.5px] font-medium whitespace-nowrap shadow-[var(--shadow-tooltip)] border border-white/10">
            {btn.label}
          </span>
        </div>
      ))}
    </aside>
  );
};
