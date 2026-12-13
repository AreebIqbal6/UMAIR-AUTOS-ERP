import React, { useMemo, useRef, useState } from 'react';
import { Check, DownloadSimple, MagnifyingGlass, UploadSimple, X } from '@phosphor-icons/react';
import type { Product } from '../../schemas/erpSchemas';
import { matchesProductQuery } from '../../engine/inventory';
import { useErpStore } from '../../store/useErpStore';
import { buildPriceListCsvTemplate, parsePriceListFile } from '../../utils/priceListImport';
import { triggerBlobDownload } from '../../utils/exportSafe';
import { useFocusTrap } from '../../hooks/useFocusTrap';

interface BulkRateEditorModalProps {
  open: boolean;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

export const BulkRateEditorModal: React.FC<BulkRateEditorModalProps> = ({
  open,
  onClose,
  onShowToast,
}) => {
  const { warehouses, products, brands, operatorRole, bulkUpdateProductPricing } = useErpStore();
  const isCashier = operatorRole === 'cashier';

  const [brandFilter, setBrandFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, { avgCost: number; sellPrice: number }>>({});
  const [reason, setReason] = useState('');
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLFormElement>(null);

  useFocusTrap(open, dialogRef, onClose);

  const filtered = useMemo(() => {
    return products
      .filter((p) => (brandFilter === 'All' ? true : p.brand === brandFilter))
      .filter((p) => matchesProductQuery(p, search, warehouses))
      .slice(0, 100);
  }, [products, warehouses, brandFilter, search]);

  if (!open) return null;

  const handleDownloadTemplate = () => {
    const csv = buildPriceListCsvTemplate(products, !isCashier);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, 'umair-autos-rate-list-template.csv');
    onShowToast('Downloaded rate list CSV template — edit rates and upload back here');
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImporting(true);
    try {
      const res = await parsePriceListFile(file, products);
      if (res.matchedCount === 0) {
        onShowToast('No matching SKUs with updated prices found in file');
        return;
      }

      setDrafts((prev) => {
        const next = { ...prev };
        for (const [productId, vals] of Object.entries(res.matched)) {
          const orig = products.find((p) => p.id === productId);
          next[productId] = {
            avgCost: isCashier ? (orig?.avgCost ?? vals.avgCost) : vals.avgCost,
            sellPrice: vals.sellPrice,
          };
        }
        return next;
      });
      onShowToast(`Loaded ${res.matchedCount} rate updates from ${file.name} — review & Save`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to parse price list file');
    } finally {
      setImporting(false);
    }
  };

  const updateDraft = (p: Product, field: 'avgCost' | 'sellPrice', raw: string) => {
    const num = Math.max(0, Number(raw) || 0);
    setDrafts((prev) => ({
      ...prev,
      [p.id]: {
        avgCost: field === 'avgCost' ? num : (prev[p.id]?.avgCost ?? p.avgCost),
        sellPrice: field === 'sellPrice' ? num : (prev[p.id]?.sellPrice ?? p.sellPrice),
      },
    }));
  };

  const dirtyUpdates = Object.entries(drafts).map(([productId, vals]) => ({
    productId,
    ...vals,
  }));

  const handleSaveAll = (e: React.FormEvent) => {
    e.preventDefault();
    if (dirtyUpdates.length === 0) {
      onShowToast('Edit at least one Cost or Sell Rate first');
      return;
    }
    const res = bulkUpdateProductPricing(dirtyUpdates, reason);
    if (res.ok) {
      onShowToast(res.message);
      setDrafts({});
      setReason('');
      onClose();
    } else {
      onShowToast(res.error);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <form
        ref={dialogRef}
        onSubmit={handleSaveAll}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        className="w-full max-w-4xl cadra-card p-5 space-y-4 shadow-[var(--shadow-dock)] max-h-[88vh] flex flex-col"
      >
        <div className="flex items-start justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
              Bulk Rate Sheet Editor {isCashier ? '(Cashier Price Request)' : ''}
            </h2>
            <p className="text-[11.5px] text-[var(--text-muted)] m-0">
              {isCashier
                ? 'Cashier rate edits are queued into Approvals and go live once Admin approves.'
                : 'Filter by brand and Tab through rows to update placeholder rates quickly.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bulk rate editor"
            className="p-1.5 rounded-full text-[var(--text-muted)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv"
              onChange={handleFileImport}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press disabled:opacity-50"
            >
              <UploadSimple size={13} weight="bold" />
              <span>{importing ? 'Reading File...' : 'Upload Excel / CSV'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] cursor-pointer"
            >
              <DownloadSimple size={13} />
              <span>Download Template (.csv)</span>
            </button>
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">
            Matches by SKU (KI-2625) or Brand + Name
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[12px]">
          <div className="sm:col-span-2 flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
            <MagnifyingGlass size={14} className="text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search brand, 26*25, KI-2625..."
              className="w-full bg-transparent outline-none"
            />
          </div>
          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            aria-label="Filter bulk editor by brand"
            className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
          >
            <option value="All">Brand: All ({brands.length})</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        {isCashier && (
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for Admin price approval (e.g. supplier rate revised)..."
            className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
          />
        )}

        <div className="flex-1 overflow-y-auto border border-[var(--border-subtle)] rounded-xl">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead className="sticky top-0 bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                <th className="py-2 px-3">SKU</th>
                <th className="py-2 px-3">Brand &amp; Item</th>
                {!isCashier && <th className="py-2 px-3 text-right">Avg Cost (Rs)</th>}
                <th className="py-2 px-3 text-right">Sell Rate (Rs)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
              {filtered.map((p) => {
                const draft = drafts[p.id];
                const isModified = Boolean(draft);
                return (
                  <tr
                    key={p.id}
                    className={isModified ? 'bg-[var(--brand-crimson-soft)]/25' : ''}
                  >
                    <td className="py-2 px-3 font-mono text-[11px] text-[var(--text-muted)]">
                      {p.sku}
                    </td>
                    <td className="py-2 px-3 font-semibold text-[var(--text-primary)]">
                      {p.brand} · {p.name}
                    </td>
                    {!isCashier && (
                      <td className="py-1.5 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          value={draft?.avgCost ?? p.avgCost}
                          onChange={(e) => updateDraft(p, 'avgCost', e.target.value)}
                          className="w-28 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-right"
                        />
                      </td>
                    )}
                    <td className="py-1.5 px-3 text-right">
                      <input
                        type="number"
                        min={1}
                        value={draft?.sellPrice ?? p.sellPrice}
                        onChange={(e) => updateDraft(p, 'sellPrice', e.target.value)}
                        className="w-28 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-right font-semibold"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
            Showing {filtered.length} SKUs · {dirtyUpdates.length} edited
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
            >
              <Check size={13} weight="bold" />
              <span>
                {isCashier
                  ? `Submit ${dirtyUpdates.length} For Approval`
                  : `Save ${dirtyUpdates.length} Rate(s)`}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
