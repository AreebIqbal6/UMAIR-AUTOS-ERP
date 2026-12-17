import {
  Customer,
  ExpenseRecord,
  Invoice,
  LedgerEntry,
  Product,
} from '../schemas/erpSchemas.js';
import { getStockValuation } from './inventory.js';
import { computeCustomerBalance } from './ledger.js';
import { getKarachiTodayIso } from '../utils/date.js';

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
    if (monthPrefix && !inv.date.startsWith(monthPrefix)) continue;
    const displayName = inv.walkInName?.trim() || inv.customerName;
    const key = inv.isWalking
      ? `walk:${displayName.toLowerCase()}`
      : inv.customerId;
    const existing = map.get(key) ?? {
      customerId: inv.customerId,
      customerName: inv.isWalking && !inv.walkInName ? 'Walking / Retail (Cash)' : displayName,
      invoiceCount: 0,
      revenue: 0,
      profit: 0,
      marginPct: 0,
    };
    existing.invoiceCount += 1;
    existing.revenue += inv.subtotal;
    existing.profit += inv.totalProfit;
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
      existing.unitsSold += line.qty;
      existing.revenue += line.lineTotal;
      existing.cost += Math.max(0, line.lineTotal - line.lineProfit);
      existing.profit += line.lineProfit;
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
      row.profit += line.lineProfit;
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
  ledgerEntries: LedgerEntry[];
  expenses: ExpenseRecord[];
  openingPayable: number;
  monthPrefix?: string;
}): MonthlySummaryReport {
  const {
    invoices,
    products,
    customers,
    ledgerEntries,
    expenses,
    openingPayable,
    monthPrefix,
  } = params;

  const filteredInvoices = monthPrefix
    ? invoices.filter((i) => i.date.startsWith(monthPrefix))
    : invoices;
  const filteredExpenses = monthPrefix
    ? expenses.filter((e) => e.date.startsWith(monthPrefix))
    : expenses;

  const filteredReturns = monthPrefix
    ? ledgerEntries.filter((l) => l.entryType === 'Return' && l.date.startsWith(monthPrefix))
    : ledgerEntries.filter((l) => l.entryType === 'Return');

  const revenue = filteredInvoices.reduce((s, i) => s + i.subtotal, 0);
  const returnsAmount = filteredReturns.reduce((s, l) => s + l.credit, 0);
  const grossProfit = filteredInvoices.reduce((s, i) => s + i.totalProfit, 0) - returnsAmount;
  const totalExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);

  const valuation = getStockValuation(products);
  const totalReceivables = customers.reduce(
    (s, c) => s + computeCustomerBalance(c, ledgerEntries).netReceivable,
    0
  );

  const supplierPayables = ledgerEntries
    .filter((e) => e.partyType === 'Supplier')
    .reduce((s, e) => s + e.credit - e.debit, openingPayable);

  const hotProducts = computeProductForecasting(filteredInvoices, products, {});

  return {
    revenue,
    grossProfit,
    expenses: totalExpenses,
    netProfit: grossProfit - totalExpenses,
    stockEvaluation: valuation.totalAmount,
    totalReceivables,
    totalPayables: Math.max(0, supplierPayables),
    hotProducts,
  };
}

export type ProfitPeriodMode = 'day' | 'month' | 'year' | 'custom' | 'all';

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
    if (periodMode === 'month') return date.startsWith(periodValue.slice(0, 7));
    if (periodMode === 'year') return date.startsWith(periodValue.slice(0, 4));
    if (startDate && date < startDate) return false;
    if (endDate && date > endDate) return false;
    return true;
  };

  const filteredInvoices = invoices.filter((i) => matchesPeriod(i.date));
  const filteredExpenses = expenses.filter((e) => matchesPeriod(e.date));
  const filteredReturns = ledgerEntries.filter(
    (l) => l.entryType === 'Return' && matchesPeriod(l.date)
  );

  const revenue = filteredInvoices.reduce((s, i) => s + i.subtotal, 0);
  const returnsAmount = filteredReturns.reduce((s, l) => s + l.credit, 0);
  const grossFromInvoices = filteredInvoices.reduce((s, i) => s + i.totalProfit, 0);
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
    const row = ensureRow(groupKeyForDate(inv.date));
    row.invoiceCount += 1;
    row.unitsSold += inv.lines.reduce((s, l) => s + l.qty, 0);
    row.revenue += inv.subtotal;
    row.cogs += Math.max(0, inv.subtotal - inv.totalProfit);
    row.grossProfit += inv.totalProfit;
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

/**
 * Derive per-invoice settlement status & aging buckets by allocating party credits FIFO against bills.
 */
export function computeInvoiceAgingSummary(params: {
  invoices: Invoice[];
  customers: Customer[];
  ledgerEntries: LedgerEntry[];
  referenceDate?: string;
}): InvoiceAgingSummary {
  const { invoices, customers, ledgerEntries, referenceDate = getKarachiTodayIso() } = params;

  const creditPoolByCustomer = new Map<string, number>();
  for (const c of customers) {
    const netRec = computeCustomerBalance(c, ledgerEntries).netReceivable;
    const totalBilledByCust = invoices
      .filter((i) => i.customerId === c.id)
      .reduce((s, i) => s + i.subtotal, 0);
    const totalPaidTowardInvoices = Math.max(0, totalBilledByCust - netRec);
    creditPoolByCustomer.set(c.id, totalPaidTowardInvoices);
  }

  const orderedAsc = [...invoices].sort((a, b) => a.date.localeCompare(b.date));
  const invoiceStatuses: Record<string, InvoiceAgingDetail> = {};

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

  for (const inv of orderedAsc) {
    totalBilled += inv.subtotal;
    const availCredit = creditPoolByCustomer.get(inv.customerId) ?? inv.paidAmount;
    const applied = Math.min(inv.subtotal, availCredit);
    creditPoolByCustomer.set(inv.customerId, Math.max(0, availCredit - applied));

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

      if (ageDays >= 16) overdue16PlusAmount += balanceDue;
      else if (ageDays >= 8) aging8to15Amount += balanceDue;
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
