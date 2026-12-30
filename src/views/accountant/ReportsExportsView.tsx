import React, { useMemo, useState } from 'react';
import { DownloadSimple, FilePdf, FileXls } from '@phosphor-icons/react';
import {
  computeBrandProfitAnalysis,
  computeCustomerProfitAnalysis,
  computeMonthlySummary,
  computePeriodProfitSeries,
  computeProfitAndLossStatement,
  PeriodGranularity,
} from '../../engine/analytics';
import { useErpStore } from '../../store/useErpStore';
import { DatePickerInput } from '../../components/DatePickerInput';
import { formatPkr, pluralize } from '../../utils/format';
import { getKarachiTodayIso } from '../../utils/date';
import { exportBrandPriceListExcel, exportErpWorkbookExcel } from '../../utils/exportExcel';
import { exportProfitReportPdf } from '../../utils/exportPdf';

interface ReportsExportsViewProps {
  onShowToast: (msg: string) => void;
}

const AVG_LABELS: Record<PeriodGranularity, string> = {
  daily: 'Avg Sales / Day',
  weekly: 'Avg Sales / Week',
  monthly: 'Avg Sales / Month',
  yearly: 'Avg Sales / Year',
};

export const ReportsExportsView: React.FC<ReportsExportsViewProps> = ({ onShowToast }) => {
  const {
    warehouses,
    brands,
    products,
    customers,
    suppliers,
    invoices,
    ledgerEntries,
    expenses,
    openingPayable,
  } = useErpStore();

  const today = getKarachiTodayIso();
  const [startDate, setStartDate] = useState('2026-11-01');
  const [endDate, setEndDate] = useState(today);
  const [brandFilter, setBrandFilter] = useState('ALL');
  const [godamFilter, setGodamFilter] = useState('ALL');
  const [customerFilter, setCustomerFilter] = useState('ALL');
  const [granularity, setGranularity] = useState<PeriodGranularity>('daily');
  const [exporting, setExporting] = useState(false);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (inv.status === 'draft' || inv.status === 'void') return false;
      if (startDate && inv.date < startDate) return false;
      if (endDate && inv.date > endDate) return false;
      if (customerFilter !== 'ALL' && inv.customerId !== customerFilter) return false;
      if (brandFilter !== 'ALL' && !inv.lines.some((l) => l.brand === brandFilter)) return false;
      if (godamFilter !== 'ALL' && !inv.lines.some((l) => l.godam === godamFilter)) return false;
      return true;
    });
  }, [invoices, startDate, endDate, customerFilter, brandFilter, godamFilter]);

  const series = useMemo(
    () =>
      computePeriodProfitSeries({
        invoices: filteredInvoices,
        expenses,
        ledgerEntries,
        granularity,
        startDate,
        endDate,
      }),
    [filteredInvoices, expenses, ledgerEntries, granularity, startDate, endDate]
  );

  const pnl = useMemo(
    () =>
      computeProfitAndLossStatement({
        invoices: filteredInvoices,
        expenses,
        ledgerEntries,
        periodMode: 'custom',
        periodValue: endDate,
        startDate,
        endDate,
      }),
    [filteredInvoices, expenses, ledgerEntries, startDate, endDate]
  );

  const brandRows = useMemo(
    () => computeBrandProfitAnalysis(filteredInvoices),
    [filteredInvoices]
  );
  const custRows = useMemo(
    () => computeCustomerProfitAnalysis(filteredInvoices),
    [filteredInvoices]
  );

  const handleExcelExport = async () => {
    setExporting(true);
    try {
      await exportErpWorkbookExcel({
        warehouses,
        products: products.filter((p) => !p.archivedAt),
        customers,
        suppliers: suppliers.filter((s) => !s.deletedAt),
        invoices: filteredInvoices,
        ledgerEntries,
        expenses,
        openingPayable,
      });
      onShowToast('Downloaded Umair Autos Excel Report.');
    } catch {
      onShowToast('Excel export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleBrandRatesExcel = async () => {
    setExporting(true);
    try {
      const items = products.filter(
        (p) => !p.archivedAt && (brandFilter === 'ALL' || p.brand === brandFilter)
      );
      await exportBrandPriceListExcel(brandFilter === 'ALL' ? 'All-Brands' : brandFilter, items, true);
      onShowToast(`Exported rate list (${pluralize(items.length, 'SKU')}).`);
    } catch {
      onShowToast('Brand rate export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handlePdfExport = async () => {
    setExporting(true);
    try {
      const summary = computeMonthlySummary({
        invoices: filteredInvoices,
        products: products.filter((p) => !p.archivedAt),
        customers,
        suppliers: suppliers.filter((s) => !s.deletedAt),
        ledgerEntries,
        expenses: pnl.filteredExpenses,
        openingPayable,
      });
      await exportProfitReportPdf({
        periodLabel: `${startDate} to ${endDate}`,
        summary,
        expenses: pnl.filteredExpenses,
        customerProfits: custRows,
        brandProfits: brandRows,
      });
      onShowToast('Downloaded Profit & Loss PDF Report.');
    } catch {
      onShowToast('PDF export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filters & Exports */}
      <div className="cadra-card p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Start Date
            </span>
            <DatePickerInput value={startDate} onChange={setStartDate} ariaLabel="Start date" />
          </div>
          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              End Date
            </span>
            <DatePickerInput value={endDate} onChange={setEndDate} ariaLabel="End date" />
          </div>
          <div className="space-y-1">
            <label htmlFor="rpt-brand" className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Brand
            </label>
            <select
              id="rpt-brand"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
            >
              <option value="ALL">All Brands</option>
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="rpt-godam" className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Godown
            </label>
            <select
              id="rpt-godam"
              value={godamFilter}
              onChange={(e) => setGodamFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
            >
              <option value="ALL">All Godowns</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} · {w.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="rpt-cust" className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Customer
            </label>
            <select
              id="rpt-cust"
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
            >
              <option value="ALL">All Customers</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="rpt-gran" className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Breakdown
            </label>
            <select
              id="rpt-gran"
              value={granularity}
              onChange={(e) => setGranularity(e.target.value as PeriodGranularity)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            disabled={exporting}
            onClick={handleBrandRatesExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
          >
            <DownloadSimple size={14} />
            <span>Brand Rate List (.xlsx)</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExcelExport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent-emerald)] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
          >
            <FileXls size={15} />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handlePdfExport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
          >
            <FilePdf size={15} />
            <span>Profit Report PDF</span>
          </button>
        </div>
      </div>

      {/* KPI Strip — Exact Integer PKR & Fixed AVG SALES / DAY */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Total Sales ({pluralize(series.totals.invoiceCount, 'bill')})
          </div>
          <div className="text-[19px] font-bold text-[var(--text-primary)] mt-1">
            {formatPkr(series.totals.totalSales)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            {AVG_LABELS[granularity]}
          </div>
          <div className="text-[19px] font-bold text-[var(--text-primary)] mt-1">
            {formatPkr(series.averages.avgSales)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Gross Profit
          </div>
          <div className="text-[19px] font-bold text-[var(--accent-emerald)] mt-1">
            {formatPkr(pnl.grossProfit)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Expenses
          </div>
          <div className="text-[19px] font-bold text-[var(--accent-coral)] mt-1">
            {formatPkr(pnl.totalExpenses)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Net Profit ({startDate} to {endDate})
          </div>
          <div
            className={`text-[19px] font-bold mt-1 ${
              pnl.netProfit >= 0 ? 'text-[var(--accent-emerald)]' : 'text-[var(--accent-coral)]'
            }`}
          >
            {formatPkr(pnl.netProfit)}
          </div>
        </div>
      </div>

      {/* Period Breakdown */}
      <div className="cadra-card p-4 space-y-3">
        <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
          Period Breakdown
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-2 pr-2">Period</th>
                <th className="py-2 px-2 text-right">Bills</th>
                <th className="py-2 px-2 text-right">Sales</th>
                <th className="py-2 px-2 text-right">Cost</th>
                <th className="py-2 px-2 text-right">Gross Profit</th>
                <th className="py-2 px-2 text-right">Expenses</th>
                <th className="py-2 pl-2 text-right">Net Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
              {series.rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[var(--text-muted)]">
                    No posted bills in selected range.
                  </td>
                </tr>
              ) : (
                series.rows.map((r) => (
                  <tr key={r.periodKey}>
                    <td className="py-2 pr-2 font-semibold">{r.periodLabel}</td>
                    <td className="py-2 px-2 text-right">{r.invoiceCount}</td>
                    <td className="py-2 px-2 text-right">{formatPkr(r.totalSales)}</td>
                    <td className="py-2 px-2 text-right">{formatPkr(r.totalCost)}</td>
                    <td className="py-2 px-2 text-right text-[var(--accent-emerald)]">
                      {formatPkr(r.grossProfit)}
                    </td>
                    <td className="py-2 px-2 text-right text-[var(--accent-coral)]">
                      {formatPkr(r.expenses)}
                    </td>
                    <td className="py-2 pl-2 text-right font-bold">{formatPkr(r.netProfit)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Brand & Customer Profit Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="cadra-card p-4 space-y-2.5">
          <h2 className="text-[14px] font-bold text-[var(--text-primary)]">Profit by Brand</h2>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-2 pr-2">Brand</th>
                  <th className="py-2 px-2 text-right">Units</th>
                  <th className="py-2 px-2 text-right">Sales</th>
                  <th className="py-2 pl-2 text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                {brandRows.map((b) => (
                  <tr key={b.brand}>
                    <td className="py-2 pr-2 font-semibold">{b.brand}</td>
                    <td className="py-2 px-2 text-right">{b.unitsSold}</td>
                    <td className="py-2 px-2 text-right">{formatPkr(b.revenue)}</td>
                    <td className="py-2 pl-2 text-right font-bold text-[var(--accent-emerald)]">
                      {formatPkr(b.profit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="cadra-card p-4 space-y-2.5">
          <h2 className="text-[14px] font-bold text-[var(--text-primary)]">Profit by Customer</h2>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-2 pr-2">Customer</th>
                  <th className="py-2 px-2 text-right">Bills</th>
                  <th className="py-2 px-2 text-right">Sales</th>
                  <th className="py-2 pl-2 text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                {custRows.map((c) => (
                  <tr key={`${c.customerId}-${c.customerName}`}>
                    <td className="py-2 pr-2 font-semibold">{c.customerName}</td>
                    <td className="py-2 px-2 text-right">{c.invoiceCount}</td>
                    <td className="py-2 px-2 text-right">{formatPkr(c.revenue)}</td>
                    <td className="py-2 pl-2 text-right font-bold text-[var(--accent-emerald)]">
                      {formatPkr(c.profit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
