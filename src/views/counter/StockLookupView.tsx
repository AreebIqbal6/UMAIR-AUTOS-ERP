import React, { useMemo, useRef, useState } from 'react';
import { ArrowsLeftRight, MagnifyingGlass, Prohibit, X } from '@phosphor-icons/react';
import { GodamId, Product } from '../../schemas/erpSchemas';
import { getTotalStock, matchesProductQuery, pickBestGodam } from '../../engine/inventory';
import { useErpStore } from '../../store/useErpStore';
import { DataTable, type ErpColumnDef } from '../../components/DataTable';
import { ProductSearchCombobox } from '../../components/ProductSearchCombobox';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { formatPkr, formatRowsLabel, pluralize } from '../../utils/format';

interface StockLookupViewProps {
  onShowToast: (msg: string) => void;
}

export const StockLookupView: React.FC<StockLookupViewProps> = ({ onShowToast }) => {
  const { warehouses, brands, brandConfigs, products, stockTransfers, transferStock, voidTransfer } =
    useErpStore();

  const [query, setQuery] = useState('');
  const [brandFilter, setBrandFilter] = useState('ALL');
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferProdId, setTransferProdId] = useState('');
  const [fromGodam, setFromGodam] = useState<GodamId>('');
  const [toGodam, setToGodam] = useState<GodamId>('');
  const [qty, setQty] = useState('1');
  const modalRef = useRef<HTMLDivElement>(null);

  useFocusTrap(transferOpen, modalRef, () => setTransferOpen(false));

  const activeProducts = useMemo(() => products.filter((p) => !p.archivedAt), [products]);

  const filtered = useMemo(() => {
    return activeProducts.filter((p) => {
      if (brandFilter !== 'ALL' && p.brand !== brandFilter) return false;
      if (query.trim() && !matchesProductQuery(p, query, warehouses, brandConfigs)) return false;
      return true;
    });
  }, [activeProducts, brandFilter, query, warehouses, brandConfigs]);

  const openTransfer = (prod?: Product) => {
    const chosen = prod ?? activeProducts.find((p) => getTotalStock(p) > 0) ?? activeProducts[0];
    const stocked = pickBestGodam(chosen, warehouses);
    const dest = warehouses.find((w) => w.id !== stocked)?.id ?? warehouses[0]?.id ?? 'GSA';
    setTransferProdId(chosen?.id ?? '');
    setFromGodam(stocked);
    setToGodam(dest);
    setQty('1');
    setTransferOpen(true);
  };

  const selectedTransferProd = activeProducts.find((p) => p.id === transferProdId);

  const columns = useMemo<ErpColumnDef<Product>[]>(() => {
    return [
      {
        id: 'sku',
        header: 'SKU',
        accessorFn: (p) => p.sku,
        cell: (info) => (
          <span className="font-mono text-[11.5px] font-bold text-[var(--text-primary)]">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        id: 'item',
        header: 'Brand & Item',
        accessorFn: (p) => `${p.brand} ${p.name}`,
        cell: ({ row }) => {
          const p = row.original;
          const rowsText = formatRowsLabel(p.rows);
          return (
            <div className="min-w-[180px]">
              <div className="font-semibold text-[var(--text-primary)]">
                {p.brand} · {p.name}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                {[p.size, rowsText, p.finType].filter(Boolean).join(' · ')}
              </div>
            </div>
          );
        },
      },
      {
        id: 'sellPrice',
        header: 'Sell Rate',
        accessorFn: (p) => p.sellPrice,
        cell: ({ row }) => (
          <span className="font-bold text-[var(--text-primary)] tabular-nums whitespace-nowrap">
            {formatPkr(row.original.sellPrice)}
          </span>
        ),
      },
      ...warehouses.map<ErpColumnDef<Product>>((wh) => ({
        id: `wh-${wh.id}`,
        header: wh.code,
        accessorFn: (p) => p.stockByGodam[wh.id] ?? 0,
        cell: ({ row }) => {
          const q = row.original.stockByGodam[wh.id] ?? 0;
          return (
            <span
              className={`tabular-nums ${
                q > 0 ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-muted)]/50'
              }`}
            >
              {q}
            </span>
          );
        },
      })),
      {
        id: 'total',
        header: 'Total',
        accessorFn: (p) => getTotalStock(p),
        cell: ({ row }) => {
          const total = getTotalStock(row.original);
          return (
            <span
              className={`font-bold tabular-nums ${
                total === 0 ? 'text-[var(--accent-coral)]' : 'text-[var(--accent-emerald)]'
              }`}
            >
              {pluralize(total, 'pc')}
            </span>
          );
        },
      },
      {
        id: 'action',
        header: '',
        enableSorting: false,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openTransfer(row.original);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--brand-navy)] text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
          >
            <ArrowsLeftRight size={12} />
            <span>Move</span>
          </button>
        ),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouses]);

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = transferStock({
      productId: transferProdId,
      fromGodam,
      toGodam,
      qty: Math.floor(Number(qty) || 0),
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setTransferOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="cadra-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <MagnifyingGlass
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="search"
              aria-label="Search stock"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search SKU (KI-2625), brand, size, 5R, godown..."
              className="w-full pl-9 pr-3 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
            />
          </div>
          <select
            aria-label="Filter by brand"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="px-3 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
          >
            <option value="ALL">All Brands ({brands.length})</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => openTransfer()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12.5px] font-semibold cursor-pointer btn-press"
        >
          <ArrowsLeftRight size={15} />
          <span>Transfer Stock</span>
        </button>
      </div>

      <div className="cadra-card p-4">
        <DataTable
          data={filtered}
          columns={columns}
          pageSize={25}
          emptyMessage="No matching items found in stock."
        />
      </div>

      {stockTransfers.length > 0 && (
        <div className="cadra-card p-4 space-y-3">
          <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
            Recent Transfers ({stockTransfers.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-2 pr-2">Ref #</th>
                  <th className="py-2 px-2">Date</th>
                  <th className="py-2 px-2">Item</th>
                  <th className="py-2 px-2">Route</th>
                  <th className="py-2 px-2 text-right">Qty</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 pl-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                {stockTransfers.slice(0, 15).map((tr) => (
                  <tr key={tr.id}>
                    <td className="py-2 pr-2 font-mono font-bold">{tr.id}</td>
                    <td className="py-2 px-2 text-[var(--text-muted)]">{tr.date}</td>
                    <td className="py-2 px-2 font-medium">{tr.productName}</td>
                    <td className="py-2 px-2 font-mono">
                      {tr.fromGodam} → {tr.toGodam}
                    </td>
                    <td className="py-2 px-2 text-right font-bold">{pluralize(tr.qty, 'pc')}</td>
                    <td className="py-2 px-2 uppercase text-[10.5px] font-semibold">
                      {tr.status === 'void' ? (
                        <span className="text-[var(--accent-coral)]">Void</span>
                      ) : (
                        <span className="text-[var(--accent-emerald)]">Posted</span>
                      )}
                    </td>
                    <td className="py-2 pl-2 text-right">
                      {tr.status !== 'void' && (
                        <button
                          type="button"
                          onClick={() => {
                            const res = voidTransfer(tr.id, 'Reversed from stock lookup');
                            onShowToast(res.ok ? res.message : res.error);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] text-[11px] font-semibold cursor-pointer"
                        >
                          <Prohibit size={12} />
                          <span>Reverse</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Searchable Transfer Modal */}
      {transferOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setTransferOpen(false)}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-label="Transfer Stock"
            className="w-full max-w-md cadra-card p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
                Transfer Stock Between Warehouses
              </h2>
              <button
                type="button"
                onClick={() => setTransferOpen(false)}
                aria-label="Close transfer modal"
                className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleTransferSubmit} className="space-y-3">
              <div className="space-y-1">
                <span className="block text-[11.5px] font-semibold text-[var(--text-secondary)]">
                  Product
                </span>
                <ProductSearchCombobox
                  products={activeProducts}
                  warehouses={warehouses}
                  brandConfigs={brandConfigs}
                  value={transferProdId}
                  showCostHint={false}
                  onSelect={(prod) => {
                    setTransferProdId(prod.id);
                    const stocked = pickBestGodam(prod, warehouses);
                    setFromGodam(stocked);
                    const alt = warehouses.find((w) => w.id !== stocked)?.id ?? warehouses[0]?.id ?? '';
                    setToGodam(alt);
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="trf-from"
                    className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
                  >
                    From Warehouse
                  </label>
                  <select
                    id="trf-from"
                    value={fromGodam}
                    onChange={(e) => setFromGodam(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} ({selectedTransferProd?.stockByGodam[w.id] ?? 0} pcs)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="trf-to"
                    className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
                  >
                    To Warehouse
                  </label>
                  <select
                    id="trf-to"
                    value={toGodam}
                    onChange={(e) => setToGodam(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} ({selectedTransferProd?.stockByGodam[w.id] ?? 0} pcs)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="trf-qty"
                  className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
                >
                  Quantity (pcs)
                </label>
                <input
                  id="trf-qty"
                  type="number"
                  min={1}
                  required
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] tabular-nums"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferOpen(false)}
                  className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press"
                >
                  Confirm Transfer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
