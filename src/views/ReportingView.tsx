import React, { useMemo, useState } from 'react';
import {
  ChartLineUp,
  CurrencyDollar,
  DownloadSimple,
  FilePdf,
  Lock,
  Package,
  Percent,
  Users,
} from '@phosphor-icons/react';
import { useErpStore } from '../store/useErpStore';
import { canSeeProfit, ROLE_LABELS } from '../schemas/erpSchemas';
import {
  computeBrandProfitAnalysis,
  computeCustomerProfitAnalysis,
  computeMonthlySummary,
  computeProductForecasting,
  computeProfitAndLossStatement,
} from '../engine/analytics';
import { MarginGauge, RevenueCostSpline, SplinePoint } from '../components/Charts';
import { DispatchActivityHeatmap } from '../components/ActivityDotMatrix';
import { SlidingTabs } from '../components/SlidingTabs';
import { addDaysToIso, getKarachiTodayIso } from '../utils/date';
import { exportProfitReportPdf } from '../utils/exportPdf';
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
    profileVisibility,
  } = useErpStore();
  const todayIso = useMemo(() => getKarachiTodayIso(), []);
  const showProfit = canSeeProfit(operatorRole, profileVisibility);
  const [subTab, setSubTab] = useState<'overview' | 'forecast' | 'customers'>('overview');
  const [plMode, setPlMode] = useState<'day' | 'month' | 'year' | 'custom' | 'all'>('month');
  const [plDate, setPlDate] = useState(() => todayIso);
  const [plMonth, setPlMonth] = useState(() => todayIso.slice(0, 7));
  const [plYear, setPlYear] = useState(() => todayIso.slice(0, 4));
  const [rangeMode, setRangeMode] = useState<'monthly' | 'daily' | 'custom'>('monthly');
  const [startDate, setStartDate] = useState(() => addDaysToIso(todayIso, -30));
  const [endDate, setEndDate] = useState(() => todayIso);
  const [exportingExcel, setExportingExcel] = useState(false);

  const plReport = useMemo(
    () =>
      computeProfitAndLossStatement({
        invoices,
        expenses,
        ledgerEntries,
        periodMode: plMode,
        periodValue: plMode === 'day' ? plDate : plMode === 'month' ? plMonth : plYear,
        startDate,
        endDate,
      }),
    [invoices, expenses, ledgerEntries, plMode, plDate, plMonth, plYear, startDate, endDate]
  );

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

  const brandProfits = useMemo(
    () => computeBrandProfitAnalysis(invoices),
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

  const liveSplineSeries = useMemo<SplinePoint[]>(() => {
    const byDate = new Map<string, { rev: number; cost: number }>();
    for (const inv of invoices) {
      const cur = byDate.get(inv.date) ?? { rev: 0, cost: 0 };
      cur.rev += inv.subtotal;
      cur.cost += Math.max(0, inv.subtotal - inv.totalProfit);
      byDate.set(inv.date, cur);
    }
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, totals]) => ({
        month: date.slice(5),
        rev: Math.round(totals.rev / 1000),
        cost: Math.round(totals.cost / 1000),
      }));
  }, [invoices]);

  const splineMaxY = useMemo(() => {
    const peak = Math.max(100, ...liveSplineSeries.map((pt) => pt.rev));
    return Math.ceil((peak * 1.15) / 50) * 50;
  }, [liveSplineSeries]);

  const exportCsv = () => {
    if (!showProfit) {
      onShowToast('Profit export is hidden for this profile by ADMIN 1 (Main)');
      return;
    }
    const rows: [string, unknown][] = [
      ['Period', plReport.periodLabel],
      ['Sales Revenue', plReport.revenue],
      ['Cost of Goods Sold', plReport.cogs],
      ['Gross Profit', plReport.grossProfit],
      ['Expenses', plReport.totalExpenses],
      ['Net Profit', plReport.netProfit],
      ['Stock Evaluation', summary.stockEvaluation],
      ['Total Receivables', summary.totalReceivables],
      ['Total Payables', summary.totalPayables],
    ];
    const csv = rows.map(([k, v]) => `${escapeCsvField(k)},${escapeCsvField(v)}`).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, 'umair-autos-karachi-monthly-summary.csv');
    onShowToast('Exported umair-autos-karachi-monthly-summary.csv');
  };

  const handleExportProfitPdf = () => {
    if (!showProfit) {
      onShowToast('Profit PDF report is hidden for this profile by ADMIN 1 (Main)');
      return;
    }
    exportProfitReportPdf({
      periodLabel: plReport.periodLabel,
      summary: {
        ...summary,
        revenue: plReport.revenue,
        grossProfit: plReport.grossProfit,
        expenses: plReport.totalExpenses,
        netProfit: plReport.netProfit,
      },
      expenses,
      customerProfits,
      brandProfits,
    });
    onShowToast(`Downloaded Umair-Autos-Profit-Report-${new Date().toISOString().slice(0, 10)}.pdf`);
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
            {ROLE_LABELS[operatorRole]}
          </span>
          <button
            type="button"
            onClick={handleExportProfitPdf}
            disabled={!showProfit}
            title={
              !showProfit
                ? 'Profit view disabled for this profile by ADMIN 1'
                : 'Download Profit & Loss PDF Report'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-[var(--shadow-pill)] disabled:opacity-50"
          >
            <FilePdf size={14} weight="bold" />
            <span>Profit Report (PDF)</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exportingExcel || !showProfit}
            title={
              !showProfit
                ? 'Profit view disabled for this profile by ADMIN 1'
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
            disabled={!showProfit}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-active-pill)] text-[var(--text-active-pill)] text-[12px] font-medium cursor-pointer btn-press shadow-[var(--shadow-pill)] disabled:opacity-50"
          >
            <DownloadSimple size={14} />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {!showProfit && (
        <div className="cadra-card px-4 py-2.5 flex items-center gap-2 bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 text-[12px] font-medium text-[var(--text-primary)]">
          <Lock size={14} weight="bold" className="text-[var(--accent-amber)]" />
          <span>Cost &amp; Net Profit analytics are hidden for {ROLE_LABELS[operatorRole]} — ask ADMIN 1 (Main) in Approvals → Profile Permissions to enable if needed.</span>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <article className="cadra-kpi-hero p-5 flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-kpi-hero-muted)]">
            <CurrencyDollar size={14} weight="bold" />
            <span>Net Profit ({plReport.periodLabel})</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums my-2">
            {!showProfit ? 'Hidden' : `Rs ${plReport.netProfit.toLocaleString()}`}
          </div>
          <span className="inline-flex w-fit px-2.5 py-0.5 rounded-full bg-[var(--bg-kpi-hero-chip)] text-[10.5px] font-medium tabular-nums">
            {!showProfit ? 'Restricted' : `Gross Rs ${plReport.grossProfit.toLocaleString()}`}
          </span>
        </article>

        <article className="cadra-kpi-accent p-5 flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-kpi-accent-muted)]">
            <Package size={14} weight="bold" />
            <span>Overall Stock Evaluation</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums my-2">
            {!showProfit ? 'Hidden' : `Rs ${summary.stockEvaluation.toLocaleString()}`}
          </div>
          <span className="inline-flex w-fit px-2.5 py-0.5 rounded-full bg-[var(--bg-kpi-accent-chip)] text-[10.5px] font-medium">
            {warehouses.length} Godowns
          </span>
        </article>

        <article className="cadra-card p-5 flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            <Percent size={14} weight="bold" />
            <span>Gross Profit Margin</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--text-primary)] tabular-nums my-2">
            {!showProfit ? 'Hidden' : `${plReport.grossMarginPct.toFixed(1)}%`}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            Sales Rs {plReport.revenue.toLocaleString()}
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
                <span>Live Sales &amp; Cost Basis Trend (Rs thousands)</span>
              </div>
            </div>
            {!showProfit ? (
              <div className="py-16 text-center text-[12px] text-[var(--text-muted)]">
                Sales vs Cost breakdown chart is hidden for this profile.
              </div>
            ) : liveSplineSeries.length >= 2 ? (
              <RevenueCostSpline
                data={liveSplineSeries}
                height={225}
                maxY={splineMaxY}
                defaultHoverIndex={liveSplineSeries.length - 1}
              />
            ) : (
              <div className="py-12 text-center text-[12px] text-[var(--text-muted)]">
                Create bills across 2+ dates to plot live sales vs cost spline.
              </div>
            )}
            <div className="mt-4 pt-3.5 border-t border-[var(--border-subtle)]">
              <DispatchActivityHeatmap invoices={invoices} />
            </div>
          </section>

          <section className="lg:col-span-4 cadra-card p-5 flex flex-col justify-between">
            <div className="text-[13px] font-semibold text-[var(--text-primary)]">
              Factory Margin Health
            </div>
            <MarginGauge
              valuePct={!showProfit ? 0 : grossMarginPct}
              label={!showProfit ? 'Margin Hidden' : 'Current Gross Margin'}
              sub={`Expenses Rs ${summary.expenses.toLocaleString()} · ${summary.hotProducts.length} active SKUs`}
            />
          </section>

          {/* Formal Profit & Loss Statement (P&L) — Per Day / Month / Year / Custom */}
          <section className="lg:col-span-12 cadra-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[14.5px] font-bold maxim-bar text-[var(--text-primary)] m-0">
                  Profit &amp; Loss Statement (P&amp;L) — {plReport.periodLabel}
                </h3>
                <p className="text-[11.5px] text-[var(--text-muted)] m-0 mt-0.5">
                  Switch between Per Day, Per Month, Per Year, Custom Date Range, or All Time
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                {(
                  [
                    { id: 'day', label: 'Per Day' },
                    { id: 'month', label: 'Per Month' },
                    { id: 'year', label: 'Per Year' },
                    { id: 'custom', label: 'Custom' },
                    { id: 'all', label: 'All Time' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPlMode(m.id)}
                    className={`px-3 py-1.5 rounded-full font-semibold cursor-pointer transition-colors ${
                      plMode === m.id
                        ? 'bg-[var(--brand-navy)] text-white'
                        : 'bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
                {plMode === 'day' && (
                  <input
                    type="date"
                    value={plDate}
                    onChange={(e) => setPlDate(e.target.value)}
                    aria-label="P&L day"
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                )}
                {plMode === 'month' && (
                  <input
                    type="month"
                    value={plMonth}
                    onChange={(e) => setPlMonth(e.target.value)}
                    aria-label="P&L month"
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                )}
                {plMode === 'year' && (
                  <input
                    type="number"
                    min={2020}
                    max={2035}
                    value={plYear}
                    onChange={(e) => setPlYear(e.target.value)}
                    aria-label="P&L year"
                    className="w-24 px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                  />
                )}
                {plMode === 'custom' && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      aria-label="P&L start date"
                      className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                    />
                    <span>to</span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      aria-label="P&L end date"
                      className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                    />
                  </div>
                )}
              </div>
            </div>

            {showProfit ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 rounded-xl border border-[var(--border-subtle)] overflow-hidden text-[12px] tabular-nums">
                  <div className="divide-y divide-[var(--border-subtle)]">
                    <div className="px-4 py-2.5 flex justify-between">
                      <span className="text-[var(--text-secondary)]">Gross Sales Revenue ({plReport.invoiceCount} bills · {plReport.unitsSold} pcs)</span>
                      <strong className="text-[var(--text-primary)]">Rs {plReport.revenue.toLocaleString()}</strong>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between">
                      <span className="text-[var(--text-secondary)]">Less: Cost of Goods Sold (COGS)</span>
                      <span className="text-[var(--brand-crimson)] font-medium">−Rs {plReport.cogs.toLocaleString()}</span>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between bg-[var(--bg-surface-subtle)] font-semibold">
                      <span>Gross Profit ({plReport.grossMarginPct.toFixed(1)}% margin)</span>
                      <span className="text-[var(--accent-emerald)]">Rs {plReport.grossProfit.toLocaleString()}</span>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between">
                      <span className="text-[var(--text-secondary)]">Less: Operating Expenses (Cash &amp; Bank)</span>
                      <span className="text-[var(--brand-crimson)] font-medium">−Rs {plReport.totalExpenses.toLocaleString()}</span>
                    </div>
                    <div className="px-4 py-3 flex justify-between bg-[var(--brand-navy)] text-white font-bold text-[13px]">
                      <span>Net Profit ({plReport.netMarginPct.toFixed(1)}% net margin)</span>
                      <span>Rs {plReport.netProfit.toLocaleString()}</span>
                    </div>
                    <div className="px-4 py-2 flex justify-between text-[11px] text-[var(--text-muted)]">
                      <span>Period Net Margin</span>
                      <span>{plReport.netMarginPct.toFixed(1)}%</span>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11.5px]">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                        <th className="py-2 pr-3">Period / Invoice</th>
                        <th className="py-2 pr-3 text-right">Bills</th>
                        <th className="py-2 pr-3 text-right">Revenue</th>
                        <th className="py-2 pr-3 text-right">Gross Profit</th>
                        <th className="py-2 pr-3 text-right">Expenses</th>
                        <th className="py-2 text-right">Net Profit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                      {plReport.breakdown.map((b) => (
                        <tr key={b.periodKey}>
                          <td className="py-2 pr-3 font-semibold text-[var(--text-primary)]">{b.periodKey}</td>
                          <td className="py-2 pr-3 text-right text-[var(--text-muted)]">{b.invoiceCount}</td>
                          <td className="py-2 pr-3 text-right">Rs {b.revenue.toLocaleString()}</td>
                          <td className="py-2 pr-3 text-right text-[var(--accent-emerald)]">
                            Rs {b.grossProfit.toLocaleString()}
                          </td>
                          <td className="py-2 pr-3 text-right text-[var(--brand-crimson)]">
                            Rs {b.expenses.toLocaleString()}
                          </td>
                          <td className="py-2 text-right font-bold text-[var(--text-primary)]">
                            Rs {b.netProfit.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                      {plReport.breakdown.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                            No sales or expense records in {plReport.periodLabel}.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="py-8 text-center text-[12px] text-[var(--text-muted)]">
                Profit &amp; Loss figures are hidden for {ROLE_LABELS[operatorRole]}.
              </div>
            )}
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
                      {row.revenue.toLocaleString()}
                      {showProfit && (
                        <>
                          {' '}
                          · Profit{' '}
                          <strong className="text-[var(--accent-emerald)]">Rs {row.profit.toLocaleString()}</strong>
                        </>
                      )}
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
                      {!showProfit ? 'Hidden' : `Rs ${row.profit.toLocaleString()}`}
                    </td>
                    <td className="py-3 text-right font-semibold text-[var(--text-primary)]">
                      {!showProfit ? '—' : `${row.marginPct}%`}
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
