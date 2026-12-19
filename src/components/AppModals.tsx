import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, MagnifyingGlass, Tag, X } from '@phosphor-icons/react';
import { GodamId } from '../schemas/erpSchemas';
import { getBrandInitialCode } from '../data/inventoryCatalog';
import { matchesProductQuery, pickBestGodam } from '../engine/inventory';
import { useErpStore } from '../store/useErpStore';
import { KEYBOARD_SHORTCUT_GROUPS } from '../utils/keyboard';
import { MainNavId } from './TopNav';

export type ModalType = null | 'search' | 'transfer' | 'shortcuts' | 'brand-codes';

interface AppModalsProps {
  modal: ModalType;
  transferProductId?: string;
  onClose: () => void;
  onNavigate: (nav: MainNavId) => void;
  onQuickInvoice: () => void;
  onOpenInvoice?: (invoiceId: string) => void;
  onOpenPartyLedger?: (partyId: string) => void;
  onShowToast: (msg: string) => void;
}

interface CommandItem {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  badgeColor: string;
  shortcut?: string;
  onExecute: () => void;
}

export const AppModals: React.FC<AppModalsProps> = ({
  modal,
  transferProductId,
  onClose,
  onNavigate,
  onQuickInvoice,
  onOpenInvoice,
  onOpenPartyLedger,
  onShowToast,
}) => {
  const { warehouses, brands, brandConfigs, products, customers, invoices, transferStock } =
    useErpStore();
  const [brandCodeFilter, setBrandCodeFilter] = useState('');
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [selectedProdOverride, setSelectedProdOverride] = useState<string>('');
  const productId = selectedProdOverride || transferProductId || products[0]?.id || '';
  const selectedProd = products.find((p) => p.id === productId);
  const [fromGodamOverride, setFromGodamOverride] = useState<GodamId>('');
  const [toGodamOverride, setToGodamOverride] = useState<GodamId>('');
  const fromGodam = fromGodamOverride || pickBestGodam(selectedProd, warehouses);
  const toGodam =
    toGodamOverride ||
    warehouses.find((w) => w.id === 'GSA' && w.id !== fromGodam)?.id ||
    warehouses.find((w) => w.id !== fromGodam)?.id ||
    warehouses[0]?.id ||
    'GSA';
  const [qty, setQty] = useState('2');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (modal !== 'search') return;
    const t = window.setTimeout(() => searchInputRef.current?.focus(), 15);
    return () => window.clearTimeout(t);
  }, [modal]);

  const commandResults = useMemo<CommandItem[]>(() => {
    const qLower = query.trim().toLowerCase();
    const out: CommandItem[] = [];

    const quickActions: CommandItem[] = [
      {
        id: 'act-new-inv',
        title: 'Create New Invoice (Dual pc/kg)',
        subtitle: 'Jump straight into Builder — press Ctrl+Enter to post',
        badge: 'Action',
        badgeColor: 'text-[var(--brand-crimson)]',
        shortcut: 'Alt+N',
        onExecute: () => {
          onQuickInvoice();
          onClose();
        },
      },
      {
        id: 'act-approvals',
        title: 'Admin Approvals Queue',
        subtitle: 'Review cashier rate changes, discounts, vouchers & transfers',
        badge: 'Approvals',
        badgeColor: 'text-[var(--accent-blue)]',
        shortcut: 'Alt+2',
        onExecute: () => {
          onNavigate('approvals');
          onClose();
        },
      },
      {
        id: 'act-desk',
        title: 'Invoice Desk & Khata Aging',
        subtitle: 'Live receipt preview, settlements & A4 / 80mm thermal bills',
        badge: 'Bills',
        badgeColor: 'text-[var(--brand-crimson)]',
        shortcut: 'Alt+3',
        onExecute: () => {
          onNavigate('invoices');
          onClose();
        },
      },
      {
        id: 'act-stock',
        title: `${warehouses.length} Warehouses & Stock Valuation`,
        subtitle: 'Universal SKU search (KI-2625), bulk rates & batch receiving',
        badge: 'Stock',
        badgeColor: 'text-[var(--accent-blue)]',
        shortcut: 'Alt+4',
        onExecute: () => {
          onNavigate('stock');
          onClose();
        },
      },
      {
        id: 'act-ledgers',
        title: 'Cash Flow, Bank Graph & Party Ledgers',
        subtitle: 'Graphical cash inflow/outflow, bank balance & customer khata',
        badge: 'Ledger',
        badgeColor: 'text-[var(--accent-emerald)]',
        shortcut: 'Alt+5',
        onExecute: () => {
          onNavigate('ledgers');
          onClose();
        },
      },
      {
        id: 'act-cash',
        title: 'Cash Register & Daily Expenses',
        subtitle: 'Physical drawer cash balance, cash expenses & shift Z-report',
        badge: 'Cash',
        badgeColor: 'text-[var(--accent-emerald)]',
        shortcut: 'Alt+6',
        onExecute: () => {
          onNavigate('cash');
          onClose();
        },
      },
      {
        id: 'act-reporting',
        title: 'Profit & Loss Reports (PDF & Excel)',
        subtitle: 'Download Profit Report PDF, Excel workbook & forecasting',
        badge: 'Reports',
        badgeColor: 'text-[var(--accent-blue)]',
        shortcut: 'Alt+7',
        onExecute: () => {
          onNavigate('reporting');
          onClose();
        },
      },
    ];

    if (qLower) {
      products
        .filter((p) => matchesProductQuery(p, query, warehouses, brandConfigs))
        .slice(0, 8)
        .forEach((p) =>
          out.push({
            id: `prd-${p.id}`,
            title: `${p.brand} · ${p.name}`,
            subtitle: `${p.sku} · ${p.category} · Sell Rs ${p.sellPrice.toLocaleString()}`,
            badge: 'Stock',
            badgeColor: 'text-[var(--accent-blue)]',
            onExecute: () => {
              onNavigate('stock');
              onClose();
            },
          })
        );

      customers
        .filter((c) => `${c.name} ${c.city} ${c.phone ?? ''}`.toLowerCase().includes(qLower))
        .slice(0, 5)
        .forEach((c) =>
          out.push({
            id: `cust-${c.id}`,
            title: c.name,
            subtitle: `${c.city}${c.phone ? ` · ${c.phone}` : ''}`,
            badge: 'Ledger',
            badgeColor: 'text-[var(--accent-emerald)]',
            onExecute: () => {
              if (onOpenPartyLedger) onOpenPartyLedger(c.id);
              else onNavigate('ledgers');
              onClose();
            },
          })
        );

      invoices
        .filter((inv) => `${inv.id} ${inv.customerName} ${inv.date}`.toLowerCase().includes(qLower))
        .slice(0, 5)
        .forEach((inv) =>
          out.push({
            id: `inv-${inv.id}`,
            title: `${inv.id} · ${inv.customerName}`,
            subtitle: `${inv.date} · Rs ${inv.subtotal.toLocaleString()}`,
            badge: 'Invoice',
            badgeColor: 'text-[var(--brand-crimson)]',
            onExecute: () => {
              if (onOpenInvoice) onOpenInvoice(inv.id);
              else onNavigate('invoices');
              onClose();
            },
          })
        );
    }

    quickActions
      .filter(
        (a) =>
          !qLower ||
          a.title.toLowerCase().includes(qLower) ||
          a.subtitle.toLowerCase().includes(qLower) ||
          a.badge.toLowerCase().includes(qLower)
      )
      .forEach((a) => out.push(a));

    return out;
  }, [query, products, customers, invoices, warehouses, brandConfigs, onQuickInvoice, onNavigate, onOpenInvoice, onOpenPartyLedger, onClose]);

  const clampedIdx =
    commandResults.length === 0 ? 0 : Math.min(activeIdx, commandResults.length - 1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!modal) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (modal === 'search' && commandResults.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveIdx((i) => (i + 1) % commandResults.length);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveIdx((i) => (i - 1 + commandResults.length) % commandResults.length);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          commandResults[clampedIdx]?.onExecute();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, onClose, commandResults, clampedIdx]);

  if (!modal) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        className={`w-full ${
          modal === 'shortcuts' ? 'max-w-2xl' : 'max-w-lg'
        } cadra-card p-5 shadow-[var(--shadow-dock)] animate-[modalIn_180ms_cubic-bezier(0.23,1,0.32,1)]`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {modal === 'search' && (
          <div>
            <div className="flex items-center gap-2.5 pb-3 border-b border-[var(--border-subtle)]">
              <MagnifyingGlass size={17} className="text-[var(--text-muted)]" />
              <input
                ref={searchInputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIdx(0);
                }}
                placeholder="Type Brand, Size, Invoice #, Party, or Action (↑↓ + Enter)..."
                className="flex-1 bg-transparent text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border-none outline-none"
              />
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-muted)]">
                Esc
              </kbd>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close search"
                className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-3 space-y-1 max-h-80 overflow-y-auto pr-1">
              {commandResults.map((item, idx) => {
                const isSelected = idx === clampedIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={item.onExecute}
                    className={`w-full text-left px-3 py-2.5 rounded-xl cursor-pointer flex justify-between items-center gap-3 transition-colors ${
                      isSelected
                        ? 'bg-[var(--brand-navy)] text-white'
                        : 'hover:bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold truncate">{item.title}</div>
                      <div
                        className={`text-[11px] truncate ${
                          isSelected ? 'text-slate-300' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {item.subtitle}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.shortcut && (
                        <kbd
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                            isSelected
                              ? 'bg-white/15 border-white/25 text-white'
                              : 'bg-[var(--bg-surface-subtle)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {item.shortcut}
                        </kbd>
                      )}
                      <span
                        className={`text-[11px] font-semibold ${
                          isSelected ? 'text-white' : item.badgeColor
                        }`}
                      >
                        {item.badge}
                      </span>
                    </div>
                  </button>
                );
              })}

              {commandResults.length === 0 && (
                <div className="py-6 text-center text-[12px] text-[var(--text-muted)]">
                  No matching SKUs, customers, invoices, or commands.
                </div>
              )}
            </div>
          </div>
        )}

        {modal === 'shortcuts' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
              <div className="inline-flex items-center gap-2 text-[15px] font-bold text-[var(--text-primary)]">
                <Keyboard size={18} className="text-[var(--brand-crimson)]" />
                <span>Keyboard-First Counter Controls (Zero Mouse Required)</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close shortcuts guide"
                className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[12px]">
              {KEYBOARD_SHORTCUT_GROUPS.map((grp) => (
                <div
                  key={grp.group}
                  className="p-3.5 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-2"
                >
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--brand-crimson)]">
                    {grp.group}
                  </div>
                  <div className="space-y-1.5">
                    {grp.items.map((it) => (
                      <div key={it.label} className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-secondary)]">{it.label}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          {it.keys.map((k) => (
                            <kbd
                              key={k}
                              className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[10.5px] font-mono font-semibold text-[var(--text-primary)]"
                            >
                              {k}
                            </kbd>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {modal === 'transfer' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = transferStock({
                productId,
                fromGodam,
                toGodam,
                qty: Number(qty),
              });
              if (res.ok) {
                onShowToast(res.message);
                onClose();
              } else {
                onShowToast(res.error);
              }
            }}
            className="space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Transfer Stock Between Warehouses ({warehouses.length})
              </h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close transfer"
                className="p-1 rounded-full text-[var(--text-muted)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-[12.5px]">
              <label className="block">
                <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                  Product
                </span>
                <select
                  autoFocus
                  value={productId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedProdOverride(nextId);
                    const nextProd = products.find((p) => p.id === nextId);
                    setFromGodamOverride(pickBestGodam(nextProd, warehouses));
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.brand} · {p.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                    From Warehouse
                  </span>
                  <select
                    value={fromGodam}
                    onChange={(e) => setFromGodamOverride(e.target.value as GodamId)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.name} ({selectedProd?.stockByGodam[w.id] ?? 0} pcs)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                    To Warehouse
                  </span>
                  <select
                    value={toGodam}
                    onChange={(e) => setToGodamOverride(e.target.value as GodamId)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.name} ({selectedProd?.stockByGodam[w.id] ?? 0} pcs)
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                  Quantity (pcs)
                </span>
                <input
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel [Esc]
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-[var(--bg-active-pill)] text-[var(--text-active-pill)] text-[12px] font-medium cursor-pointer btn-press"
              >
                Confirm Transfer [Enter]
              </button>
            </div>
          </form>
        )}

        {modal === 'brand-codes' && (
          <div className="cadra-card max-w-2xl w-full p-5 space-y-4 shadow-[var(--shadow-dock)] animate-[modalIn_180ms_cubic-bezier(0.23,1,0.32,1)] max-h-[82vh] flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div className="inline-flex items-center gap-2 text-[15px] font-bold text-[var(--text-primary)]">
                <Tag size={18} className="text-[var(--brand-crimson)]" />
                <span>Brand Initials &amp; Quick Search Codes</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close brand codes"
                className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-[12px] text-[var(--text-muted)] m-0">
              Type any Brand Code (e.g. <strong>AC</strong> for Allwin Classic, <strong>AP</strong>{' '}
              for Allwin Pakistan, <strong>KI</strong> for King) into search to jump straight to that brand without mixed results.
            </p>
            <input
              type="text"
              autoFocus
              value={brandCodeFilter}
              onChange={(e) => setBrandCodeFilter(e.target.value)}
              placeholder="Filter by brand name or code (e.g. AC, Alpha, King)..."
              className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
            />
            <div className="overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1">
              {brands
                .map((b) => {
                  const meta = brandConfigs[b];
                  const code = meta?.code || getBrandInitialCode(b);
                  return { name: b, code, meta };
                })
                .filter((row) => {
                  const q = brandCodeFilter.trim().toLowerCase();
                  if (!q) return true;
                  return row.name.toLowerCase().includes(q) || row.code.toLowerCase().includes(q);
                })
                .map((row) => (
                  <div
                    key={row.name}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--text-primary)] truncate">
                        {row.name}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)]">
                        {(row.meta?.finTypes ?? ['ZigZag']).join(' · ')}
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-[var(--brand-navy)] text-white font-mono text-[11.5px] font-bold shrink-0">
                      {row.code}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
