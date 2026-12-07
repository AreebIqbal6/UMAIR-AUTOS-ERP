import React, { useMemo, useState } from 'react';
import {
  ChartLineUp,
  CurrencyDollar,
  DownloadSimple,
  Package,
  Percent,
  Users,
} from '@phosphor-icons/react';
import { useErpStore } from '../store/useErpStore';
import {
  computeCustomerProfitAnalysis,
  computeMonthlySummary,
  computeProductForecasting,
} from '../engine/analytics';
import { YEARLY_REVENUE_SERIES } from '../data/seedData';
import { MarginGauge, RevenueCostSpline } from '../components/Charts';
import { DispatchActivityHeatmap } from '../components/ActivityDotMatrix';
import { SlidingTabs } from '../components/SlidingTabs';
import { addDaysToIso, getKarachiTodayIso } from '../utils/date';
import { escapeCsvField, triggerBlobDownload } from '../utils/exportSafe';

export const ReportingView: React.FC<{ onShowToast: (msg: string) => void }> = ({
  onShowToast,
}) => {
  const {
    warehouses,
    products,
    customers,
    suppliers,
    invoices,
    ledgerEntries,
    expenses,
    openingPayable,
    operatorRole,
  } = useErpStore();
  const todayIso = useMemo(() => getKarachiTodayIso(), []);
  const [subTab, setSubTab] = useState<'overview' | 'forecast' | 'customers'>('overview');
  const [rangeMode, setRangeMode] = useState<'monthly' | 'daily' | 'custom'>('monthly');
  const [startDate, setStartDate] = useState(() => addDaysToIso(todayIso, -30));
  const [endDate, setEndDate] = useState(() => todayIso);
  const [exportingExcel, setExportingExcel] = useState(false);

  const vendorPayable = useMemo(
    () => suppliers.reduce((s, v) => s + Math.max(0, v.totalBilled - v.totalPaid), 0),
    [suppliers]
  );

  const summary = useMemo(
    () =>
      computeMonthlySummary({
        invoices,
        products,
        customers,
        ledgerEntries,
        expenses,
        openingPayable: openingPayable + vendorPayable,
      }),
    [invoices, products, customers, ledgerEntries, expenses, openingPayable, vendorPayable]
  );

  const customerProfits = useMemo(
    () => computeCustomerProfitAnalysis(invoices),
    [invoices]
  );

  const forecastRows = useMemo(() => {
    if (rangeMode === 'daily') {
      return computeProductForecasting(invoices, products, {
        startDate: todayIso,
        endDate: todayIso,
      });
    }
    if (rangeMode === 'custom') {
      return computeProductForecasting(invoices, products, { startDate, endDate });
    }
    return computeProductForecasting(invoices, products, {});
  }, [invoices, products, rangeMode, startDate, endDate, todayIso]);

  const grossMarginPct =
    summary.revenue > 0 ? (summary.grossProfit / summary.revenue) * 100 : 0;

  const exportCsv = () => {
    const rows: [string, unknown][] = [
      ['Metric', 'Value'],
      ['Monthly Sales', summary.revenue],
      ['Gross Profit', summary.grossProfit],
      ['Expenses', summary.expenses],
      ['Net Profit', summary.netProfit],
      ['Stock Evaluation', summary.stockEvaluation],
      ['Total Receivables', summary.totalReceivables],
      ['Total Payables', summary.totalPayables],
    ];
    const csv = rows.map(([k, v]) => `${escapeCsvField(k)},${escapeCsvField(v)}`).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, 'umair-autos-karachi-monthly-summary.csv');
    onShowToast('Exported umair-autos-karachi-monthly-summary.csv');
  };

  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      const { exportErpWorkbookExcel } = await import('../utils/exportExcel');
      await exportErpWorkbookExcel({
        warehouses,
        products,
        customers,
        suppliers,
        invoices,
        ledgerEntries,
        expenses,
        openingPayable,
      });
      onShowToast('Exported formatted 4-sheet Excel workbook (.xlsx)');
    } catch {
      onShowToast('Excel export failed — try CSV export');
    } finally {
      setExportingExcel(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingTabs
          variant="sub-tabs"
          activeId={subTab}
          onChange={setSubTab}
          items={[
            { id: 'overview', label: 'Monthly Summary' },
            { id: 'forecast', label: 'Product Forecasting' },
            { id: 'customers', label: 'Customer-Wise Profit' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Role: {operatorRole.replace('_', ' ')}
          </span>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exportingExcel || operatorRole === 'billing_clerk'}
            title={
              operatorRole === 'billing_clerk'
                ? 'Restricted to Manager or Owner role'
                : 'Export formatted 4-sheet .xlsx workbook'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-[var(--shadow-pill)] disabled:opacity-50"
          >
            <DownloadSimple size={14} weight="bold" />
            <span>{exportingExcel ? 'Exporting...' : 'Export Excel (.xlsx)'}</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-active-pill)] text-[var(--text-active-pill)] text-[12px] font-medium cursor-pointer btn-press shadow-[var(--shadow-pill)]"
          >
            <DownloadSimple size={14} />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <article className="cadra-kpi-hero p-5 flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-kpi-hero-muted)]">
            <CurrencyDollar size={14} weight="bold" />
            <span>Net Profit (After Expenses)</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums my-2">
            Rs {summary.netProfit.toLocaleString()}
          </div>
          <span className="inline-flex w-fit px-2.5 py-0.5 rounded-full bg-[var(--bg-kpi-hero-chip)] text-[10.5px] font-medium tabular-nums">
            Gross Rs {summary.grossProfit.toLocaleString()}
          </span>
        </article>

        <article className="cadra-kpi-accent p-5 flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-kpi-accent-muted)]">
            <Package size={14} weight="bold" />
            <span>Overall Stock Evaluation</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums my-2">
            Rs {summary.stockEvaluation.toLocaleString()}
          </div>
          <span className="inline-flex w-fit px-2.5 py-0.5 rounded-full bg-[var(--bg-kpi-accent-chip)] text-[10.5px] font-medium">
            {warehouses.length} Warehouses
          </span>
        </article>

        <article className="cadra-card p-5 flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            <Percent size={14} weight="bold" />
            <span>Gross Profit Margin</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--text-primary)] tabular-nums my-2">
            {grossMarginPct.toFixed(1)}%
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Sales Rs {summary.revenue.toLocaleString()}
          </div>
        </article>

        <article className="cadra-card p-5 flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            <Users size={14} weight="bold" />
            <span>Receivable vs Payable</span>
          </div>
          <div className="text-[22px] font-semibold tracking-[-0.03em] text-[var(--accent-emerald)] tabular-nums my-2">
            Rs {summary.totalReceivables.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--accent-coral)] font-semibold tabular-nums">
            Payables: Rs {summary.totalPayables.toLocaleString()}
          </div>
        </article>
      </div>

      {subTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-8 cadra-card p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                <ChartLineUp size={15} />
                <span>Sales &amp; Cost Basis Overview</span>
              </div>
            </div>
            <RevenueCostSpline data={YEARLY_REVENUE_SERIES} height={225} maxY={1400} defaultHoverIndex={4} />
            <div className="mt-4 pt-3.5 border-t border-[var(--border-subtle)]">
              <DispatchActivityHeatmap invoices={invoices} />
            </div>
          </section>

          <section className="lg:col-span-4 cadra-card p-5 flex flex-col justify-between">
            <div className="text-[13px] font-semibold text-[var(--text-primary)]">
              Factory Margin Health
            </div>
            <MarginGauge
              valuePct={grossMarginPct}
              label="Current Gross Margin"
              sub={`Expenses Rs ${summary.expenses.toLocaleString()} · ${summary.hotProducts.length} active SKUs`}
            />
          </section>
        </div>
      )}

      {subTab === 'forecast' && (
        <section className="cadra-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                Product Forecasting &amp; Hot Products
              </h3>
              <p className="text-[11.5px] text-[var(--text-muted)] m-0">
                Visual velocity of units sold across daily, monthly, or custom date ranges
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SlidingTabs
                variant="segment"
                activeId={rangeMode}
                onChange={setRangeMode}
                items={[
                  { id: 'daily', label: 'Daily (Today)' },
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'custom', label: 'Custom Range' },
                ]}
              />
              {rangeMode === 'custom' && (
                <div className="flex items-center gap-1.5 text-[11.5px]">
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    aria-label="Forecast start date"
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  <span>to</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    aria-label="Forecast end date"
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {forecastRows.map((row) => {
              const maxUnits = forecastRows[0]?.unitsSold || 1;
              const pct = Math.max(12, Math.round((row.unitsSold / maxUnits) * 100));
              return (
                <div key={row.productId} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {row.label} <span className="text-[var(--text-muted)] font-normal">({row.category})</span>
                    </span>
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      <strong className="text-[var(--text-primary)]">{row.unitsSold} pcs</strong> · Rs{' '}
                      {row.revenue.toLocaleString()} · Profit{' '}
                      <strong className="text-[var(--accent-emerald)]">Rs {row.profit.toLocaleString()}</strong>
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent-blue)] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {forecastRows.length === 0 && (
              <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                No product sales recorded for the selected date range.
              </div>
            )}
          </div>
        </section>
      )}

      {subTab === 'customers' && (
        <section className="cadra-card p-5">
          <h3 className="text-[14px] font-semibold text-[var(--text-primary)] mb-3">
            Customer-Wise Profit Analysis (Monthly Earnings per Party)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                  <th className="py-2 pr-3">Customer / Party</th>
                  <th className="py-2 pr-3 text-right">Invoices</th>
                  <th className="py-2 pr-3 text-right">Total Billed</th>
                  <th className="py-2 pr-3 text-right">Net Profit Earned</th>
                  <th className="py-2 text-right">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                {customerProfits.map((row) => (
                  <tr key={row.customerId}>
                    <td className="py-3 pr-3 font-semibold text-[var(--text-primary)]">
                      {row.customerName}
                    </td>
                    <td className="py-3 pr-3 text-right text-[var(--text-secondary)]">
                      {row.invoiceCount}
                    </td>
                    <td className="py-3 pr-3 text-right font-medium text-[var(--text-primary)]">
                      Rs {row.revenue.toLocaleString()}
                    </td>
                    <td className="py-3 pr-3 text-right font-semibold text-[var(--accent-emerald)]">
                      Rs {row.profit.toLocaleString()}
                    </td>
                    <td className="py-3 text-right font-semibold text-[var(--text-primary)]">
                      {row.marginPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
