import React, { useMemo, useState } from 'react';
import {
  ChartLineUp,
  CheckCircle,
  CurrencyDollar,
  DownloadSimple,
  FilePdf,
  Lock,
  Package,
  Percent,
  Scales,
  Users,
} from '@phosphor-icons/react';
import { useErpStore } from '../store/useErpStore';
import { canSeeProfit, ROLE_LABELS } from '../schemas/erpSchemas';
import { buildDoubleEntryTrialBalance } from '../engine/doubleEntry';
import {
  computeBrandProfitAnalysis,
  computeCustomerProfitAnalysis,
  computeMonthlySummary,
  computePeriodProfitSeries,
  computeProductForecasting,
  computeProfitAndLossStatement,
  PeriodGranularity,
  ProfitPeriodMode,
} from '../engine/analytics';
import { DatePickerInput } from '../components/DatePickerInput';
import { MarginGauge, RevenueCostSpline, SplinePoint } from '../components/Charts';
import { DispatchActivityHeatmap } from '../components/ActivityDotMatrix';
import { SlidingTabs } from '../components/SlidingTabs';
import { addDaysToIso, getKarachiTodayIso } from '../utils/date';
import { exportProfitReportPdf } from '../utils/exportPdf';
import { escapeCsvField, triggerBlobDownload } from '../utils/exportSafe';
import { fmtNum } from '../utils/format';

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
    openingCash,
    openingBank,
    openingPayable,
    startDate: fiscalStartDate,
    operatorRole,
    profileVisibility,
  } = useErpStore();
  const todayIso = useMemo(() => getKarachiTodayIso(), []);
  const showProfit = canSeeProfit(operatorRole, profileVisibility);
  const [subTab, setSubTab] = useState<'profit' | 'pl' | 'forecast' | 'customers'>('profit');
  const [granularity, setGranularity] = useState<PeriodGranularity>('daily');
  const [plMode, setPlMode] = useState<ProfitPeriodMode>('month');
  const [plDate, setPlDate] = useState(() => todayIso);
  const [plMonth, setPlMonth] = useState(() => {
    const curMonth = todayIso.slice(0, 7);
    const hasCurrent =
      invoices.some((inv) => (inv.status ?? 'posted') === 'posted' && inv.date.startsWith(curMonth)) ||
      expenses.some((ex) => (ex.status ?? 'posted') === 'posted' && ex.date.startsWith(curMonth));
    if (hasCurrent) return curMonth;
    const activeMonths = [
      ...new Set(
        invoices
          .filter((inv) => (inv.status ?? 'posted') === 'posted' && inv.date.length >= 7)
          .map((inv) => inv.date.slice(0, 7))
      ),
    ].sort();
    return activeMonths[activeMonths.length - 1] ?? curMonth;
  });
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
        periodValue:
          plMode === 'day' || plMode === 'week'
            ? plDate
            : plMode === 'month'
              ? plMonth
              : plYear,
        startDate,
        endDate,
      }),
    [invoices, expenses, ledgerEntries, plMode, plDate, plMonth, plYear, startDate, endDate]
  );

  const periodSeries = useMemo(
    () =>
      computePeriodProfitSeries({
        invoices,
        expenses,
        ledgerEntries,
        granularity,
      }),
    [invoices, expenses, ledgerEntries, granularity]
  );

  const summary = useMemo(
    () =>
      computeMonthlySummary({
        invoices,
        products,
        customers,
        ledgerEntries,
        expenses,
        openingPayable,
      }),
    [invoices, products, customers, ledgerEntries, expenses, openingPayable]
  );

  const trialBalance = useMemo(
    () =>
      buildDoubleEntryTrialBalance({
        openingCash,
        openingBank,
        openingPayable,
        startDate: fiscalStartDate,
        products,
        invoices,
        ledgerEntries,
        expenses,
      }),
    [
      openingCash,
      openingBank,
      openingPayable,
      fiscalStartDate,
      products,
      invoices,
      ledgerEntries,
      expenses,
    ]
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
      onShowToast('Profit export is hidden for this profile by Owner');
      return;
    }
    const rows: [string, unknown][] = [
      ['Period', plReport.periodLabel],
      ['Sales Revenue', plReport.revenue],
      ['Returns Deducted', plReport.returnsAmount],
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

  const handleExportProfitPdf = async () => {
    if (!showProfit) {
      onShowToast('Profit PDF report is hidden for this profile by Owner');
      return;
    }
    try {
      await exportProfitReportPdf({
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
    } catch {
      onShowToast('Profit PDF export failed — please retry');
    }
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
      onShowToast('Exported formatted Excel workbook (.xlsx)');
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
            { id: 'profit', label: 'Profit Analysis' },
            { id: 'pl', label: 'P&L Statement' },
            { id: 'forecast', label: 'Product Forecasting' },
            { id: 'customers', label: 'Customer Profit' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            {ROLE_LABELS[operatorRole]}
          </span>
          <button
            type="button"
            onClick={() => void handleExportProfitPdf()}
            disabled={!showProfit}
            title={
              !showProfit
                ? 'Profit view disabled for this profile by Owner'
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
                ? 'Profit view disabled for this profile by Owner'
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
          <span>Cost &amp; Net Profit analytics are hidden for {ROLE_LABELS[operatorRole]} — ask Owner in Approvals → Profile Permissions to enable if needed.</span>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <article className="cadra-kpi-hero p-5 flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-kpi-hero-muted)]">
            <CurrencyDollar size={14} weight="bold" />
            <span>Net Profit · {plReport.periodLabel}</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums my-2">
            {!showProfit ? 'Hidden' : `Rs ${fmtNum(plReport.netProfit)}`}
          </div>
          <span className="inline-flex w-fit px-2.5 py-0.5 rounded-full bg-[var(--bg-kpi-hero-chip)] text-[10.5px] font-medium tabular-nums">
            {!showProfit ? 'Restricted' : `Gross Rs ${fmtNum(plReport.grossProfit)}`}
          </span>
        </article>

        <article className="cadra-kpi-accent p-5 flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-kpi-accent-muted)]">
            <Package size={14} weight="bold" />
            <span>Overall Stock Evaluation</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums my-2">
            {!showProfit ? 'Hidden' : `Rs ${fmtNum(summary.stockEvaluation)}`}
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
            Sales Rs {fmtNum(plReport.revenue)}
          </div>
        </article>

        <article className="cadra-card p-5 flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            <Users size={14} weight="bold" />
            <span>Receivable vs Payable</span>
          </div>
          <div className="text-[22px] font-semibold tracking-[-0.03em] text-[var(--accent-emerald)] tabular-nums my-2">
            Rs {fmtNum(summary.totalReceivables)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] font-medium tabular-nums">
            Payable to Suppliers: Rs {fmtNum(summary.totalPayables)}
          </div>
        </article>
      </div>

      {subTab === 'profit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-12 cadra-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[14.5px] font-bold maxim-bar text-[var(--text-primary)] m-0">
                  Profit Analysis — Daily, Weekly, Monthly &amp; Yearly
                </h3>
                <p className="text-[11.5px] text-[var(--text-muted)] m-0 mt-0.5">
                  Cost, Sales, Gross Profit, Expenses, Net Profit &amp; Period Averages calculated live from shop records
                </p>
              </div>
              <SlidingTabs
                variant="segment"
                activeId={granularity}
                onChange={setGranularity}
                items={[
                  { id: 'daily', label: 'Daily' },
                  { id: 'weekly', label: 'Weekly' },
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'yearly', label: 'Yearly' },
                ]}
              />
            </div>

            {!showProfit ? (
              <div className="py-10 text-center text-[12px] text-[var(--text-muted)]">
                Period Profit Analysis is hidden for {ROLE_LABELS[operatorRole]}.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {[
                    {
                      label: `Avg Sales / ${{ daily: 'Day', weekly: 'Week', monthly: 'Month', yearly: 'Year' }[granularity]}`,
                      val: periodSeries.averages.avgSales,
                      cls: 'text-[var(--text-primary)]',
                    },
                    { label: 'Avg Cost (COGS)', val: periodSeries.averages.avgCost, cls: 'text-[var(--text-secondary)]' },
                    { label: 'Avg Gross Profit', val: periodSeries.averages.avgGrossProfit, cls: 'text-[var(--accent-emerald)]' },
                    { label: 'Avg Expenses', val: periodSeries.averages.avgExpenses, cls: 'text-[var(--brand-crimson)]' },
                    { label: 'Avg Net Profit', val: periodSeries.averages.avgNetProfit, cls: 'text-[var(--brand-navy)]' },
                  ].map((avg) => (
                    <div
                      key={avg.label}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 py-2.5"
                    >
                      <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                        {avg.label}
                      </div>
                      <div className={`text-[14px] font-bold tabular-nums mt-0.5 ${avg.cls}`}>
                        Rs {fmtNum(avg.val)}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                        <th className="py-2 pr-3">Period</th>
                        <th className="py-2 pr-3 text-right">Bills</th>
                        <th className="py-2 pr-3 text-right">Total Cost</th>
                        <th className="py-2 pr-3 text-right">Total Sales</th>
                        <th className="py-2 pr-3 text-right">Gross Profit</th>
                        <th className="py-2 pr-3 text-right">Expenses</th>
                        <th className="py-2 pr-3 text-right">Net Profit</th>
                        <th className="py-2 text-right">Margin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                      {periodSeries.rows.map((row) => (
                        <tr key={row.periodKey} className="hover:bg-[var(--bg-surface-subtle)]/70">
                          <td className="py-2.5 pr-3 font-semibold text-[var(--text-primary)]">
                            {row.periodLabel}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-[var(--text-muted)]">
                            {row.invoiceCount} ({row.unitsSold} pcs)
                          </td>
                          <td className="py-2.5 pr-3 text-right text-[var(--text-secondary)]">
                            Rs {fmtNum(row.totalCost)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-medium text-[var(--text-primary)]">
                            Rs {fmtNum(row.totalSales)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-semibold text-[var(--accent-emerald)]">
                            Rs {fmtNum(row.grossProfit)}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-[var(--brand-crimson)]">
                            Rs {fmtNum(row.expenses)}
                          </td>
                          <td
                            className={`py-2.5 pr-3 text-right font-bold ${
                              row.netProfit >= 0
                                ? 'text-[var(--text-primary)]'
                                : 'text-[var(--brand-crimson)]'
                            }`}
                          >
                            Rs {fmtNum(row.netProfit)}
                          </td>
                          <td className="py-2.5 text-right font-semibold text-[var(--text-secondary)]">
                            {row.marginPct.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                      {periodSeries.rows.length === 0 && (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">
                            No sales or expense activity recorded yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    {periodSeries.rows.length > 0 && (
                      <tfoot>
                        <tr className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] font-bold tabular-nums">
                          <td className="py-2.5 pr-3 text-[var(--text-primary)]">
                            Total ({periodSeries.rows.length} periods)
                          </td>
                          <td className="py-2.5 pr-3 text-right text-[var(--text-muted)]">
                            {periodSeries.totals.invoiceCount} ({periodSeries.totals.unitsSold} pcs)
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            Rs {fmtNum(periodSeries.totals.totalCost)}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            Rs {fmtNum(periodSeries.totals.totalSales)}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-[var(--accent-emerald)]">
                            Rs {fmtNum(periodSeries.totals.grossProfit)}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-[var(--brand-crimson)]">
                            Rs {fmtNum(periodSeries.totals.expenses)}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-[var(--brand-navy)]">
                            Rs {fmtNum(periodSeries.totals.netProfit)}
                          </td>
                          <td className="py-2.5 text-right">
                            {periodSeries.totals.marginPct.toFixed(1)}%
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </>
            )}
          </section>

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
              sub={`Expenses Rs ${fmtNum(summary.expenses)} · ${summary.hotProducts.length} active SKUs`}
            />
          </section>
        </div>
      )}

      {subTab === 'pl' && (
        <section className="cadra-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[14.5px] font-bold maxim-bar text-[var(--text-primary)] m-0">
                Profit &amp; Loss Statement (P&amp;L) — {plReport.periodLabel}
              </h3>
              <p className="text-[11.5px] text-[var(--text-muted)] m-0 mt-0.5">
                Switch between Per Day, Per Week, Per Month, Per Year, Custom Date Range, or All Time
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
              {(
                [
                  { id: 'day', label: 'Per Day' },
                  { id: 'week', label: 'Per Week' },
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
              {(plMode === 'day' || plMode === 'week') && (
                <DatePickerInput
                  value={plDate}
                  onChange={setPlDate}
                  ariaLabel={plMode === 'week' ? 'P&L week date' : 'P&L day'}
                />
              )}
              {plMode === 'month' && (
                <input
                  type="month"
                  value={plMonth}
                  onChange={(e) => setPlMonth(e.target.value)}
                  aria-label="P&L month"
                  className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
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
                  className="w-24 px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
              )}
              {plMode === 'custom' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <DatePickerInput
                    value={startDate}
                    onChange={setStartDate}
                    ariaLabel="P&L start date"
                  />
                  <span>to</span>
                  <DatePickerInput
                    value={endDate}
                    onChange={setEndDate}
                    ariaLabel="P&L end date"
                  />
                </div>
              )}
            </div>
          </div>

          {showProfit ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-3">
                <div className="rounded-xl border border-[var(--border-subtle)] overflow-hidden text-[12px] tabular-nums">
                  <div className="divide-y divide-[var(--border-subtle)]">
                    <div className="px-4 py-2.5 flex justify-between">
                      <span className="text-[var(--text-secondary)]">
                        Gross Sales Revenue ({plReport.invoiceCount} bills · {plReport.unitsSold} pcs)
                      </span>
                      <strong className="text-[var(--text-primary)]">Rs {fmtNum(plReport.revenue)}</strong>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between">
                      <span className="text-[var(--text-secondary)]">Less: Customer Returns</span>
                      <span className="text-[var(--brand-crimson)] font-medium">
                        −Rs {fmtNum(plReport.returnsAmount)}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between bg-[var(--bg-surface-subtle)]/70 font-semibold">
                      <span>Net Sales Revenue</span>
                      <span>Rs {fmtNum(plReport.revenue - plReport.returnsAmount)}</span>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between">
                      <span className="text-[var(--text-secondary)]">Less: Cost of Goods Sold (COGS)</span>
                      <span className="text-[var(--brand-crimson)] font-medium">−Rs {fmtNum(plReport.cogs)}</span>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between bg-[var(--bg-surface-subtle)] font-semibold">
                      <span>Gross Profit ({plReport.grossMarginPct.toFixed(1)}% margin)</span>
                      <span className="text-[var(--accent-emerald)]">Rs {fmtNum(plReport.grossProfit)}</span>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between">
                      <span className="text-[var(--text-secondary)]">Less: Operating Expenses (Cash &amp; Bank)</span>
                      <span className="text-[var(--brand-crimson)] font-medium">−Rs {fmtNum(plReport.totalExpenses)}</span>
                    </div>
                    <div className="px-4 py-3 flex justify-between bg-[var(--brand-navy)] text-white font-bold text-[13px]">
                      <span>Net Profit ({plReport.netMarginPct.toFixed(1)}% net margin)</span>
                      <span>Rs {fmtNum(plReport.netProfit)}</span>
                    </div>
                  </div>
                </div>

                {plReport.expensesByCategory.length > 0 && (
                  <div className="rounded-xl border border-[var(--border-subtle)] p-3 text-[11.5px] space-y-1.5">
                    <div className="text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                      Operating Expenses Breakdown
                    </div>
                    {plReport.expensesByCategory.map((ex) => (
                      <div key={ex.category} className="flex justify-between tabular-nums">
                        <span className="text-[var(--text-secondary)]">{ex.category}</span>
                        <span className="font-semibold text-[var(--brand-crimson)]">
                          Rs {fmtNum(ex.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11.5px]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                      <th className="py-2 pr-3">Period / Date</th>
                      <th className="py-2 pr-3 text-right">Bills</th>
                      <th className="py-2 pr-3 text-right">Revenue</th>
                      <th className="py-2 pr-3 text-right">COGS</th>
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
                        <td className="py-2 pr-3 text-right">Rs {fmtNum(b.revenue)}</td>
                        <td className="py-2 pr-3 text-right text-[var(--text-secondary)]">Rs {fmtNum(b.cogs)}</td>
                        <td className="py-2 pr-3 text-right text-[var(--accent-emerald)]">
                          Rs {fmtNum(b.grossProfit)}
                        </td>
                        <td className="py-2 pr-3 text-right text-[var(--brand-crimson)]">
                          Rs {fmtNum(b.expenses)}
                        </td>
                        <td className="py-2 text-right font-bold text-[var(--text-primary)]">
                          Rs {fmtNum(b.netProfit)}
                        </td>
                      </tr>
                    ))}
                    {plReport.breakdown.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[var(--text-muted)]">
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

          {showProfit && (
            <div className="mt-5 pt-5 border-t border-[var(--border-subtle)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scales size={17} className="text-[var(--brand-gold)]" />
                  <div>
                    <h4 className="text-[13.5px] font-bold text-[var(--text-primary)] m-0">
                      Double-Entry Trial Balance
                    </h4>
                    <p className="text-[11px] text-[var(--text-muted)] m-0">
                      {trialBalance.journalCount} balanced journals verified across Chart of Accounts
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tabular-nums ${
                    trialBalance.isBalanced
                      ? 'bg-[var(--accent-emerald)]/15 text-[var(--accent-emerald)] border border-[var(--accent-emerald)]/30'
                      : 'bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] border border-[var(--accent-coral)]/40'
                  }`}
                >
                  <CheckCircle size={13} weight="fill" />
                  {trialBalance.isBalanced
                    ? `BALANCED · Dr = Cr (Rs ${fmtNum(trialBalance.totalDebits)})`
                    : `IMBALANCE: Rs ${fmtNum(Math.abs(trialBalance.imbalance))}`}
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                <table className="w-full text-left border-collapse text-[11.5px] tabular-nums">
                  <thead>
                    <tr className="bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                      <th className="py-2 px-3">Code</th>
                      <th className="py-2 px-3">Account</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3 text-right">Total Debit</th>
                      <th className="py-2 px-3 text-right">Total Credit</th>
                      <th className="py-2 px-3 text-right">Net Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {trialBalance.rows.map((row) => (
                      <tr key={row.accountCode}>
                        <td className="py-2 px-3 font-mono text-[var(--text-muted)]">
                          {row.accountCode}
                        </td>
                        <td className="py-2 px-3 font-medium text-[var(--text-primary)]">
                          {row.accountName}
                        </td>
                        <td className="py-2 px-3 text-[var(--text-secondary)]">{row.type}</td>
                        <td className="py-2 px-3 text-right">
                          Rs {fmtNum(row.debit)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          Rs {fmtNum(row.credit)}
                        </td>
                        <td className="py-2 px-3 text-right font-semibold text-[var(--text-primary)]">
                          Rs {fmtNum(row.netBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[var(--brand-navy)] text-white font-bold">
                      <td colSpan={3} className="py-2.5 px-3">
                        Trial Balance Totals
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        Rs {fmtNum(trialBalance.totalDebits)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        Rs {fmtNum(trialBalance.totalCredits)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {trialBalance.isBalanced ? 'Dr = Cr ✓' : `Δ Rs ${trialBalance.imbalance}`}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </section>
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
                <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                  <DatePickerInput
                    value={startDate}
                    onChange={setStartDate}
                    ariaLabel="Forecast start date"
                  />
                  <span>to</span>
                  <DatePickerInput
                    value={endDate}
                    onChange={setEndDate}
                    ariaLabel="Forecast end date"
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
                      {fmtNum(row.revenue)}
                      {showProfit && (
                        <>
                          {' '}
                          · Profit{' '}
                          <strong className="text-[var(--accent-emerald)]">Rs {fmtNum(row.profit)}</strong>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                    <div
                      className="h-full w-full rounded-full bg-[var(--accent-blue)] origin-left transition-transform duration-300"
                      style={{ transform: `scaleX(${pct / 100})` }}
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
                      Rs {fmtNum(row.revenue)}
                    </td>
                    <td className="py-3 pr-3 text-right font-semibold text-[var(--accent-emerald)]">
                      {!showProfit ? 'Hidden' : `Rs ${fmtNum(row.profit)}`}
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
