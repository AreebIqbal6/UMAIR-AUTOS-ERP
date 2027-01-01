import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MagnifyingGlass, X } from '@phosphor-icons/react';
import type { BrandMeta, Product, Warehouse } from '../schemas/erpSchemas';
import { getTotalStock, matchesProductQuery } from '../engine/inventory';
import { fmtNum } from '../utils/format';

interface ProductSearchComboboxProps {
  products: readonly Product[];
  warehouses: readonly Warehouse[];
  brandConfigs?: Record<string, BrandMeta>;
  value: string;
  onSelect: (product: Product) => void;
  placeholder?: string;
  showCostHint?: boolean;
}

export const ProductSearchCombobox: React.FC<ProductSearchComboboxProps> = ({
  products,
  warehouses,
  brandConfigs,
  value,
  onSelect,
  placeholder = 'Search brand, code (AC, KI), size (26*25), SKU, 5R, godown...',
  showCostHint = false,
}) => {
  const selected = products.find((p) => p.id === value);
  const [open, setOpen] = useState(false);
  const [flipUp, setFlipUp] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const openDropdown = () => {
    if (containerRef.current && typeof window !== 'undefined') {
      const rect = containerRef.current.getBoundingClientRect();
      setFlipUp(window.innerHeight - rect.bottom < 280 && rect.top > 240);
    }
    setOpen(true);
    setHighlightIdx(0);
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const matches = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    const filtered = trimmed
      ? products.filter((p) => matchesProductQuery(p, query, warehouses, brandConfigs))
      : [...products];
    if (trimmed) {
      filtered.sort((a, b) => {
        const aExact = a.sku.toLowerCase() === trimmed ? 0 : a.sku.toLowerCase().startsWith(trimmed) ? 1 : 2;
        const bExact = b.sku.toLowerCase() === trimmed ? 0 : b.sku.toLowerCase().startsWith(trimmed) ? 1 : 2;
        if (aExact !== bExact) return aExact - bExact;
        return getTotalStock(b) - getTotalStock(a);
      });
    }
    return filtered.slice(0, 60);
  }, [products, warehouses, brandConfigs, query]);

  const safeIdx = matches.length > 0 ? Math.min(highlightIdx, matches.length - 1) : 0;

  const choose = (p: Product) => {
    onSelect(p);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus-within:border-[var(--brand-navy)]">
        <MagnifyingGlass size={13} className="text-[var(--text-muted)] shrink-0" />
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-label="Search or select product"
          value={
            open
              ? query
              : selected
                ? `${selected.brand} · ${selected.name} (${selected.sku})`
                : ''
          }
          onFocus={() => {
            openDropdown();
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) openDropdown();
            else setHighlightIdx(0);
          }}
          onKeyDown={(e) => {
            if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
              openDropdown();
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHighlightIdx((i) => (matches.length ? (i + 1) % matches.length : 0));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlightIdx((i) =>
                matches.length ? (i - 1 + matches.length) % matches.length : 0
              );
            } else if (e.key === 'Enter' && open && matches[safeIdx]) {
              e.preventDefault();
              choose(matches[safeIdx]);
            } else if (e.key === 'Escape') {
              setOpen(false);
              setQuery('');
            }
          }}
          placeholder={placeholder}
          className="w-full bg-transparent text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] truncate"
        />
        {open && query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear product query"
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {open && (
        <div
          className={`absolute left-0 right-0 ${
            flipUp ? 'bottom-full mb-1' : 'top-full mt-1'
          } z-50 cadra-card shadow-[var(--shadow-dock)] max-h-72 overflow-y-auto p-1 space-y-0.5`}
        >
          {matches.map((p, idx) => {
            const total = getTotalStock(p);
            const isHighlighted = idx === safeIdx;
            const activeBays = warehouses
              .filter((w) => (p.stockByGodam[w.id] || 0) > 0)
              .map((w) => `${w.code}:${p.stockByGodam[w.id]}`)
              .join(' ');
            return (
              <button
                key={p.id}
                type="button"
                onMouseEnter={() => setHighlightIdx(idx)}
                onClick={() => choose(p)}
                className={`w-full text-left px-2.5 py-2 rounded-lg text-[11.5px] cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                  isHighlighted
                    ? 'bg-[var(--brand-navy)] text-white'
                    : 'hover:bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">
                    <span className="font-mono text-[10px] opacity-80 mr-1.5">[{p.sku}]</span>
                    {p.brand} · {p.name}
                  </div>
                  <div
                    className={`text-[10px] truncate ${
                      isHighlighted ? 'text-slate-200' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {p.category} · {activeBays || '0 stock'}
                  </div>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="font-bold">Rs {fmtNum(p.sellPrice)}</div>
                  <div
                    className={`text-[10px] ${
                      isHighlighted
                        ? 'text-slate-200'
                        : total > 0
                          ? 'text-[var(--accent-emerald)]'
                          : 'text-[var(--brand-crimson)]'
                    }`}
                  >
                    {showCostHint ? `Cost Rs ${fmtNum(p.avgCost ?? 0)} · ` : ''}
                    {total} pcs
                  </div>
                </div>
              </button>
            );
          })}
          {matches.length === 0 && (
            <div className="px-3 py-4 text-center text-[11.5px] text-[var(--text-muted)]">
              No items matching &ldquo;{query}&rdquo;
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export interface SearchableOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface SearchableSelectProps {
  options: readonly SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Typeable, keyboard-friendly searchable dropdown with auto viewport flip (zero clipping).
 */
export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Type to search...',
  ariaLabel = 'Searchable select',
  disabled = false,
  className = '',
}) => {
  const selected = options.find((o) => o.value === value);
  const [open, setOpen] = useState(false);
  const [flipUp, setFlipUp] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const openMenu = () => {
    if (disabled) return;
    if (containerRef.current && typeof window !== 'undefined') {
      const rect = containerRef.current.getBoundingClientRect();
      setFlipUp(window.innerHeight - rect.bottom < 260 && rect.top > 220);
    }
    setOpen(true);
    setHighlightIdx(0);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 80);
    return options
      .filter(
        (o) =>
          o.label.toLowerCase().includes(q) ||
          (o.sublabel ? o.sublabel.toLowerCase().includes(q) : false)
      )
      .slice(0, 80);
  }, [options, query]);

  const safeIdx = filtered.length > 0 ? Math.min(highlightIdx, filtered.length - 1) : 0;

  const pick = (opt: SearchableOption) => {
    onChange(opt.value);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] focus-within:border-[var(--brand-navy)]">
        <MagnifyingGlass size={13} className="text-[var(--text-muted)] shrink-0" />
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          value={open ? query : selected ? selected.label : ''}
          onFocus={openMenu}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) openMenu();
            else setHighlightIdx(0);
          }}
          onKeyDown={(e) => {
            if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
              openMenu();
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHighlightIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlightIdx((i) =>
                filtered.length ? (i - 1 + filtered.length) % filtered.length : 0
              );
            } else if (e.key === 'Enter' && open && filtered[safeIdx]) {
              e.preventDefault();
              pick(filtered[safeIdx]);
            } else if (e.key === 'Escape') {
              setOpen(false);
              setQuery('');
            }
          }}
          placeholder={placeholder}
          className="w-full min-w-0 bg-transparent text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] truncate disabled:opacity-60"
        />
        {open && query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear filter"
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {open && (
        <div
          className={`absolute left-0 right-0 ${
            flipUp ? 'bottom-full mb-1' : 'top-full mt-1'
          } z-50 cadra-card shadow-[var(--shadow-dock)] max-h-60 overflow-y-auto p-1 space-y-0.5`}
        >
          {filtered.map((opt, idx) => {
            const isHighlighted = idx === safeIdx;
            const isSelected = opt.value === value;
            return (
              <button
                key={`${opt.value}-${idx}`}
                type="button"
                onMouseEnter={() => setHighlightIdx(idx)}
                onClick={() => pick(opt)}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11.5px] cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                  isHighlighted
                    ? 'bg-[var(--brand-navy)] text-white'
                    : isSelected
                      ? 'bg-[var(--bg-surface-subtle)] font-semibold text-[var(--text-primary)]'
                      : 'hover:bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {opt.sublabel && (
                  <span
                    className={`text-[10px] shrink-0 ${
                      isHighlighted ? 'text-slate-200' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {opt.sublabel}
                  </span>
                )}
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="px-3 py-3 text-center text-[11.5px] text-[var(--text-muted)]">
              No matches for &ldquo;{query}&rdquo;
            </div>
          )}
        </div>
      )}
    </div>
  );
};
