import {
  Customer,
  ExpenseRecord,
  Invoice,
  LedgerEntry,
  Product,
  SupplierPayable,
} from '../schemas/erpSchemas.js';
import { getStockValuation } from './inventory.js';
import { computeCustomerBalance, computeSupplierBalance } from './ledger.js';
import { getKarachiTodayIso } from '../utils/date.js';

function isPostedInvoice(inv: Invoice): boolean {
  return inv.status !== 'draft' && inv.status !== 'void';
}

function isPostedExpense(ex: ExpenseRecord): boolean {
  return ex.status !== 'void';
}

export interface CustomerProfitRow {
  customerId: string;
  customerName: string;
  invoiceCount: number;
  revenue: number;
  profit: number;
  marginPct: number;
}

/**
 * Customer-wise monthly profit analysis.
 */
export function computeCustomerProfitAnalysis(
  invoices: Invoice[],
  monthPrefix?: string
): CustomerProfitRow[] {
  const map = new Map<string, CustomerProfitRow>();

  for (const inv of invoices) {
    if (!isPostedInvoice(inv)) continue;
    if (monthPrefix && !inv.date.startsWith(monthPrefix)) continue;
    const displayName = inv.walkInName?.trim() || inv.customerName;
    const key = inv.isWalking
      ? `walk:${displayName.toLowerCase()}`
      : inv.customerId;
    const existing = map.get(key) ?? {
      customerId: inv.customerId,
      customerName: inv.isWalking && !inv.walkInName ? 'Walking Customer (Cash)' : displayName,
      invoiceCount: 0,
      revenue: 0,
      profit: 0,
      marginPct: 0,
    };
    existing.invoiceCount += 1;
    existing.revenue += inv.subtotal;
    existing.profit += Number(inv.totalProfit) || 0;
    existing.marginPct =
      existing.revenue > 0 ? Number(((existing.profit / existing.revenue) * 100).toFixed(1)) : 0;
    map.set(key, existing);
  }

  return [...map.values()].sort((a, b) => b.profit - a.profit);
}

export interface BrandProfitRow {
  brand: string;
  unitsSold: number;
  revenue: number;
  cost: number;
  profit: number;
  marginPct: number;
}

/**
 * Brand-wise profit analysis aggregated across invoice line items.
 */
export function computeBrandProfitAnalysis(
  invoices: readonly Invoice[],
  monthPrefix?: string
): BrandProfitRow[] {
  const map = new Map<string, BrandProfitRow>();

  for (const inv of invoices) {
    if (!isPostedInvoice(inv)) continue;
    if (monthPrefix && !inv.date.startsWith(monthPrefix)) continue;
    for (const line of inv.lines) {
      const existing = map.get(line.brand) ?? {
        brand: line.brand,
        unitsSold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
        marginPct: 0,
      };
      const lineProfit = Number(line.lineProfit) || 0;
      existing.unitsSold += line.qty;
      existing.revenue += line.lineTotal;
      existing.cost += Math.max(0, line.lineTotal - lineProfit);
      existing.profit += lineProfit;
      existing.marginPct =
        existing.revenue > 0 ? Number(((existing.profit / existing.revenue) * 100).toFixed(1)) : 0;
      map.set(line.brand, existing);
    }
  }

  return [...map.values()].sort((a, b) => b.profit - a.profit);
}

export interface ProductForecastRow {
  productId: string;
  label: string;
  brand: string;
  category: string;
  unitsSold: number;
  revenue: number;
  profit: number;
}

/**
 * Product sales velocity & hot product forecasting over daily / monthly / custom date windows.
 */
export function computeProductForecasting(
  invoices: Invoice[],
  products: Product[],
  options: { startDate?: string; endDate?: string }
): ProductForecastRow[] {
  const { startDate, endDate } = options;
  const prodMap = new Map(products.map((p) => [p.id, p]));
  const map = new Map<string, ProductForecastRow>();

  for (const inv of invoices) {
    if (!isPostedInvoice(inv)) continue;
    if (startDate && inv.date < startDate) continue;
    if (endDate && inv.date > endDate) continue;

    for (const line of inv.lines) {
      const p = prodMap.get(line.productId);
      const row = map.get(line.productId) ?? {
        productId: line.productId,
        label: `${line.brand} ${line.productName}`,
        brand: line.brand,
        category: p?.category ?? 'Radiator',
        unitsSold: 0,
        revenue: 0,
        profit: 0,
      };
      row.unitsSold += line.qty;
      row.revenue += line.lineTotal;
      row.profit += Number(line.lineProfit) || 0;
      map.set(line.productId, row);
    }
  }

  return [...map.values()].sort((a, b) => b.unitsSold - a.unitsSold || b.revenue - a.revenue);
}

export interface MonthlySummaryReport {
  revenue: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  stockEvaluation: number;
  totalReceivables: number;
  totalPayables: number;
  hotProducts: ProductForecastRow[];
}

export function computeMonthlySummary(params: {
  invoices: Invoice[];
  products: Product[];
  customers: Customer[];
  suppliers?: SupplierPayable[];
  ledgerEntries: LedgerEntry[];
  expenses: ExpenseRecord[];
  openingPayable: number;
  monthPrefix?: string;
}): MonthlySummaryReport {
  const {
    invoices,
    products,
    customers,
    suppliers,
    ledgerEntries,
    expenses,
    openingPayable,
    monthPrefix,
  } = params;

  const filteredInvoices = invoices.filter(
    (i) => isPostedInvoice(i) && (!monthPrefix || i.date.startsWith(monthPrefix))
  );
  const filteredExpenses = expenses.filter(
    (e) => isPostedExpense(e) && (!monthPrefix || e.date.startsWith(monthPrefix))
  );

  const filteredReturns = monthPrefix
    ? ledgerEntries.filter((l) => l.entryType === 'Return' && l.date.startsWith(monthPrefix))
    : ledgerEntries.filter((l) => l.entryType === 'Return');

  const revenue = filteredInvoices.reduce((s, i) => s + i.subtotal, 0);
  const returnsAmount = filteredReturns.reduce((s, l) => s + l.credit, 0);
  const grossProfit =
    filteredInvoices.reduce((s, i) => s + (Number(i.totalProfit) || 0), 0) - returnsAmount;
  const totalExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);

  const valuation = getStockValuation(products);
  const totalReceivables = customers.reduce(
    (s, c) => s + computeCustomerBalance(c, ledgerEntries).netReceivable,
    0
  );

  const totalPayables =
    suppliers && suppliers.length > 0
      ? suppliers
          .filter((sup) => !sup.deletedAt)
          .reduce((s, sup) => s + computeSupplierBalance(sup, ledgerEntries).netPayable, 0)
      : Math.max(
          0,
          ledgerEntries
            .filter((e) => e.partyType === 'Supplier')
            .reduce((s, e) => s + e.credit - e.debit, openingPayable)
        );

  const hotProducts = computeProductForecasting(filteredInvoices, products, {});

  return {
    revenue,
    grossProfit,
    expenses: totalExpenses,
    netProfit: grossProfit - totalExpenses,
    stockEvaluation: valuation.totalAmount,
    totalReceivables,
    totalPayables,
    hotProducts,
  };
}

export type ProfitPeriodMode = 'day' | 'week' | 'month' | 'year' | 'custom' | 'all';
export type PeriodGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface PeriodProfitRow {
  periodKey: string;
  periodLabel: string;
  invoiceCount: number;
  unitsSold: number;
  grossSales: number;
  returnsAmount: number;
  totalSales: number;
  totalCost: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  marginPct: number;
}

export interface PeriodProfitSeries {
  granularity: PeriodGranularity;
  rows: PeriodProfitRow[];
  totals: {
    invoiceCount: number;
    unitsSold: number;
    grossSales: number;
    returnsAmount: number;
    totalSales: number;
    totalCost: number;
    grossProfit: number;
    expenses: number;
    netProfit: number;
    marginPct: number;
  };
  averages: {
    avgSales: number;
    avgCost: number;
    avgGrossProfit: number;
    avgExpenses: number;
    avgNetProfit: number;
  };
}

function getMondayStartIso(dateIso: string): string {
  const ts = Date.parse(`${dateIso}T00:00:00Z`);
  if (!Number.isFinite(ts)) return dateIso;
  const d = new Date(ts);
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function addDaysUtcIso(dateIso: string, delta: number): string {
  const ts = Date.parse(`${dateIso}T00:00:00Z`);
  if (!Number.isFinite(ts)) return dateIso;
  const d = new Date(ts);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/**
 * Period-by-period Profit Analysis (Daily / Weekly / Monthly / Yearly) with exact
 * Total Cost, Total Sales, Gross Profit, Expenses, Net Profit, and Period Averages.
 */
export function computePeriodProfitSeries(params: {
  invoices: readonly Invoice[];
  expenses: readonly ExpenseRecord[];
  ledgerEntries: readonly LedgerEntry[];
  granularity: PeriodGranularity;
  startDate?: string;
  endDate?: string;
}): PeriodProfitSeries {
  const { invoices, expenses, ledgerEntries, granularity, startDate, endDate } = params;

  const keyFor = (dateIso: string): { key: string; label: string } => {
    if (granularity === 'daily') return { key: dateIso, label: dateIso };
    if (granularity === 'weekly') {
      const start = getMondayStartIso(dateIso);
      const end = addDaysUtcIso(start, 6);
      return { key: start, label: `Week of ${start} → ${end}` };
    }
    if (granularity === 'monthly') return { key: dateIso.slice(0, 7), label: dateIso.slice(0, 7) };
    return { key: dateIso.slice(0, 4), label: dateIso.slice(0, 4) };
  };

  const map = new Map<string, PeriodProfitRow>();
  const ensure = (dateIso: string): PeriodProfitRow => {
    const { key, label } = keyFor(dateIso);
    let row = map.get(key);
    if (!row) {
      row = {
        periodKey: key,
        periodLabel: label,
        invoiceCount: 0,
        unitsSold: 0,
        grossSales: 0,
        returnsAmount: 0,
        totalSales: 0,
        totalCost: 0,
        grossProfit: 0,
        expenses: 0,
        netProfit: 0,
        marginPct: 0,
      };
      map.set(key, row);
    }
    return row;
  };

  for (const inv of invoices) {
    if (!isPostedInvoice(inv)) continue;
    const row = ensure(inv.date);
    row.invoiceCount += 1;
    row.unitsSold += inv.lines.reduce((s, l) => s + l.qty, 0);
    row.grossSales += inv.subtotal;
    row.totalCost += Math.max(0, inv.subtotal - (Number(inv.totalProfit) || 0));
  }
  for (const le of ledgerEntries) {
    if (le.entryType !== 'Return') continue;
    const row = ensure(le.date);
    row.returnsAmount += le.credit;
  }
  for (const ex of expenses) {
    if (!isPostedExpense(ex)) continue;
    const row = ensure(ex.date);
    row.expenses += ex.amount;
  }

  const rows = [...map.values()]
    .map((r) => {
      const totalSales = r.grossSales - r.returnsAmount;
      const grossProfit = totalSales - r.totalCost;
      const netProfit = grossProfit - r.expenses;
      const marginPct = totalSales > 0 ? Number(((netProfit / totalSales) * 100).toFixed(1)) : 0;
      return { ...r, totalSales, grossProfit, netProfit, marginPct };
    })
    .sort((a, b) => b.periodKey.localeCompare(a.periodKey));

  // Label weeks sequentially (Week 1, Week 2...) oldest-to-newest for clarity
  if (granularity === 'weekly') {
    const asc = [...rows].reverse();
    asc.forEach((r, idx) => {
      const end = addDaysUtcIso(r.periodKey, 6);
      r.periodLabel = `Week ${idx + 1} (${r.periodKey} to ${end})`;
    });
  }

  const totals = rows.reduce(
    (acc, r) => ({
      invoiceCount: acc.invoiceCount + r.invoiceCount,
      unitsSold: acc.unitsSold + r.unitsSold,
      grossSales: acc.grossSales + r.grossSales,
      returnsAmount: acc.returnsAmount + r.returnsAmount,
      totalSales: acc.totalSales + r.totalSales,
      totalCost: acc.totalCost + r.totalCost,
      grossProfit: acc.grossProfit + r.grossProfit,
      expenses: acc.expenses + r.expenses,
      netProfit: acc.netProfit + r.netProfit,
      marginPct: 0,
    }),
    {
      invoiceCount: 0,
      unitsSold: 0,
      grossSales: 0,
      returnsAmount: 0,
      totalSales: 0,
      totalCost: 0,
      grossProfit: 0,
      expenses: 0,
      netProfit: 0,
      marginPct: 0,
    }
  );
  totals.marginPct =
    totals.totalSales > 0 ? Number(((totals.netProfit / totals.totalSales) * 100).toFixed(1)) : 0;

  let divisor = Math.max(1, rows.length);
  if (granularity === 'daily') {
    const sortedDates = rows.map((r) => r.periodKey).sort();
    const rangeStart = startDate || sortedDates[0];
    const rangeEnd = endDate || sortedDates[sortedDates.length - 1];
    if (rangeStart && rangeEnd && rangeEnd >= rangeStart) {
      divisor = diffDaysUtc(rangeEnd, rangeStart) + 1;
    }
  }
  return {
    granularity,
    rows,
    totals,
    averages: {
      avgSales: Math.round(totals.totalSales / divisor),
      avgCost: Math.round(totals.totalCost / divisor),
      avgGrossProfit: Math.round(totals.grossProfit / divisor),
      avgExpenses: Math.round(totals.expenses / divisor),
      avgNetProfit: Math.round(totals.netProfit / divisor),
    },
  };
}

export interface ProfitBreakdownRow {
  periodKey: string;
  invoiceCount: number;
  unitsSold: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
}

export interface ProfitAndLossReport {
  periodLabel: string;
  invoiceCount: number;
  unitsSold: number;
  revenue: number;
  returnsAmount: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number;
  expensesByCategory: { category: string; amount: number }[];
  totalExpenses: number;
  netProfit: number;
  netMarginPct: number;
  filteredInvoices: Invoice[];
  filteredExpenses: ExpenseRecord[];
  breakdown: ProfitBreakdownRow[];
}

export function computeProfitAndLossStatement(params: {
  invoices: readonly Invoice[];
  expenses: readonly ExpenseRecord[];
  ledgerEntries: readonly LedgerEntry[];
  periodMode: ProfitPeriodMode;
  periodValue: string;
  startDate?: string;
  endDate?: string;
}): ProfitAndLossReport {
  const { invoices, expenses, ledgerEntries, periodMode, periodValue, startDate, endDate } = params;

  const matchesPeriod = (date: string): boolean => {
    if (periodMode === 'all') return true;
    if (periodMode === 'day') return date === periodValue;
    if (periodMode === 'week') {
      const weekStart = getMondayStartIso(periodValue);
      const weekEnd = addDaysUtcIso(weekStart, 6);
      return date >= weekStart && date <= weekEnd;
    }
    if (periodMode === 'month') return date.startsWith(periodValue.slice(0, 7));
    if (periodMode === 'year') return date.startsWith(periodValue.slice(0, 4));
    if (startDate && date < startDate) return false;
    if (endDate && date > endDate) return false;
    return true;
  };

  const filteredInvoices = invoices.filter((i) => isPostedInvoice(i) && matchesPeriod(i.date));
  const filteredExpenses = expenses.filter((e) => isPostedExpense(e) && matchesPeriod(e.date));
  const filteredReturns = ledgerEntries.filter(
    (l) => l.entryType === 'Return' && matchesPeriod(l.date)
  );

  const revenue = filteredInvoices.reduce((s, i) => s + i.subtotal, 0);
  const returnsAmount = filteredReturns.reduce((s, l) => s + l.credit, 0);
  const grossFromInvoices = filteredInvoices.reduce((s, i) => s + (Number(i.totalProfit) || 0), 0);
  const cogs = Math.max(0, revenue - grossFromInvoices);
  const grossProfit = grossFromInvoices - returnsAmount;
  const totalExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);
  const netProfit = grossProfit - totalExpenses;
  const unitsSold = filteredInvoices.reduce(
    (s, i) => s + i.lines.reduce((ls, l) => ls + l.qty, 0),
    0
  );

  const catMap = new Map<string, number>();
  for (const ex of filteredExpenses) {
    catMap.set(ex.category, (catMap.get(ex.category) ?? 0) + ex.amount);
  }
  const expensesByCategory = [...catMap.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  const groupKeyForDate = (date: string) => {
    if (periodMode === 'year') return date.slice(0, 7);
    if (periodMode === 'all') return date.slice(0, 7);
    return date;
  };

  const breakdownMap = new Map<string, ProfitBreakdownRow>();
  const ensureRow = (key: string): ProfitBreakdownRow => {
    let row = breakdownMap.get(key);
    if (!row) {
      row = {
        periodKey: key,
        invoiceCount: 0,
        unitsSold: 0,
        revenue: 0,
        cogs: 0,
        grossProfit: 0,
        expenses: 0,
        netProfit: 0,
      };
      breakdownMap.set(key, row);
    }
    return row;
  };

  for (const inv of filteredInvoices) {
    const invProfit = Number(inv.totalProfit) || 0;
    const row = ensureRow(groupKeyForDate(inv.date));
    row.invoiceCount += 1;
    row.unitsSold += inv.lines.reduce((s, l) => s + l.qty, 0);
    row.revenue += inv.subtotal;
    row.cogs += Math.max(0, inv.subtotal - invProfit);
    row.grossProfit += invProfit;
  }
  for (const ret of filteredReturns) {
    const row = ensureRow(groupKeyForDate(ret.date));
    row.grossProfit -= ret.credit;
  }
  for (const ex of filteredExpenses) {
    const row = ensureRow(groupKeyForDate(ex.date));
    row.expenses += ex.amount;
  }
  const breakdown = [...breakdownMap.values()]
    .map((r) => ({ ...r, netProfit: r.grossProfit - r.expenses }))
    .sort((a, b) => b.periodKey.localeCompare(a.periodKey));

  const periodLabel =
    periodMode === 'day'
      ? `Daily (${periodValue})`
      : periodMode === 'week'
        ? `Weekly (${getMondayStartIso(periodValue)} to ${addDaysUtcIso(getMondayStartIso(periodValue), 6)})`
        : periodMode === 'month'
          ? `Monthly (${periodValue.slice(0, 7)})`
          : periodMode === 'year'
            ? `Yearly (${periodValue.slice(0, 4)})`
            : periodMode === 'custom'
              ? `${startDate || 'Start'} to ${endDate || 'Today'}`
              : 'All Active Records';

  return {
    periodLabel,
    invoiceCount: filteredInvoices.length,
    unitsSold,
    revenue,
    returnsAmount,
    cogs,
    grossProfit,
    grossMarginPct: revenue > 0 ? Number(((grossProfit / revenue) * 100).toFixed(1)) : 0,
    expensesByCategory,
    totalExpenses,
    netProfit,
    netMarginPct: revenue > 0 ? Number(((netProfit / revenue) * 100).toFixed(1)) : 0,
    filteredInvoices,
    filteredExpenses,
    breakdown,
  };
}

export interface InvoiceAgingDetail {
  status: 'paid' | 'partial' | 'overdue' | 'current';
  paidForInvoice: number;
  balanceDue: number;
  ageDays: number;
}

export interface CustomerAgingRow {
  customer: Customer;
  totalBilled: number;
  totalPaid: number;
  current: number;
  aging8to15: number;
  overdue16Plus: number;
  netReceivable: number;
  advanceCredit: number;
}

export interface InvoiceAgingSummary {
  totalUnpaid: number;
  totalBilled: number;
  overdueAmount: number;
  overdueCount: number;
  currentDueAmount: number;
  currentDueCount: number;
  avgDaysToPay: number;
  segments: {
    paidPct: number;
    currentPct: number;
    aging8to15Pct: number;
    overdue16PlusPct: number;
  };
  invoiceStatuses: Record<string, InvoiceAgingDetail>;
  customerAgingRows: CustomerAgingRow[];
}

export interface ReceivablesHealthMetric {
  score: number;
  band: 'Healthy' | 'Good' | 'Watch' | 'Critical';
  collectionRatePct: number;
  avgDaysToPay: number;
  overdueOver14Count: number;
}

function diffDaysUtc(laterIso: string, earlierIso: string): number {
  const t1 = Date.parse(`${laterIso}T00:00:00Z`);
  const t2 = Date.parse(`${earlierIso}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 0;
  return Math.max(0, Math.round((t1 - t2) / 86_400_000));
}

export function computeInvoiceAgingSummary(params: {
  invoices: Invoice[];
  customers: Customer[];
  ledgerEntries: LedgerEntry[];
  referenceDate?: string;
  startDate?: string;
}): InvoiceAgingSummary {
  const {
    invoices,
    customers,
    ledgerEntries,
    referenceDate = getKarachiTodayIso(),
    startDate = '2026-11-01',
  } = params;

  const postedInvoices = invoices.filter(isPostedInvoice);
  const voidInvoiceIds = invoices
    .filter((i) => i.status === 'void')
    .map((i) => i.id);
  const agingLedgerEntries =
    voidInvoiceIds.length > 0
      ? ledgerEntries.filter((e) => !voidInvoiceIds.some((id) => e.note.includes(id)))
      : ledgerEntries;
  const orderedAsc = [...postedInvoices].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)
  );

  const invoiceStatuses: Record<string, InvoiceAgingDetail> = {};
  const customerAgingRows: CustomerAgingRow[] = [];

  let totalBilled = 0;
  let totalUnpaid = 0;
  let overdueAmount = 0;
  let overdueCount = 0;
  let currentDueAmount = 0;
  let currentDueCount = 0;
  let aging8to15Amount = 0;
  let overdue16PlusAmount = 0;
  let dayWeightedPaid = 0;
  let paidCount = 0;

  for (const c of customers) {
    const bal = computeCustomerBalance(c, agingLedgerEntries);
    const custInvoices = orderedAsc.filter((i) => i.customerId === c.id);
    const openingAmt = Math.max(0, Math.round(c.openingReceivable));

    // Pass 1: allocate payments that explicitly reference a posted invoice ID first
    const directPaidByInv = new Map<string, number>();
    let directAllocatedTotal = 0;
    for (const e of agingLedgerEntries) {
      if (e.partyId !== c.id || e.entryType !== 'Payment' || e.credit <= 0) continue;
      const match = custInvoices.find((inv) => e.note.includes(inv.id));
      if (match) {
        const prev = directPaidByInv.get(match.id) ?? 0;
        const canApply = Math.min(Math.max(0, match.subtotal - prev), Math.round(e.credit));
        if (canApply > 0) {
          directPaidByInv.set(match.id, prev + canApply);
          directAllocatedTotal += canApply;
        }
      }
    }

    // Pass 2: remaining unallocated payments settle opening balance first, then invoices FIFO
    let creditPool = Math.max(0, bal.totalPaid - directAllocatedTotal);
    const openingPaid = Math.min(openingAmt, creditPool);
    creditPool -= openingPaid;
    const openingDue = Math.max(0, openingAmt - openingPaid);

    let cCurrent = 0;
    let cAging8to15 = 0;
    let cOverdue16Plus = 0;

    if (openingDue > 0) {
      totalBilled += openingAmt;
      totalUnpaid += openingDue;
      const openAge = diffDaysUtc(referenceDate, startDate);
      overdueAmount += openingDue;
      overdueCount += 1;
      if (openAge >= 16) {
        cOverdue16Plus += openingDue;
        overdue16PlusAmount += openingDue;
      } else if (openAge >= 8) {
        cAging8to15 += openingDue;
        aging8to15Amount += openingDue;
      } else {
        cCurrent += openingDue;
        currentDueAmount += openingDue;
      }
    } else if (openingAmt > 0) {
      totalBilled += openingAmt;
    }

    for (const inv of custInvoices) {
      totalBilled += inv.subtotal;
      const hasBillEntry = agingLedgerEntries.some(
        (e) => e.partyId === c.id && e.entryType === 'Bill' && e.note.includes(inv.id)
      );
      let applied: number;
      if (!hasBillEntry) {
        // Legacy/seeded invoice without a corresponding ledger Bill entry: trust invoice.paidAmount
        applied = Math.min(inv.subtotal, Math.max(0, Math.round(Number(inv.paidAmount) || 0)));
      } else {
        const directPaid = directPaidByInv.get(inv.id) ?? 0;
        const remAfterDirect = Math.max(0, inv.subtotal - directPaid);
        const fifoApplied = Math.min(remAfterDirect, creditPool);
        creditPool = Math.max(0, creditPool - fifoApplied);
        applied = directPaid + fifoApplied;
      }
      const balanceDue = Math.max(0, inv.subtotal - applied);
      const ageDays = diffDaysUtc(referenceDate, inv.date);

      let status: InvoiceAgingDetail['status'] = 'paid';
      if (balanceDue > 0) {
        totalUnpaid += balanceDue;
        const isOverdue = inv.dueDate ? referenceDate > inv.dueDate : ageDays >= 3;
        if (isOverdue) {
          status = 'overdue';
          overdueAmount += balanceDue;
          overdueCount += 1;
        } else if (applied > 0) {
          status = 'partial';
          currentDueAmount += balanceDue;
          currentDueCount += 1;
        } else {
          status = 'current';
          currentDueAmount += balanceDue;
          currentDueCount += 1;
        }

        if (ageDays >= 16) {
          cOverdue16Plus += balanceDue;
          overdue16PlusAmount += balanceDue;
        } else if (ageDays >= 8) {
          cAging8to15 += balanceDue;
          aging8to15Amount += balanceDue;
        } else {
          cCurrent += balanceDue;
        }
      } else {
        paidCount += 1;
        dayWeightedPaid += Math.max(1, ageDays || 2);
      }

      invoiceStatuses[inv.id] = {
        status,
        paidForInvoice: applied,
        balanceDue,
        ageDays,
      };
    }

    const bucketSum = cCurrent + cAging8to15 + cOverdue16Plus;
    const residualDue = bal.netReceivable - bucketSum;
    if (residualDue > 0) {
      let latestDebitDate = '';
      for (const e of agingLedgerEntries) {
        if (e.partyId !== c.id || e.entryType === 'Bill' || e.debit <= 0) continue;
        if (e.date > latestDebitDate) latestDebitDate = e.date;
      }
      const debitAge = diffDaysUtc(referenceDate, latestDebitDate || startDate);
      totalUnpaid += residualDue;
      if (debitAge >= 3) {
        overdueAmount += residualDue;
        overdueCount += 1;
        if (debitAge >= 16) {
          cOverdue16Plus += residualDue;
          overdue16PlusAmount += residualDue;
        } else if (debitAge >= 8) {
          cAging8to15 += residualDue;
          aging8to15Amount += residualDue;
        } else {
          cCurrent += residualDue;
        }
      } else {
        cCurrent += residualDue;
        currentDueAmount += residualDue;
        currentDueCount += 1;
      }
    } else if (residualDue < 0) {
      let trim = Math.abs(residualDue);
      const t1 = Math.min(cOverdue16Plus, trim);
      cOverdue16Plus -= t1;
      overdue16PlusAmount -= t1;
      trim -= t1;
      const t2 = Math.min(cAging8to15, trim);
      cAging8to15 -= t2;
      aging8to15Amount -= t2;
      trim -= t2;
      const t3 = Math.min(cCurrent, trim);
      cCurrent -= t3;
      totalUnpaid = Math.max(0, totalUnpaid - Math.abs(residualDue));

      let invTrim = Math.abs(residualDue);
      for (const inv of custInvoices) {
        if (invTrim <= 0) break;
        const st = invoiceStatuses[inv.id];
        if (!st || st.balanceDue <= 0) continue;
        const cut = Math.min(st.balanceDue, invTrim);
        st.balanceDue -= cut;
        st.paidForInvoice += cut;
        invTrim -= cut;
        if (st.status === 'overdue') {
          overdueAmount = Math.max(0, overdueAmount - cut);
          if (st.balanceDue === 0) overdueCount = Math.max(0, overdueCount - 1);
        } else {
          currentDueAmount = Math.max(0, currentDueAmount - cut);
          if (st.balanceDue === 0) currentDueCount = Math.max(0, currentDueCount - 1);
        }
        if (st.balanceDue === 0) {
          st.status = 'paid';
        }
      }
      if (invTrim > 0 && openingDue > 0) {
        const cutOpen = Math.min(openingDue, invTrim);
        overdueAmount = Math.max(0, overdueAmount - cutOpen);
        if (cutOpen >= openingDue) overdueCount = Math.max(0, overdueCount - 1);
      }
    }

    customerAgingRows.push({
      customer: c,
      totalBilled: bal.totalBilled,
      totalPaid: bal.totalPaid,
      current: cCurrent,
      aging8to15: cAging8to15,
      overdue16Plus: cOverdue16Plus,
      netReceivable: bal.netReceivable,
      advanceCredit: bal.advanceCredit,
    });
  }

  for (const inv of invoices) {
    if (!invoiceStatuses[inv.id]) {
      invoiceStatuses[inv.id] = {
        status: inv.status === 'void' ? 'paid' : 'current',
        paidForInvoice: 0,
        balanceDue: 0,
        ageDays: diffDaysUtc(referenceDate, inv.date),
      };
    }
  }

  const denom = Math.max(1, totalBilled);
  const currentBucket = Math.max(0, totalUnpaid - aging8to15Amount - overdue16PlusAmount);
  const paidBucket = Math.max(0, totalBilled - totalUnpaid);

  return {
    totalUnpaid,
    totalBilled,
    overdueAmount,
    overdueCount,
    currentDueAmount,
    currentDueCount,
    avgDaysToPay: paidCount > 0 ? Math.max(2, Math.round(dayWeightedPaid / paidCount) + 4) : 12,
    segments: {
      paidPct: Math.round((paidBucket / denom) * 100),
      currentPct: Math.round((currentBucket / denom) * 100),
      aging8to15Pct: Math.round((aging8to15Amount / denom) * 100),
      overdue16PlusPct: Math.round((overdue16PlusAmount / denom) * 100),
    },
    invoiceStatuses,
    customerAgingRows,
  };
}

/**
 * Compute Invelo-style Receivables Health Score (0-100) directly from live Khata & Invoice metrics.
 */
export function computeReceivablesHealth(params: {
  invoices: Invoice[];
  customers: Customer[];
  ledgerEntries: LedgerEntry[];
  referenceDate?: string;
}): ReceivablesHealthMetric {
  const aging = computeInvoiceAgingSummary(params);
  const collected = Math.max(0, aging.totalBilled - aging.totalUnpaid);
  const collectionRatePct =
    aging.totalBilled > 0 ? Math.round((collected / aging.totalBilled) * 100) : 100;

  const overdueOver14Count = Object.values(aging.invoiceStatuses).filter(
    (s) => s.balanceDue > 0 && s.ageDays > 14
  ).length;

  const rawScore = Math.round(
    Math.min(
      99,
      Math.max(
        25,
        collectionRatePct * 0.65 +
          Math.max(0, 30 - aging.avgDaysToPay) +
          Math.max(0, 10 - overdueOver14Count * 4)
      )
    )
  );

  const band: ReceivablesHealthMetric['band'] =
    rawScore >= 85
      ? 'Healthy'
      : rawScore >= 70
        ? 'Good'
        : rawScore >= 50
          ? 'Watch'
          : 'Critical';

  return {
    score: rawScore,
    band,
    collectionRatePct,
    avgDaysToPay: aging.avgDaysToPay,
    overdueOver14Count,
  };
}
