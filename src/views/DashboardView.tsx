import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarBlank,
  Check,
  CheckSquare,
  Coins,
  Plus,
  Receipt,
  Users,
  Warehouse,
} from '@phosphor-icons/react';
import { useErpStore } from '../store/useErpStore';
import { getStockValuation, getTotalStock } from '../engine/inventory';
import { computeCashDrawerSummary, computeCustomerBalance } from '../engine/ledger';
import { computeMonthlySummary, computeReceivablesHealth } from '../engine/analytics';
import { YEARLY_REVENUE_SERIES } from '../data/seedData';
import { CashFlowBars, RevenueCostSpline } from '../components/Charts';
import { DispatchActivityHeatmap } from '../components/ActivityDotMatrix';
import { SlidingTabs } from '../components/SlidingTabs';
import { MainNavId } from '../components/TopNav';

interface DashboardViewProps {
  onNavigate: (nav: MainNavId) => void;
  onOpenAging?: () => void;
  onOpenInvoice?: (invoiceId: string) => void;
  onOpenPartyLedger?: (partyId: string) => void;
  onQuickInvoice?: () => void;
  onOpenTransfer: () => void;
}

type HorizonMode = '30d' | '6m' | '12m';

function getGreetingPrefix(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onNavigate,
  onOpenAging,
  onOpenInvoice,
  onOpenPartyLedger,
  onQuickInvoice,
  onOpenTransfer,
}) => {
  const {
    warehouses,
    products,
    customers,
    suppliers,
    invoices,
    ledgerEntries,
    expenses,
    approvals,
    inboundOrders,
    openingCash,
    openingBank,
    openingPayable,
  } = useErpStore();

  const [horizon, setHorizon] = useState<HorizonMode>('12m');
  const [checkedTasks, setCheckedTasks] = useState<Record<string, boolean>>({});

  const warehouseIds = useMemo(() => warehouses.map((w) => w.id), [warehouses]);
  const valuation = useMemo(
    () => getStockValuation(products, warehouseIds),
    [products, warehouseIds]
  );
  const drawer = useMemo(
    () => computeCashDrawerSummary(openingCash, openingBank, ledgerEntries, expenses),
    [openingCash, openingBank, ledgerEntries, expenses]
  );

  const openPartyBalances = useMemo(
    () =>
      customers
        .map((c) => ({ customer: c, bal: computeCustomerBalance(c, ledgerEntries) }))
        .filter((r) => r.bal.netReceivable > 0)
        .sort((a, b) => b.bal.netReceivable - a.bal.netReceivable),
    [customers, ledgerEntries]
  );

  const totalReceivable = useMemo(
    () => openPartyBalances.reduce((s, r) => s + r.bal.netReceivable, 0),
    [openPartyBalances]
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

  const health = useMemo(
    () => computeReceivablesHealth({ invoices, customers, ledgerEntries }),
    [invoices, customers, ledgerEntries]
  );

  const pendingApprovals = useMemo(
    () => approvals.filter((a) => a.status === 'pending'),
    [approvals]
  );
  const pendingApprovalSum = useMemo(
    () => pendingApprovals.reduce((s, a) => s + a.numericAmount, 0),
    [pendingApprovals]
  );

  const openInbounds = useMemo(
    () => inboundOrders.filter((o) => o.status === 'In Transit'),
    [inboundOrders]
  );
  const inboundValue = useMemo(
    () => openInbounds.reduce((s, o) => s + o.qty * o.unitCost, 0),
    [openInbounds]
  );

  const lowStockSkus = useMemo(
    () => products.filter((p) => getTotalStock(p) <= p.reorderPoint),
    [products]
  );

  const chartSeries = useMemo(() => {
    if (horizon === '6m') return YEARLY_REVENUE_SERIES.slice(6);
    if (horizon === '30d') {
      return [
        { month: 'Wk 1', rev: 280, cost: 215 },
        { month: 'Wk 2', rev: 345, cost: 260 },
        { month: 'Wk 3', rev: 410, cost: 310 },
        { month: 'Wk 4', rev: 503, cost: 380 },
      ];
    }
    return YEARLY_REVENUE_SERIES;
  }, [horizon]);

  // Top Customers leaderboard (Invelo "Top clients" style mapped to Maxim dealers)
  const topParties = useMemo(() => {
    return customers
      .filter((c) => !c.isWalking)
      .map((c) => {
        const billed = invoices
          .filter((i) => i.customerId === c.id)
          .reduce((s, i) => s + i.subtotal, 0);
        const bal = computeCustomerBalance(c, ledgerEntries);
        return {
          id: c.id,
          name: c.name,
          city: c.city,
          billed: Math.max(billed, c.openingReceivable),
          netReceivable: bal.netReceivable,
        };
      })
      .sort((a, b) => b.billed - a.billed)
      .slice(0, 5);
  }, [customers, invoices, ledgerEntries]);

  const maxPartyBilled = topParties[0]?.billed || 1;

  // Next Up interactive operational checklist
  const nextUpItems = useMemo(
    () => [
      {
        id: 'task-chase',
        title: openPartyBalances[0]
          ? `Follow up ${openPartyBalances[0].customer.name}`
          : 'All party khata settled',
        sub: openPartyBalances[0]
          ? `Rs ${openPartyBalances[0].bal.netReceivable.toLocaleString()} balance · ${openPartyBalances[0].customer.city}`
          : 'Zero overdue balances',
        nav: 'ledgers' as MainNavId,
      },
      {
        id: 'task-approvals',
        title: `Sign off ${pendingApprovals.length} plant approval${pendingApprovals.length === 1 ? '' : 's'}`,
        sub:
          pendingApprovals.length > 0
            ? `Rs ${pendingApprovalSum.toLocaleString()} waiting in owner queue`
            : 'Approvals queue cleared',
        nav: 'approvals' as MainNavId,
      },
      {
        id: 'task-inbound',
        title:
          openInbounds.length > 0
            ? `Receive ${openInbounds[0].id} into ${openInbounds[0].targetGodam}`
            : `Restock ${lowStockSkus.length} low-reorder SKU(s)`,
        sub:
          openInbounds.length > 0
            ? `${openInbounds[0].qty} units arriving ${openInbounds[0].etaDate}`
            : `${valuation.totalUnits} units total across ${warehouses.length} warehouses`,
        nav: (openInbounds.length > 0 ? 'calendar' : 'stock') as MainNavId,
      },
    ],
    [openPartyBalances, pendingApprovals.length, pendingApprovalSum, openInbounds, lowStockSkus.length, valuation.totalUnits, warehouses.length]
  );

  // Semicircular SVG geometry for Receivables Health
  const score = health.score;
  const arcRadius = 46;
  const semiCircumference = Math.PI * arcRadius;
  const scoreOffset = semiCircumference * (1 - score / 100);

  return (
    <div className="space-y-4">
      {/* Shop Greeting Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1">
        <div>
          <h1 className="text-[26px] sm:text-[31px] font-bold tracking-[-0.03em] text-[var(--text-primary)] leading-tight">
            {getGreetingPrefix()}, Umair Autos
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-1">
            Madina Plaza, M.A. Jinnah Road, Karachi · {openPartyBalances.length} open party accounts · {pendingApprovals.length} approvals waiting ·{' '}
            <span className="text-[var(--accent-coral)] font-semibold">
              {lowStockSkus.length} items low in stock
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenTransfer}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer btn-press shadow-xs"
          >
            <Plus size={13} weight="bold" />
            <span>Move Stock</span>
          </button>
          <button
            type="button"
            onClick={() => (onQuickInvoice ? onQuickInvoice() : onNavigate('invoices'))}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-[var(--shadow-pill)]"
          >
            <Receipt size={14} weight="bold" />
            <span>Create New Bill</span>
          </button>
        </div>
      </div>

      {/* Row 1: Hero Collected & Invoiced Spline Card */}
      <section className="cadra-card relative overflow-hidden p-5 sm:p-6">
        <img
          src="/brand/umair-autos-mark-192.png"
          alt=""
          aria-hidden="true"
          width={192}
          height={192}
          className="pointer-events-none select-none absolute -right-4 -bottom-6 w-48 opacity-[0.04] object-contain"
        />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-4">
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              TOTAL SALES &amp; COLLECTIONS · KARACHI {warehouses.length} WAREHOUSES
            </div>
            <div className="flex flex-wrap items-baseline gap-3 mt-1">
              <div className="text-[30px] sm:text-[34px] font-bold tracking-[-0.03em] text-[var(--text-primary)] tabular-nums leading-none">
                Rs {summary.revenue.toLocaleString()}
              </div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] text-[11px] font-semibold tabular-nums">
                +Rs {summary.grossProfit.toLocaleString()} gross margin
              </span>
            </div>
          </div>

          <SlidingTabs
            variant="segment"
            activeId={horizon}
            onChange={setHorizon}
            items={[
              { id: '30d', label: '30 days' },
              { id: '6m', label: '6 months' },
              { id: '12m', label: '12 months' },
            ]}
          />
        </div>

        <div className="relative z-10">
          <RevenueCostSpline data={chartSeries} height={200} maxY={1400} />
        </div>

        {/* Integrated Dynamic Warehouse Capacity & Units Strip */}
        <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-4 mt-3 border-t border-[var(--border-subtle)]">
          {valuation.byGodam.map((g) => {
            const meta = warehouses.find((m) => m.id === g.godam);
            const shortLoc = meta?.name ?? g.godam;
            return (
              <button
                key={g.godam}
                type="button"
                onClick={() => onNavigate('stock')}
                className="text-left p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between gap-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
                  <span>{g.godam}</span>
                  <span className="truncate font-normal text-[9.5px] opacity-80">{shortLoc}</span>
                </div>
                <div className="text-[14px] font-semibold text-[var(--text-primary)] tabular-nums mt-0.5">
                  {g.units} pcs
                </div>
                <div className="text-[10px] text-[var(--text-muted)] tabular-nums truncate">
                  Rs {(g.amount / 1000).toFixed(0)}k
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Row 2: Invelo Receivables Health Gauge + Next Up Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-5 cadra-card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">
                Receivables health
              </h2>
              <button
                type="button"
                onClick={() => (onOpenAging ? onOpenAging() : onNavigate('invoices'))}
                className="text-[11.5px] font-semibold text-[var(--brand-crimson)] hover:underline cursor-pointer"
              >
                Aging &gt;
              </button>
            </div>
            <div className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
              Live khata collection speed and open balance exposure
            </div>
          </div>

          <div className="flex items-center gap-5 my-4">
            <div className="relative w-[124px] h-[74px] flex items-end justify-center shrink-0">
              <svg viewBox="0 0 120 70" className="w-full h-full overflow-visible" aria-hidden="true">
                <path
                  d="M 14 60 A 46 46 0 0 1 106 60"
                  fill="none"
                  stroke="var(--bg-surface-muted)"
                  strokeWidth="10"
                  strokeLinecap="round"
                />
                <path
                  d="M 14 60 A 46 46 0 0 1 106 60"
                  fill="none"
                  stroke="var(--brand-crimson)"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={semiCircumference}
                  strokeDashoffset={scoreOffset}
                />
              </svg>
              <div className="absolute bottom-1 text-center">
                <div className="text-[24px] font-bold text-[var(--text-primary)] tabular-nums leading-none">
                  {score}
                </div>
                <div className="text-[10.5px] font-semibold text-[var(--accent-emerald)]">
                  {health.band}
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-2.5 text-[12px] tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">Days to clear</span>
                <strong className="text-[var(--text-primary)]">{health.avgDaysToPay} days</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">Collection rate</span>
                <strong className="text-[var(--text-primary)]">{health.collectionRatePct}%</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">Overdue &gt; 14d</span>
                <strong
                  className={
                    health.overdueOver14Count > 0
                      ? 'text-[var(--brand-crimson)]'
                      : 'text-[var(--accent-emerald)]'
                  }
                >
                  {health.overdueOver14Count} bills
                </strong>
              </div>
            </div>
          </div>

          <div className="text-[11px] text-[var(--text-muted)] border-t border-[var(--border-subtle)] pt-2.5">
            Total valuation on hand:{' '}
            <strong className="text-[var(--text-primary)] tabular-nums">
              Rs {valuation.totalAmount.toLocaleString()}
            </strong>
          </div>
        </section>

        <section className="lg:col-span-7 cadra-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">Next up</h2>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                High-priority plant, khata, and dispatch actions for today
              </div>
            </div>
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] tabular-nums">
              {nextUpItems.filter((t) => checkedTasks[t.id]).length}/{nextUpItems.length} done
            </span>
          </div>

          <div className="space-y-2.5">
            {nextUpItems.map((task) => {
              const isChecked = !!checkedTasks[task.id];
              return (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                >
                  <button
                    type="button"
                    onClick={() => setCheckedTasks((p) => ({ ...p, [task.id]: !p[task.id] }))}
                    className="flex items-center gap-3 text-left min-w-0 cursor-pointer"
                  >
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        isChecked
                          ? 'bg-[var(--accent-emerald)] text-white'
                          : 'border border-[var(--border-strong)] bg-[var(--bg-surface)]'
                      }`}
                    >
                      {isChecked && <Check size={11} weight="bold" />}
                    </span>
                    <div className="min-w-0">
                      <div
                        className={`text-[13px] font-semibold truncate ${
                          isChecked ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {task.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">{task.sub}</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate(task.nav)}
                    className="w-8 h-8 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--brand-crimson)] shrink-0 cursor-pointer"
                    aria-label={`Go to ${task.title}`}
                  >
                    <ArrowRight size={13} weight="bold" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Row 3: 4 Invelo Bento Quick-Action Micro-Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <article className="cadra-card p-4.5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="w-8 h-8 rounded-xl bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] flex items-center justify-center">
              <Coins size={16} weight="bold" />
            </span>
            <button
              type="button"
              onClick={() => onNavigate('cash')}
              className="px-2.5 py-1 rounded-full border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Drawer
            </button>
          </div>
          <div>
            <div className="text-[11.5px] text-[var(--text-muted)]">Cash in drawer</div>
            <div className="text-[22px] font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
              Rs {drawer.cashInDrawer.toLocaleString()}
            </div>
            <div className="text-[11px] text-[var(--accent-emerald)] tabular-nums mt-0.5">
              Bank Rs {drawer.bankBalance.toLocaleString()}
            </div>
          </div>
        </article>

        <article className="cadra-card p-4.5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="w-8 h-8 rounded-xl bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)] flex items-center justify-center">
              <Users size={16} weight="bold" />
            </span>
            <button
              type="button"
              onClick={() => onNavigate('ledgers')}
              className="px-2.5 py-1 rounded-full border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Open board
            </button>
          </div>
          <div>
            <div className="text-[11.5px] text-[var(--text-muted)]">Receivable across parties</div>
            <div className="text-[22px] font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
              Rs {totalReceivable.toLocaleString()}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
              {openPartyBalances.length} active debtor(s) · Payables Rs {summary.totalPayables.toLocaleString()}
            </div>
          </div>
        </article>

        <article className="cadra-card p-4.5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="w-8 h-8 rounded-xl bg-[var(--accent-blue-soft)] text-[var(--accent-blue)] flex items-center justify-center">
              <CalendarBlank size={16} weight="bold" />
            </span>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="px-2.5 py-1 rounded-full border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Schedule
            </button>
          </div>
          <div>
            <div className="text-[11.5px] text-[var(--text-muted)]">Inbound batches ETA</div>
            <div className="text-[22px] font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
              Rs {inboundValue.toLocaleString()}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
              {openInbounds.length} shipments en route to warehouses
            </div>
          </div>
        </article>

        <article className="cadra-card p-4.5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="w-8 h-8 rounded-xl bg-[var(--accent-amber)]/15 text-[var(--accent-amber)] flex items-center justify-center">
              <CheckSquare size={16} weight="bold" />
            </span>
            <button
              type="button"
              onClick={() => onNavigate('approvals')}
              className="px-2.5 py-1 rounded-full border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Review
            </button>
          </div>
          <div>
            <div className="text-[11.5px] text-[var(--text-muted)]">Waiting for your OK</div>
            <div className="text-[22px] font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
              {pendingApprovals.length}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
              Rs {pendingApprovalSum.toLocaleString()} in {pendingApprovals.length} requests
            </div>
          </div>
        </article>
      </div>

      {/* Row 4: Top Dealers Horizontal Progress Leaderboard + Cash Flow Bars */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 cadra-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">
                Top wholesale parties
              </h2>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Billed volume &amp; khata exposure across Pakistan dealers
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('ledgers')}
              className="text-[11.5px] font-semibold text-[var(--brand-crimson)] hover:underline cursor-pointer"
            >
              All parties &gt;
            </button>
          </div>

          <div className="space-y-3">
            {topParties.map((party, idx) => {
              const widthPct = Math.max(18, Math.round((party.billed / maxPartyBilled) * 100));
              return (
                <button
                  key={party.id}
                  type="button"
                  onClick={() =>
                    onOpenPartyLedger ? onOpenPartyLedger(party.id) : onNavigate('ledgers')
                  }
                  className="w-full text-left grid grid-cols-12 items-center gap-3 text-[12px] p-1.5 -mx-1.5 rounded-xl hover:bg-[var(--bg-surface-subtle)] cursor-pointer transition-colors"
                >
                  <div className="col-span-5 sm:col-span-4 flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[10px] font-bold text-[var(--brand-navy)] shrink-0">
                      {party.name
                        .split(' ')
                        .map((w) => w[0])
                        .join('')
                        .slice(0, 2)
                        .toUpperCase()}
                    </span>
                    <div className="truncate">
                      <div className="font-semibold text-[var(--text-primary)] truncate">
                        {party.name}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)]">{party.city}</div>
                    </div>
                  </div>
                  <div className="col-span-4 sm:col-span-6 h-2.5 rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: idx === 0 ? 'var(--brand-crimson)' : 'var(--brand-navy)',
                      }}
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-2 text-right font-bold text-[var(--text-primary)] tabular-nums">
                    Rs {Math.round(party.billed / 1000)}k
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 cadra-card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">
                Cash flow &amp; 9-week dispatch cadence
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('reporting')}
                className="text-[11.5px] font-semibold text-[var(--accent-blue)] hover:underline cursor-pointer"
              >
                Forecast &gt;
              </button>
            </div>
            <CashFlowBars />
          </div>

          <div className="pt-4 mt-4 border-t border-[var(--border-subtle)]">
            <DispatchActivityHeatmap invoices={invoices} />
          </div>
        </section>
      </div>

      {/* Row 5: Coming In & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-6 cadra-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">Coming in</h2>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Open khata settlements &amp; scheduled factory recoveries
              </div>
            </div>
            <div className="text-[15px] font-bold text-[var(--text-primary)] tabular-nums">
              Rs {totalReceivable.toLocaleString()}
            </div>
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            {openPartyBalances.length === 0 ? (
              <div className="py-6 text-[12px] text-[var(--text-muted)] text-center">
                No pending party receivables
              </div>
            ) : (
              openPartyBalances.slice(0, 4).map(({ customer, bal }) => (
                <div key={customer.id} className="py-2.5 flex items-center justify-between gap-2 text-[12px]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-full bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)] text-[10.5px] font-bold flex items-center justify-center shrink-0">
                      {customer.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="truncate">
                      <div className="font-semibold text-[var(--text-primary)] truncate">
                        {customer.name}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)]">
                        {customer.city} · {customer.phone ?? 'Wholesale Khata'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <div className="font-bold text-[var(--text-primary)]">
                      Rs {bal.netReceivable.toLocaleString()}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenPartyLedger ? onOpenPartyLedger(customer.id) : onNavigate('ledgers')
                      }
                      className="text-[10.5px] font-semibold text-[var(--brand-crimson)] hover:underline cursor-pointer"
                    >
                      Collect
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="lg:col-span-6 cadra-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">Plant activity</h2>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Recent invoices, godam movements &amp; approvals
              </div>
            </div>
            <Warehouse size={16} className="text-[var(--text-muted)]" />
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            {invoices.slice(0, 4).map((inv) => (
              <button
                key={inv.id}
                type="button"
                onClick={() => (onOpenInvoice ? onOpenInvoice(inv.id) : onNavigate('invoices'))}
                className="w-full text-left py-2.5 px-2 -mx-2 rounded-xl hover:bg-[var(--bg-surface-subtle)] flex items-center justify-between gap-2 text-[12px] cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--text-primary)] truncate">
                    {inv.id} dispatched to {inv.customerName}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)] tabular-nums truncate">
                    {inv.date} · {inv.paymentMethod} ·{' '}
                    {inv.lines.map((l) => `${l.brand} (${l.godam})`).join(', ')}
                  </div>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="font-bold text-[var(--text-primary)]">
                    Rs {inv.subtotal.toLocaleString()}
                  </div>
                  <span className="text-[10px] font-semibold text-[var(--accent-emerald)]">
                    +Rs {inv.totalProfit.toLocaleString()}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
