import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, MagnifyingGlass, Tag, X } from '@phosphor-icons/react';
import { canSeeModule, GodamId, ROLE_LABELS } from '../schemas/erpSchemas';
import { getBrandInitialCode } from '../data/inventoryCatalog';
import { matchesProductQuery, pickBestGodam } from '../engine/inventory';
import { useErpStore } from '../store/useErpStore';
import {
  findRestrictedSlashMatch,
  getSlashCommandsForRole,
  type InvoiceSubTab,
  type LedgerSubTab,
  type StockSubTab,
} from '../utils/rbacRoutes';
import { ProductSearchCombobox } from './ProductSearchCombobox';
import { MainNavId } from './TopNav';
import { type QuickCreateType } from './QuickCreateModals';
import { fmtNum } from '../utils/format';

export type ModalType = null | 'search' | 'transfer' | 'brand-codes';

interface AppModalsProps {
  modal: ModalType;
  initialSearchQuery?: string;
  transferProductId?: string;
  onClose: () => void;
  onNavigate: (
    nav: MainNavId,
    sub?: { invoiceTab?: InvoiceSubTab; stockTab?: StockSubTab; ledgerTab?: LedgerSubTab }
  ) => void;
  onQuickInvoice: () => void;
  onOpenInvoice?: (invoiceId: string) => void;
  onOpenPartyLedger?: (partyId: string) => void;
  onOpenQuickModal?: (quick: QuickCreateType) => void;
  onOpenTransfer?: () => void;
  onOpenBrandCodes?: () => void;
  onToggleTheme?: () => void;
  onSignOut?: () => void;
  onShowToast: (msg: string) => void;
}

interface CommandItem {
  id: string;
  title: string;
  subtitle: string;
  command?: string;
  badge: string;
  badgeColor: string;
  shortcut?: string;
  onExecute: () => void;
}

export const AppModals: React.FC<AppModalsProps> = ({
  modal,
  initialSearchQuery = '',
  transferProductId,
  onClose,
  onNavigate,
  onQuickInvoice,
  onOpenInvoice,
  onOpenPartyLedger,
  onOpenQuickModal,
  onOpenTransfer,
  onOpenBrandCodes,
  onToggleTheme,
  onSignOut,
  onShowToast,
}) => {
  const {
    warehouses,
    brands,
    brandConfigs,
    products,
    customers,
    invoices,
    operatorRole,
    profileVisibility,
    transferStock,
  } = useErpStore();
  const [brandCodeFilter, setBrandCodeFilter] = useState('');
  const [query, setQuery] = useState(initialSearchQuery);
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
  const [qty, setQty] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (modal !== 'search') return;
    const t = window.setTimeout(() => {
      const el = searchInputRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    }, 15);
    return () => window.clearTimeout(t);
  }, [modal]);

  const permittedSlashCommands = useMemo(
    () => getSlashCommandsForRole(operatorRole, profileVisibility),
    [operatorRole, profileVisibility]
  );

  const restrictedMatch = useMemo(
    () => findRestrictedSlashMatch(query, operatorRole, profileVisibility),
    [query, operatorRole, profileVisibility]
  );

  const commandResults = useMemo<CommandItem[]>(() => {
    const qRaw = query.trim();
    const qLower = qRaw.toLowerCase();
    const isSlashMode = qLower.startsWith('/');
    const slashFilter = isSlashMode ? qLower.slice(1) : qLower;
    const out: CommandItem[] = [];

    const executeSlash = (cmd: (typeof permittedSlashCommands)[number]) => {
      const act = cmd.action;
      onClose();
      if (act.type === 'route') {
        if (act.nav === 'invoices' && act.invoiceTab === 'builder') {
          onQuickInvoice();
        } else {
          onNavigate(act.nav, {
            invoiceTab: act.invoiceTab,
            stockTab: act.stockTab,
            ledgerTab: act.ledgerTab,
          });
        }
      } else if (act.type === 'modal') {
        if (act.modal === 'transfer') onOpenTransfer?.();
        else onOpenBrandCodes?.();
      } else if (act.type === 'quick') {
        if (act.quick === 'expense') {
          onNavigate('cash');
        } else {
          const mapped = act.quick === 'godam' ? 'warehouse' : act.quick;
          onOpenQuickModal?.(mapped);
        }
      } else if (act.type === 'theme') {
        onToggleTheme?.();
      } else if (act.type === 'logout') {
        onSignOut?.();
      }
    };

    const matchingSlash = permittedSlashCommands
      .map((cmd) => {
        if (!qLower || qLower === '/') return { cmd, score: 1 };
        const cmdLower = cmd.command.toLowerCase();
        const aliasesLower = cmd.aliases.map((a) => a.toLowerCase());
        const pathLower = (cmd.displayPath ?? '').toLowerCase();
        const haystack = [
          cmdLower,
          ...aliasesLower,
          cmd.title.toLowerCase(),
          cmd.subtitle.toLowerCase(),
          pathLower,
          cmd.badge.toLowerCase(),
        ].join(' ');
        if (cmdLower === qLower) return { cmd, score: 100 };
        if (aliasesLower.includes(qLower)) return { cmd, score: 90 };
        if (cmdLower.startsWith(qLower)) return { cmd, score: 80 };
        if (aliasesLower.some((a) => a.startsWith(qLower))) return { cmd, score: 70 };
        if (pathLower && pathLower.includes(qLower)) return { cmd, score: 50 };
        if (
          haystack.includes(qLower) ||
          (slashFilter.length > 0 && haystack.includes(slashFilter))
        ) {
          return { cmd, score: 10 };
        }
        return null;
      })
      .filter((x): x is { cmd: (typeof permittedSlashCommands)[number]; score: number } => x !== null)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.cmd);

    if (isSlashMode) {
      matchingSlash.forEach((cmd) => {
        out.push({
          id: cmd.id,
          command: cmd.command,
          title: cmd.title,
          subtitle: cmd.displayPath ? `${cmd.displayPath} · ${cmd.subtitle}` : cmd.subtitle,
          badge: cmd.badge,
          badgeColor: cmd.badgeColor,
          shortcut: cmd.shortcut,
          onExecute: () => executeSlash(cmd),
        });
      });
      return out;
    }

    if (qLower) {
      if (canSeeModule(operatorRole, 'stock', profileVisibility)) {
        products
          .filter((p) => matchesProductQuery(p, query, warehouses, brandConfigs))
          .slice(0, 8)
          .forEach((p) =>
            out.push({
              id: `prd-${p.id}`,
              title: `${p.brand} · ${p.name}`,
              subtitle: `${p.sku} · ${p.category} · Sell Rs ${fmtNum(p.sellPrice)}`,
              badge: 'Stock',
              badgeColor: 'text-[var(--accent-blue)]',
              onExecute: () => {
                onNavigate('stock', { stockTab: 'stock' });
                onClose();
              },
            })
          );
      }

      if (canSeeModule(operatorRole, 'ledgers', profileVisibility)) {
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
                else onNavigate('ledgers', { ledgerTab: 'receivables' });
                onClose();
              },
            })
          );
      }

      if (canSeeModule(operatorRole, 'invoices', profileVisibility)) {
        invoices
          .filter((inv) => `${inv.id} ${inv.customerName} ${inv.date}`.toLowerCase().includes(qLower))
          .slice(0, 5)
          .forEach((inv) =>
            out.push({
              id: `inv-${inv.id}`,
              title: `${inv.id} · ${inv.customerName}`,
              subtitle: `${inv.date} · Rs ${fmtNum(inv.subtotal)}`,
              badge: 'Invoice',
              badgeColor: 'text-[var(--brand-crimson)]',
              onExecute: () => {
                if (onOpenInvoice) onOpenInvoice(inv.id);
                else onNavigate('invoices', { invoiceTab: 'desk' });
                onClose();
              },
            })
          );
      }
    }

    matchingSlash.forEach((cmd) => {
      out.push({
        id: cmd.id,
        command: cmd.command,
        title: cmd.title,
        subtitle: cmd.displayPath ? `${cmd.displayPath} · ${cmd.subtitle}` : cmd.subtitle,
        badge: cmd.badge,
        badgeColor: cmd.badgeColor,
        shortcut: cmd.shortcut,
        onExecute: () => executeSlash(cmd),
      });
    });

    return out;
  }, [
    query,
    permittedSlashCommands,
    operatorRole,
    profileVisibility,
    products,
    customers,
    invoices,
    warehouses,
    brandConfigs,
    onQuickInvoice,
    onNavigate,
    onOpenInvoice,
    onOpenPartyLedger,
    onOpenQuickModal,
    onOpenTransfer,
    onOpenBrandCodes,
    onToggleTheme,
    onSignOut,
    onClose,
  ]);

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
          e.stopPropagation();
          const chosen = commandResults[clampedIdx];
          if (chosen) {
            window.setTimeout(() => chosen.onExecute(), 0);
          }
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
        className="w-full max-w-lg cadra-card p-5 shadow-[var(--shadow-dock)] animate-[modalIn_180ms_cubic-bezier(0.23,1,0.32,1)]"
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
                placeholder="Type / for slash commands (e.g. /bills, /cash, /suppliers) or search..."
                className="flex-1 bg-transparent text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border-none outline-none"
              />
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10px] font-semibold text-[var(--text-secondary)]">
                {ROLE_LABELS[operatorRole]}
              </span>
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

            {restrictedMatch && (
              <div
                role="alert"
                className="mt-3 px-3.5 py-2.5 rounded-xl bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/40 text-[12px] text-[var(--accent-coral)] flex items-center gap-2"
              >
                <Lock size={15} weight="bold" className="shrink-0" />
                <span>
                  <strong>Access Restricted:</strong> <code>{restrictedMatch.command}</code> (
                  {restrictedMatch.title}) requires{' '}
                  {restrictedMatch.roles.map((r) => ROLE_LABELS[r]).join(' or ')} sign-in.
                </span>
              </div>
            )}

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
                      <div className="text-[12.5px] font-semibold truncate flex items-center gap-2">
                        {item.command && (
                          <code
                            className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
                              isSelected
                                ? 'bg-white/15 text-amber-200'
                                : 'bg-[var(--bg-surface-subtle)] text-[var(--brand-crimson)]'
                            }`}
                          >
                            {item.command}
                          </code>
                        )}
                        <span className="truncate">{item.title}</span>
                      </div>
                      <div
                        className={`text-[11px] truncate mt-0.5 ${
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

              {commandResults.length === 0 && !restrictedMatch && (
                <div className="py-6 text-center text-[12px] text-[var(--text-muted)]">
                  No matching permitted slash commands, SKUs, parties, or invoices.
                </div>
              )}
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
              <div className="block">
                <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                  Product
                </span>
                <ProductSearchCombobox
                  products={products}
                  warehouses={warehouses}
                  brandConfigs={brandConfigs}
                  value={productId}
                  onSelect={(nextProd) => {
                    setSelectedProdOverride(nextProd.id);
                    setFromGodamOverride(pickBestGodam(nextProd, warehouses));
                  }}
                  placeholder="Search SKU, brand or size (e.g. KI-2625, 26*25)..."
                />
              </div>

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
