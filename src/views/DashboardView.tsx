import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bank,
  Check,
  CheckSquare,
  Coins,
  FileXls,
  Package,
  Plus,
  Receipt,
  UserPlus,
  Users,
  Warehouse as WarehouseIcon,
  WhatsappLogo,
} from '@phosphor-icons/react';
import { useErpStore } from '../store/useErpStore';
import { getStockValuation, getTotalStock } from '../engine/inventory';
import {
  computeCashDrawerSummary,
  computeCashFlowTimeline,
  computeCustomerBalance,
} from '../engine/ledger';
import { canSeeProfit, ROLE_LABELS } from '../schemas/erpSchemas';
import {
  computeCustomerProfitAnalysis,
  computeMonthlySummary,
  computeReceivablesHealth,
} from '../engine/analytics';
import { CashFlowBars, RevenueCostSpline, type SplinePoint } from '../components/Charts';
import { DispatchActivityHeatmap } from '../components/ActivityDotMatrix';
import { SearchableSelect } from '../components/ProductSearchCombobox';
import { MainNavId } from '../components/TopNav';
import type { QuickCreateType } from '../components/QuickCreateModals';
import { getKarachiTodayIso } from '../utils/date';
import { exportBrandPriceListExcel } from '../utils/exportExcel';
import { buildWhatsAppUrl, generateDailyOwnerDigestText } from '../utils/whatsapp';

interface DashboardViewProps {
  onNavigate: (nav: MainNavId) => void;
  onOpenAging?: () => void;
  onOpenInvoice?: (invoiceId: string) => void;
  onOpenPartyLedger?: (partyId: string) => void;
  onQuickInvoice?: () => void;
  onOpenReceiveBatch?: () => void;
  onOpenQuickModal?: (type: QuickCreateType) => void;
  onOpenTransfer: () => void;
}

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
  onOpenReceiveBatch,
  onOpenQuickModal,
  onOpenTransfer,
}) => {
  const {
    warehouses,
    brandConfigs,
    products,
    customers,
    invoices,
    ledgerEntries,
    expenses,
    registeredDevices,
    openingCash,
    openingBank,
    openingPayable,
    operatorRole,
    profileVisibility,
  } = useErpStore();

  const showProfit = canSeeProfit(operatorRole, profileVisibility);
  const [checkedTasks, setCheckedTasks] = useState<Record<string, boolean>>({});
  const [rateListBrand, setRateListBrand] = useState<string>('');
  const todayIso = useMemo(() => getKarachiTodayIso(), []);

  const warehouseIds = useMemo(() => warehouses.map((w) => w.id), [warehouses]);
  const valuation = useMemo(
    () => getStockValuation(products, warehouseIds),
    [products, warehouseIds]
  );
  const drawer = useMemo(
    () => computeCashDrawerSummary(openingCash, openingBank, ledgerEntries, expenses),
    [openingCash, openingBank, ledgerEntries, expenses]
  );
  const cashTimeline = useMemo(
    () => computeCashFlowTimeline(openingCash, openingBank, ledgerEntries, expenses),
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

  const rateBrandOptions = useMemo(() => {
    const names = Array.from(
      new Set([...Object.values(brandConfigs).map((b) => b.name), ...products.map((p) => p.brand)])
    ).sort();
    return names.map((name) => ({ value: name, label: name }));
  }, [brandConfigs, products]);

  const brandRateItems = useMemo(() => {
    const list = rateListBrand
      ? products.filter((p) => p.brand.toLowerCase() === rateListBrand.toLowerCase())
      : products;
    return [...list].sort((a, b) => a.brand.localeCompare(b.brand) || a.sku.localeCompare(b.sku));
  }, [products, rateListBrand]);

  const health = useMemo(
    () => computeReceivablesHealth({ invoices, customers, ledgerEntries }),
    [invoices, customers, ledgerEntries]
  );

  const pendingDevices = useMemo(
    () => registeredDevices.filter((d) => d.status === 'pending'),
    [registeredDevices]
  );

  const lowStockSkus = useMemo(
    () => products.filter((p) => getTotalStock(p) <= p.reorderPoint),
    [products]
  );

  // Real date-grouped sales vs cost chart directly from live invoices (zero fake chart data)
  const liveSalesSeries = useMemo<SplinePoint[]>(() => {
    const byDate = new Map<string, { rev: number; cost: number }>();
    for (const inv of invoices) {
      const prev = byDate.get(inv.date) ?? { rev: 0, cost: 0 };
      prev.rev += inv.subtotal;
      prev.cost += Math.max(0, inv.subtotal - inv.totalProfit);
      byDate.set(inv.date, prev);
    }
    const sorted = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b));
    if (sorted.length === 0) return [{ month: todayIso.slice(5), rev: 0, cost: 0 }];
    return sorted.map(([dt, vals]) => ({
      month: dt.slice(5),
      rev: Math.round(vals.rev / 1000),
      cost: Math.round(vals.cost / 1000),
    }));
  }, [invoices, todayIso]);

  const maxSplineY = useMemo(
    () => Math.max(100, ...liveSalesSeries.map((d) => Math.ceil((d.rev + 50) / 100) * 100)),
    [liveSalesSeries]
  );

  const topParties = useMemo(() => {
    const buyerRows = computeCustomerProfitAnalysis(invoices);
    const byId = new Map<
      string,
      { id: string; name: string; city: string; billed: number; netReceivable: number }
    >();

    for (const r of buyerRows) {
      const cust = customers.find((c) => c.id === r.customerId);
      const bal = cust ? computeCustomerBalance(cust, ledgerEntries).netReceivable : 0;
      const key = r.customerName.toLowerCase();
      byId.set(key, {
        id: r.customerId,
        name: r.customerName,
        city: cust?.isWalking ? 'Retail / Walk-In' : (cust?.city ?? 'Karachi'),
        billed: r.revenue,
        netReceivable: cust?.isWalking ? 0 : bal,
      });
    }

    for (const c of customers) {
      if (c.isWalking || c.openingReceivable <= 0) continue;
      const key = c.name.toLowerCase();
      if (!byId.has(key)) {
        const bal = computeCustomerBalance(c, ledgerEntries).netReceivable;
        byId.set(key, {
          id: c.id,
          name: c.name,
          city: c.city,
          billed: c.openingReceivable,
          netReceivable: bal,
        });
      }
    }

    return [...byId.values()].sort((a, b) => b.billed - a.billed).slice(0, 6);
  }, [customers, invoices, ledgerEntries]);

  const maxPartyBilled = topParties[0]?.billed || 1;

  const ownerDigestUrl = useMemo(() => {
    const todayInvoices = invoices.filter((i) => i.date === todayIso);
    const salesToday = todayInvoices.reduce((s, i) => s + i.subtotal, 0);
    const newUdhaarToday = todayInvoices
      .filter((i) => i.paymentMethod === 'Credit')
      .reduce((s, i) => s + Math.max(0, i.subtotal - i.paidAmount), 0);
    const cashExpensesToday = expenses
      .filter((e) => e.date === todayIso && e.method === 'Cash')
      .reduce((s, e) => s + e.amount, 0);
    const cashCollectedToday = ledgerEntries
      .filter((l) => l.date === todayIso && l.partyType !== 'Supplier' && l.method === 'Cash' && l.credit > 0)
      .reduce((s, l) => s + l.credit, 0);
    const bankCollectedToday = ledgerEntries
      .filter((l) => l.date === todayIso && l.partyType !== 'Supplier' && l.method === 'Bank' && l.credit > 0)
      .reduce((s, l) => s + l.credit, 0);
    return buildWhatsAppUrl(
      generateDailyOwnerDigestText({
        date: todayIso,
        salesToday,
        cashCollectedToday,
        bankCollectedToday,
        newUdhaarToday,
        cashExpensesToday,
        cashInDrawer: drawer.cashInDrawer,
        pendingApprovalsCount: pendingDevices.length,
      })
    );
  }, [invoices, expenses, ledgerEntries, todayIso, drawer.cashInDrawer, pendingDevices.length]);

  const nextUpItems = useMemo(
    () => [
      {
        id: 'task-chase',
        title: openPartyBalances[0]
          ? `Collect Khata from ${openPartyBalances[0].customer.name}`
          : 'All customer khata settled',
        sub: openPartyBalances[0]
          ? `Rs ${openPartyBalances[0].bal.netReceivable.toLocaleString()} due · ${openPartyBalances[0].customer.city}`
          : 'Zero overdue balances',
        nav: 'ledgers' as MainNavId,
      },
      ...(pendingDevices.length > 0
        ? [
            {
              id: 'task-approvals',
              title: `Review ${pendingDevices.length} pending device request${pendingDevices.length === 1 ? '' : 's'}`,
              sub: 'New terminal access awaiting Owner password',
              nav: 'approvals' as MainNavId,
            },
          ]
        : []),
      {
        id: 'task-stock',
        title: `Restock ${lowStockSkus.length} low-reorder SKU(s)`,
        sub: `${valuation.totalUnits.toLocaleString()} pcs total across ${warehouses.length} godowns`,
        nav: 'stock' as MainNavId,
      },
    ],
    [openPartyBalances, pendingDevices.length, lowStockSkus.length, valuation.totalUnits, warehouses.length]
  );

  const score = health.score;
  const arcRadius = 46;
  const semiCircumference = Math.PI * arcRadius;
  const scoreOffset = semiCircumference * (1 - score / 100);

  return (
    <div className="space-y-4">
      {/* Shop Greeting Header + 1-Click Action Strip */}
      <div className="flex flex-col gap-3 pt-1">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-[26px] sm:text-[31px] font-bold tracking-[-0.03em] text-[var(--text-primary)] leading-tight">
              {getGreetingPrefix()}, Umair Autos
            </h1>
            <p className="text-[13px] text-[var(--text-muted)] mt-1">
              Madina Plaza, M.A. Jinnah Rd, Karachi · {ROLE_LABELS[operatorRole]} ·{' '}
              {`${openPartyBalances.length} open party khata · ${pendingDevices.length} device requests · ${lowStockSkus.length} low stock`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={ownerDigestUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--brand-whatsapp)]/15 border border-[var(--brand-whatsapp)]/40 text-[12px] font-semibold text-[var(--accent-emerald)] hover:bg-[var(--brand-whatsapp)]/25 cursor-pointer btn-press"
            >
              <WhatsappLogo size={14} weight="fill" />
              <span>Daily Closing Summary</span>
            </a>
            <button
              type="button"
              onClick={() => (onQuickInvoice ? onQuickInvoice() : onNavigate('invoices'))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-[var(--shadow-pill)]"
            >
              <Receipt size={14} weight="bold" />
              <span>New Bill</span>
            </button>
          </div>
        </div>

        {/* 1-Click Quick Redirect Action Bar (reduces deep clicking) */}
        <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-pill)]">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] px-2">
            Quick Access:
          </span>
          <button
            type="button"
            onClick={() => (onOpenReceiveBatch ? onOpenReceiveBatch() : onNavigate('stock'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
          >
            <Package size={13} weight="bold" />
            <span>Add Batch / Receive Stock</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenQuickModal?.('customer')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[11.5px] font-semibold text-[var(--text-primary)] cursor-pointer btn-press"
          >
            <UserPlus size={13} weight="bold" />
            <span>Add Customer</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenQuickModal?.('supplier')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[11.5px] font-semibold text-[var(--text-primary)] cursor-pointer btn-press"
          >
            <Plus size={13} weight="bold" />
            <span>Add Supplier</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenQuickModal?.('warehouse')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[11.5px] font-semibold text-[var(--text-primary)] cursor-pointer btn-press"
          >
            <WarehouseIcon size={13} weight="bold" />
            <span>Add Godown</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenQuickModal?.('brand')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[11.5px] font-semibold text-[var(--text-primary)] cursor-pointer btn-press"
          >
            <Plus size={13} weight="bold" />
            <span>Add Brand</span>
          </button>
          <button
            type="button"
            onClick={onOpenTransfer}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[11.5px] font-semibold text-[var(--accent-blue)] cursor-pointer btn-press"
          >
            <span>Transfer Stock</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('cash')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[11.5px] font-semibold text-[var(--accent-coral)] cursor-pointer btn-press"
          >
            <span>Cash Expense</span>
          </button>
        </div>
      </div>

      {/* Single Source of Truth 4 Financial Snapshot Cards (Interactive) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('cash')}
          className="cadra-kpi-hero p-5 flex flex-col justify-between gap-2 text-left cursor-pointer hover:ring-2 hover:ring-[var(--brand-gold)]/50 transition-[box-shadow,transform] active:scale-[0.99]"
        >
          <div className="flex items-center justify-between w-full text-[12px] text-[var(--text-kpi-hero-muted)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Coins size={14} weight="bold" /> Cash in Drawer
            </span>
            <span className="text-[11px] font-semibold underline">Cash Tab &gt;</span>
          </div>
          <div className="text-[24px] font-bold tabular-nums">
            Rs {drawer.cashInDrawer.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-kpi-hero-muted)] tabular-nums">
            Cash Expenses: Rs {drawer.cashExpenses.toLocaleString()}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ledgers')}
          className="cadra-kpi-accent p-5 flex flex-col justify-between gap-2 text-left cursor-pointer hover:ring-2 hover:ring-[var(--brand-gold)]/50 transition-[box-shadow,transform] active:scale-[0.99]"
        >
          <div className="flex items-center justify-between w-full text-[12px] text-[var(--text-kpi-accent-muted)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Bank size={14} weight="bold" /> Bank Balance
            </span>
            <span className="text-[11px] font-semibold underline">Ledger &gt;</span>
          </div>
          <div className="text-[24px] font-bold tabular-nums">
            Rs {drawer.bankBalance.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-kpi-accent-muted)] tabular-nums">
            Tracked in Ledger Cash Flow
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ledgers')}
          className="cadra-card p-5 flex flex-col justify-between gap-2 text-left cursor-pointer hover:border-[var(--brand-crimson)] transition-[border-color,transform] active:scale-[0.99]"
        >
          <div className="flex items-center justify-between w-full text-[12px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Users size={14} weight="bold" className="text-[var(--brand-crimson)]" /> Customers Owe You
            </span>
            <span className="text-[11px] font-semibold text-[var(--brand-crimson)]">Khata &gt;</span>
          </div>
          <div className="text-[24px] font-bold text-[var(--text-primary)] tabular-nums">
            Rs {totalReceivable.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {openPartyBalances.length} open party · Payables Rs {summary.totalPayables.toLocaleString()}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('stock')}
          className="cadra-card p-5 flex flex-col justify-between gap-2 text-left cursor-pointer hover:border-[var(--accent-blue)] transition-[border-color,transform] active:scale-[0.99]"
        >
          <div className="flex items-center justify-between w-full text-[12px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Package size={14} weight="bold" className="text-[var(--accent-blue)]" /> Physical Inventory
            </span>
            <span className="text-[11px] font-semibold text-[var(--accent-blue)]">Stock &gt;</span>
          </div>
          <div className="text-[24px] font-bold text-[var(--text-primary)] tabular-nums">
            {valuation.totalUnits.toLocaleString()} pcs
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {!showProfit
              ? `${valuation.totalSkus} SKUs · ${warehouses.length} Godowns`
              : `Cost Val: Rs ${valuation.totalAmount.toLocaleString()}`}
          </div>
        </button>
      </div>

      {/* Live Revenue & Warehouse Strip */}
      <section className="cadra-card relative overflow-hidden p-5 sm:p-6">
        <img
          src="/brand/umair-autos-mark-192.png"
          alt=""
          aria-hidden="true"
          width={192}
          height={192}
          className="pointer-events-none select-none absolute -right-4 -bottom-6 w-48 opacity-[0.04] object-contain"
        />

        <div className="relative z-10 flex flex-wrap items-start justify-between gap-4 mb-3">
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              LIVE BILLED SALES · ALL {warehouses.length} KARACHI WAREHOUSES
            </div>
            <div className="flex flex-wrap items-baseline gap-3 mt-1">
              <div className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[var(--text-primary)] tabular-nums leading-none">
                Rs {summary.revenue.toLocaleString()}
              </div>
              {showProfit && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] text-[11px] font-semibold tabular-nums">
                  +Rs {summary.grossProfit.toLocaleString()} gross margin
                </span>
              )}
            </div>
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">
            Computed 100% from live invoices ({invoices.length} bills)
          </span>
        </div>

        <div className="relative z-10">
          <RevenueCostSpline data={liveSalesSeries} height={185} maxY={maxSplineY} />
        </div>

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
                {showProfit && (
                  <div className="text-[10px] text-[var(--text-muted)] tabular-nums truncate">
                    Rs {g.amount.toLocaleString()}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Receivables Health + Next Up */}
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
        </section>

        <section className="lg:col-span-7 cadra-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">Next up</h2>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Daily shop priorities synced across all tabs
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

      {/* Top Parties + Real Cash Flow + Recent Bills */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-6 cadra-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">
                Top wholesale parties
              </h2>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Click any party to open full Khata ledger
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
                  key={`${party.id}-${party.name}`}
                  type="button"
                  onClick={() =>
                    onOpenPartyLedger ? onOpenPartyLedger(party.id) : onNavigate('ledgers')
                  }
                  className="w-full text-left grid grid-cols-12 items-center gap-3 text-[12px] p-1.5 -mx-1.5 rounded-xl hover:bg-[var(--bg-surface-subtle)] cursor-pointer transition-colors"
                >
                  <div className="col-span-5 sm:col-span-4 flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[10px] font-bold text-[var(--brand-navy)] shrink-0">
                      {party.name.slice(0, 2).toUpperCase()}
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

        <section className="lg:col-span-6 cadra-card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">
                Live Cash Flow &amp; Activity
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('ledgers')}
                className="text-[11.5px] font-semibold text-[var(--accent-blue)] hover:underline cursor-pointer"
              >
                Full Graph &gt;
              </button>
            </div>
            <CashFlowBars timeline={cashTimeline} />
          </div>

          <div className="pt-4 mt-4 border-t border-[var(--border-subtle)]">
            <DispatchActivityHeatmap invoices={invoices} />
          </div>
        </section>
      </div>

      {/* Recent Bills + Pending Approvals Quick List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 cadra-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">Recent bills</h2>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Latest counter &amp; party dispatches
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="text-[11.5px] font-semibold text-[var(--brand-crimson)] hover:underline cursor-pointer"
            >
              All bills &gt;
            </button>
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
                    {inv.id} · {inv.customerName}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)] tabular-nums truncate">
                    {inv.date} · {inv.paymentMethod} ·{' '}
                    {inv.lines.reduce((s, l) => s + l.qty, 0)} pcs
                  </div>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="font-bold text-[var(--text-primary)]">
                    Rs {(inv.subtotal ?? 0).toLocaleString()}
                  </div>
                  {showProfit && (
                    <span className="text-[10px] font-semibold text-[var(--accent-emerald)]">
                      +Rs {(inv.totalProfit ?? 0).toLocaleString()}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 cadra-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">
                Device Security &amp; Access
              </h2>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Active terminals &amp; new device approval requests
              </div>
            </div>
            <CheckSquare size={16} className="text-[var(--accent-amber)]" />
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            {registeredDevices.slice(0, 4).map((dev) => (
              <button
                key={dev.id}
                type="button"
                onClick={() => onNavigate('approvals')}
                className="w-full text-left py-2.5 flex items-center justify-between gap-2 text-[12px] cursor-pointer hover:bg-[var(--bg-surface-subtle)] px-2 -mx-2 rounded-xl"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--text-primary)] truncate">
                    {dev.deviceName}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                    {ROLE_LABELS[dev.requestedRole]} · {dev.requestedBy}
                  </div>
                </div>
                <span
                  className={`text-[10.5px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                    dev.status === 'active'
                      ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                      : 'bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)]'
                  }`}
                >
                  {dev.status}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Customizable Brand Item & Rate List */}
      <section className="cadra-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold maxim-bar text-[var(--text-primary)] m-0">
              Brand Item &amp; Rate List ({brandRateItems.length} SKUs)
            </h2>
            <p className="text-[11.5px] text-[var(--text-muted)] m-0 mt-0.5">
              Type or pick any brand to inspect live rates and export a clean Excel sheet
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-[220px] sm:min-w-[280px]">
            <div className="flex-1 min-w-[180px]">
              <SearchableSelect
                options={rateBrandOptions}
                value={rateListBrand}
                onChange={setRateListBrand}
                placeholder="All Brands (type to filter)..."
                ariaLabel="Filter brand rate list"
              />
            </div>
            {rateListBrand && (
              <button
                type="button"
                onClick={() => setRateListBrand('')}
                className="px-2.5 py-1.5 rounded-full border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                All
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto max-h-[340px] overflow-y-auto border border-[var(--border-subtle)] rounded-xl">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead className="sticky top-0 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 px-3">Brand</th>
                <th className="py-2.5 px-3">SKU</th>
                <th className="py-2.5 px-3">Size</th>
                <th className="py-2.5 px-3">Rows / Fin</th>
                <th className="py-2.5 px-3 text-right">Avg Rate (Rs)</th>
                <th className="py-2.5 px-3 text-right">Stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
              {brandRateItems.slice(0, 120).map((p) => {
                const rowsFin = [p.rows ? `${p.rows}R` : '', p.finType || ''].filter(Boolean).join(' · ') || 'Standard';
                return (
                  <tr key={p.id} className="hover:bg-[var(--bg-surface-subtle)]/60">
                    <td className="py-2 px-3 font-semibold text-[var(--text-primary)]">{p.brand}</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-[var(--text-secondary)]">{p.sku}</td>
                    <td className="py-2 px-3 text-[var(--text-primary)]">{p.size}</td>
                    <td className="py-2 px-3 text-[var(--text-muted)]">{rowsFin}</td>
                    <td className="py-2 px-3 text-right font-semibold text-[var(--text-primary)]">
                      {showProfit ? `Rs ${(p.avgCost ?? 0).toLocaleString()}` : 'Hidden'}
                    </td>
                    <td className="py-2 px-3 text-right font-semibold text-[var(--accent-blue)]">
                      {getTotalStock(p)} pc
                    </td>
                  </tr>
                );
              })}
              {brandRateItems.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                    No SKUs match the selected brand.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-[var(--text-muted)]">
            {brandRateItems.length > 120
              ? `Showing first 120 of ${brandRateItems.length} SKUs in preview · Export includes all ${brandRateItems.length} SKUs`
              : `${brandRateItems.length} SKUs ready for Excel export`}
          </span>
          <button
            type="button"
            onClick={() => void exportBrandPriceListExcel(rateListBrand || 'All-Brands', brandRateItems)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
          >
            <FileXls size={15} weight="bold" />
            <span>Export to Excel (.xlsx)</span>
          </button>
        </div>
      </section>
    </div>
  );
};
