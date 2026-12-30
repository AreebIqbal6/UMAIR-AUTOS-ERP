import React, { useMemo, useState } from 'react';
import { ArrowRight, FileXls, WarningCircle } from '@phosphor-icons/react';
import { computeMonthlySummary } from '../../engine/analytics';
import { getTotalStock } from '../../engine/inventory';
import { computeCashDrawerSummary, computeCashFlowTimeline } from '../../engine/ledger';
import { useErpStore } from '../../store/useErpStore';
import { CashFlowBars } from '../../components/Charts';
import { formatPkr, formatRowsLabel, pluralize } from '../../utils/format';
import { exportBrandPriceListExcel } from '../../utils/exportExcel';

interface AdminOverviewViewProps {
  onNavigate: (path: string) => void;
  onShowToast: (msg: string) => void;
}

export const AdminOverviewView: React.FC<AdminOverviewViewProps> = ({
  onNavigate,
  onShowToast,
}) => {
  const {
    warehouses,
    brands,
    products,
    customers,
    suppliers,
    invoices,
    ledgerEntries,
    expenses,
    approvals,
    registeredDevices,
    openingCash,
    openingBank,
    openingPayable,
    counterPrivacyHidden,
  } = useErpStore();

  const [selectedBrand, setSelectedBrand] = useState('ALL');
  const activeProducts = useMemo(() => products.filter((p) => !p.archivedAt), [products]);

  const summary = useMemo(
    () =>
      computeMonthlySummary({
        invoices,
        products: activeProducts,
        customers,
        suppliers,
        ledgerEntries,
        expenses,
        openingPayable,
      }),
    [invoices, activeProducts, customers, suppliers, ledgerEntries, expenses, openingPayable]
  );

  const drawer = useMemo(
    () => computeCashDrawerSummary(openingCash, openingBank, ledgerEntries, expenses),
    [openingCash, openingBank, ledgerEntries, expenses]
  );

  const timeline = useMemo(
    () => computeCashFlowTimeline(openingCash, openingBank, ledgerEntries, expenses),
    [openingCash, openingBank, ledgerEntries, expenses]
  );

  const pendingApprovals = approvals.filter((a) => a.status === 'pending').length;
  const pendingDevices = registeredDevices.filter((d) => d.status === 'pending').length;
  const lowStockCount = activeProducts.filter(
    (p) => p.reorderPoint > 0 && getTotalStock(p) <= p.reorderPoint
  ).length;

  // Never show "Review 0 pending device requests"
  const tasks = [
    pendingApprovals > 0
      ? {
          label: `Review ${pluralize(pendingApprovals, 'pending approval')}`,
          path: '/admin/audit',
        }
      : null,
    pendingDevices > 0
      ? {
          label: `Review ${pluralize(pendingDevices, 'pending device request')}`,
          path: '/admin/settings',
        }
      : null,
    lowStockCount > 0
      ? {
          label: `Restock ${pluralize(lowStockCount, 'low-stock SKU')}`,
          path: '/admin/inventory',
        }
      : null,
    summary.totalReceivables > 0
      ? {
          label: `Follow up ${formatPkr(summary.totalReceivables)} in customer receivables`,
          path: '/accountant/customers',
        }
      : null,
  ].filter(Boolean) as { label: string; path: string }[];

  const brandProducts = useMemo(
    () =>
      activeProducts
        .filter((p) => selectedBrand === 'ALL' || p.brand === selectedBrand)
        .slice(0, 40),
    [activeProducts, selectedBrand]
  );

  const handleExportBrandList = async () => {
    const items = activeProducts.filter(
      (p) => selectedBrand === 'ALL' || p.brand === selectedBrand
    );
    await exportBrandPriceListExcel(
      selectedBrand === 'ALL' ? 'All-Brands' : selectedBrand,
      items,
      !counterPrivacyHidden
    );
    onShowToast(`Exported ${pluralize(items.length, 'SKU')} to Excel.`);
  };

  return (
    <div className="space-y-5">
      {/* Reconciled KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="p-4 rounded-2xl bg-[var(--bg-kpi-hero)] text-[var(--text-kpi-hero)]">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-kpi-hero-muted)]">
            Total Sales
          </div>
          <div className="text-[22px] font-bold mt-1">{formatPkr(summary.revenue)}</div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Receivables (AR)
          </div>
          <div className="text-[20px] font-bold text-[var(--text-primary)] mt-1">
            {formatPkr(summary.totalReceivables)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Supplier Payables (AP)
          </div>
          <div className="text-[20px] font-bold text-[var(--text-primary)] mt-1">
            {formatPkr(summary.totalPayables)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Stock Valuation ({pluralize(warehouses.length, 'godown')})
          </div>
          <div className="text-[20px] font-bold text-[var(--text-primary)] mt-1">
            {formatPkr(summary.stockEvaluation)}
          </div>
        </div>

        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Cash in Drawer
          </div>
          <div className="text-[20px] font-bold text-[var(--text-primary)] mt-1">
            {formatPkr(drawer.cashInDrawer)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Bank &amp; Wallets
          </div>
          <div className="text-[20px] font-bold text-[var(--text-primary)] mt-1">
            {formatPkr(drawer.bankBalance)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Operating Expenses
          </div>
          <div className="text-[20px] font-bold text-[var(--accent-coral)] mt-1">
            {formatPkr(summary.expenses)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Net Profit
          </div>
          <div
            className={`text-[20px] font-bold mt-1 ${
              counterPrivacyHidden
                ? 'text-[var(--text-muted)]'
                : summary.netProfit >= 0
                  ? 'text-[var(--accent-emerald)]'
                  : 'text-[var(--accent-coral)]'
            }`}
          >
            {counterPrivacyHidden ? 'Hidden' : formatPkr(summary.netProfit)}
          </div>
        </div>
      </div>

      {/* Chart + Actionable Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 cadra-card p-5 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
              Cash &amp; Bank Flow
            </h2>
            <span className="text-[11px] text-[var(--text-muted)]">
              Real posted transactions
            </span>
          </div>
          <CashFlowBars timeline={timeline} />
        </div>

        <div className="lg:col-span-4 cadra-card p-5 space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--text-primary)]">Actionable Tasks</h2>
          {tasks.length === 0 ? (
            <div className="py-6 text-center text-[12.5px] text-[var(--text-muted)]">
              All clear — no pending actions right now.
            </div>
          ) : (
            <div className="space-y-2">
              {tasks.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  onClick={() => onNavigate(t.path)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--brand-navy)] text-left text-[12.5px] font-medium cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <WarningCircle size={15} className="shrink-0 text-[var(--accent-amber)]" />
                    <span className="truncate">{t.label}</span>
                  </span>
                  <ArrowRight size={14} className="shrink-0 text-[var(--text-muted)]" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Brand Item & Rate List with Wired Excel Export */}
      <div className="cadra-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
              Brand Item &amp; Rate List
            </h2>
            <select
              aria-label="Filter rate list by brand"
              value={selectedBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
              className="px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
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
            onClick={handleExportBrandList}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white text-[12px] font-semibold cursor-pointer btn-press"
          >
            <FileXls size={15} />
            <span>Export Excel</span>
          </button>
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-2 pr-2">SKU</th>
                <th className="py-2 px-2">Brand</th>
                <th className="py-2 px-2">Size / Rows</th>
                {!counterPrivacyHidden && <th className="py-2 px-2 text-right">Avg Cost</th>}
                <th className="py-2 px-2 text-right">Sell Rate</th>
                <th className="py-2 pl-2 text-right">Stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
              {brandProducts.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-2 font-mono font-semibold">{p.sku}</td>
                  <td className="py-2 px-2">{p.brand}</td>
                  <td className="py-2 px-2 text-[var(--text-muted)]">
                    {[p.size, formatRowsLabel(p.rows)].filter(Boolean).join(' · ')}
                  </td>
                  {!counterPrivacyHidden && (
                    <td className="py-2 px-2 text-right">{formatPkr(p.avgCost)}</td>
                  )}
                  <td className="py-2 px-2 text-right font-semibold">{formatPkr(p.sellPrice)}</td>
                  <td className="py-2 pl-2 text-right">{pluralize(getTotalStock(p), 'pc')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
