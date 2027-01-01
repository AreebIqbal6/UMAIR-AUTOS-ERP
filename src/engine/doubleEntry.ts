import type {
  ExpenseRecord,
  Invoice,
  LedgerEntry,
  Product,
} from '../schemas/erpSchemas.js';

function isPostedInvoice(inv: Invoice): boolean {
  return (inv.status ?? 'posted') === 'posted';
}

function isPostedExpense(exp: ExpenseRecord): boolean {
  return (exp.status ?? 'posted') === 'posted';
}

export type AccountCode =
  | '1000'
  | '1010'
  | '1100'
  | '1200'
  | '2000'
  | '3000'
  | '4000'
  | '4100'
  | '5000'
  | '5100';

export type AccountType = 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense';

export interface ChartAccount {
  code: AccountCode;
  name: string;
  type: AccountType;
  normalSide: 'debit' | 'credit';
}

export const CHART_OF_ACCOUNTS: ChartAccount[] = [
  { code: '1000', name: 'Cash in Hand', type: 'Asset', normalSide: 'debit' },
  { code: '1010', name: 'Bank & Mobile Wallets', type: 'Asset', normalSide: 'debit' },
  { code: '1100', name: 'Accounts Receivable (Customer Khata)', type: 'Asset', normalSide: 'debit' },
  { code: '1200', name: 'Inventory Asset', type: 'Asset', normalSide: 'debit' },
  { code: '2000', name: 'Accounts Payable (Supplier Khata)', type: 'Liability', normalSide: 'credit' },
  { code: '3000', name: 'Owner Opening Equity', type: 'Equity', normalSide: 'credit' },
  { code: '4000', name: 'Sales Revenue', type: 'Revenue', normalSide: 'credit' },
  { code: '4100', name: 'Sales Returns', type: 'Revenue', normalSide: 'debit' },
  { code: '5000', name: 'Cost of Goods Sold', type: 'Expense', normalSide: 'debit' },
  { code: '5100', name: 'Operating Expenses', type: 'Expense', normalSide: 'debit' },
];

export interface DoubleEntryLine {
  accountCode: AccountCode;
  accountName: string;
  debit: number;
  credit: number;
}

export interface DoubleEntryJournal {
  id: string;
  date: string;
  refType:
    | 'opening'
    | 'invoice'
    | 'payment'
    | 'return'
    | 'expense'
    | 'supplier_payment'
    | 'adjustment';
  refId: string;
  memo: string;
  lines: DoubleEntryLine[];
  totalDebit: number;
  totalCredit: number;
}

export interface TrialBalanceRow {
  accountCode: AccountCode;
  accountName: string;
  type: AccountType;
  debit: number;
  credit: number;
  netBalance: number;
}

export interface TrialBalanceReport {
  rows: TrialBalanceRow[];
  journalCount: number;
  totalDebits: number;
  totalCredits: number;
  imbalance: number;
  isBalanced: boolean;
}

const ACCOUNT_MAP = new Map<AccountCode, ChartAccount>(
  CHART_OF_ACCOUNTS.map((a) => [a.code, a])
);

function makeLine(code: AccountCode, debit: number, credit: number): DoubleEntryLine {
  const acc = ACCOUNT_MAP.get(code)!;
  return {
    accountCode: code,
    accountName: acc.name,
    debit: Math.max(0, Math.round(debit)),
    credit: Math.max(0, Math.round(credit)),
  };
}

function makeJournal(
  id: string,
  date: string,
  refType: DoubleEntryJournal['refType'],
  refId: string,
  memo: string,
  rawLines: DoubleEntryLine[]
): DoubleEntryJournal | null {
  const lines = rawLines.filter((l) => l.debit > 0 || l.credit > 0);
  if (lines.length === 0) return null;
  const totalDebit = lines.reduce((sum, l) => sum + l.debit, 0);
  const totalCredit = lines.reduce((sum, l) => sum + l.credit, 0);
  if (totalDebit !== totalCredit) {
    throw new Error(
      `Double-entry imbalance in ${refType}:${refId} (Dr ${totalDebit} !== Cr ${totalCredit})`
    );
  }
  return { id, date, refType, refId, memo, lines, totalDebit, totalCredit };
}

export function isDateLocked(
  date: string | undefined | null,
  booksLockedUntil?: string | null
): boolean {
  if (!booksLockedUntil || !/^\d{4}-\d{2}-\d{2}$/.test(booksLockedUntil)) {
    return false;
  }
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }
  return date <= booksLockedUntil;
}

export function formatLockedPeriodError(booksLockedUntil: string): string {
  return `Books are locked through ${booksLockedUntil}. Choose a later date or unlock the period in Setup.`;
}

export function computeInventoryAssetValue(products: Product[]): number {
  let total = 0;
  for (const p of products) {
    const qty = Object.values(p.stockByGodam ?? {}).reduce((s, q) => s + Math.max(0, q), 0);
    total += Math.round(qty * Math.max(0, p.avgCost ?? 0));
  }
  return total;
}

export function buildDoubleEntryJournals(input: {
  openingCash: number;
  openingBank: number;
  openingPayable: number;
  startDate?: string;
  products: Product[];
  invoices: Invoice[];
  ledgerEntries: LedgerEntry[];
  expenses: ExpenseRecord[];
}): DoubleEntryJournal[] {
  const journals: DoubleEntryJournal[] = [];
  const openDate = input.startDate || '2026-11-01';

  // 1. Opening Position (Assets = Liabilities + Owner Opening Equity)
  const openCash = Math.max(0, Math.round(input.openingCash));
  const openBank = Math.max(0, Math.round(input.openingBank));
  const openPayable = Math.max(0, Math.round(input.openingPayable));
  const openAr = input.ledgerEntries
    .filter((l) => l.partyType === 'Customer' && l.entryType === 'Opening')
    .reduce((sum, l) => sum + Math.max(0, Math.round(l.debit)), 0);
  const currentInvValue = computeInventoryAssetValue(input.products);

  // Back out COGS deducted by posted invoices so Opening Equity balances identically with current assets
  const postedInvoices = input.invoices.filter(isPostedInvoice);
  const totalPostedCogs = postedInvoices.reduce((sum, inv) => {
    const cogs = Math.max(0, Math.round(inv.subtotal - inv.totalProfit));
    return sum + cogs;
  }, 0);
  const openInventory = currentInvValue + totalPostedCogs;

  const openAssets = openCash + openBank + openAr + openInventory;
  const openEquity = openAssets - openPayable;
  const openingLines: DoubleEntryLine[] = [];
  if (openCash > 0) openingLines.push(makeLine('1000', openCash, 0));
  if (openBank > 0) openingLines.push(makeLine('1010', openBank, 0));
  if (openAr > 0) openingLines.push(makeLine('1100', openAr, 0));
  if (openInventory > 0) openingLines.push(makeLine('1200', openInventory, 0));
  if (openPayable > 0) openingLines.push(makeLine('2000', 0, openPayable));
  if (openEquity >= 0) {
    if (openEquity > 0) openingLines.push(makeLine('3000', 0, openEquity));
  } else {
    openingLines.push(makeLine('3000', Math.abs(openEquity), 0));
  }
  const openJournal = makeJournal(
    'je-opening',
    openDate,
    'opening',
    'OPENING',
    'Opening Balance Position',
    openingLines
  );
  if (openJournal) journals.push(openJournal);

  // 2. Posted Invoices (Revenue + COGS)
  for (const inv of postedInvoices) {
    const saleAmount = Math.max(0, Math.round(inv.subtotal));
    const cogsAmount = Math.max(0, Math.round(inv.subtotal - inv.totalProfit));
    const lines: DoubleEntryLine[] = [];
    if (saleAmount > 0) {
      lines.push(makeLine('1100', saleAmount, 0));
      lines.push(makeLine('4000', 0, saleAmount));
    }
    if (cogsAmount > 0) {
      lines.push(makeLine('5000', cogsAmount, 0));
      lines.push(makeLine('1200', 0, cogsAmount));
    }
    const je = makeJournal(
      `je-inv-${inv.id}`,
      inv.date,
      'invoice',
      inv.id,
      `Posted Invoice ${inv.id} (${inv.customerName})`,
      lines
    );
    if (je) journals.push(je);
  }

  // 3. Ledger Settlements, Returns & Supplier Payments
  for (const entry of input.ledgerEntries) {
    const isVoidNote = entry.note.toUpperCase().includes('VOID');
    if (isVoidNote) continue;

    if (
      (entry.partyType === 'Customer' || entry.partyType === 'Walking') &&
      (entry.entryType === 'Payment' || entry.entryType === 'Advance') &&
      entry.credit > 0
    ) {
      const cashOrBank: AccountCode = entry.method === 'Bank' ? '1010' : '1000';
      const amt = Math.round(entry.credit);
      const je = makeJournal(
        `je-pay-${entry.id}`,
        entry.date,
        'payment',
        entry.id,
        entry.note || `Payment from ${entry.partyName}`,
        [makeLine(cashOrBank, amt, 0), makeLine('1100', 0, amt)]
      );
      if (je) journals.push(je);
      continue;
    }

    if (
      (entry.partyType === 'Customer' || entry.partyType === 'Walking') &&
      entry.entryType === 'Return' &&
      entry.credit > 0
    ) {
      const amt = Math.round(entry.credit);
      const je = makeJournal(
        `je-ret-${entry.id}`,
        entry.date,
        'return',
        entry.id,
        entry.note || `Sales Return from ${entry.partyName}`,
        [makeLine('4100', amt, 0), makeLine('1100', 0, amt)]
      );
      if (je) journals.push(je);
      continue;
    }

    if (
      (entry.partyType === 'Customer' || entry.partyType === 'Walking') &&
      (entry.entryType === 'Cash Reversal' || entry.entryType === 'Loan') &&
      entry.debit > 0
    ) {
      const cashOrBank: AccountCode = entry.method === 'Bank' ? '1010' : '1000';
      const amt = Math.round(entry.debit);
      const je = makeJournal(
        `je-adj-${entry.id}`,
        entry.date,
        'adjustment',
        entry.id,
        entry.note || `${entry.entryType} for ${entry.partyName}`,
        [makeLine('1100', amt, 0), makeLine(cashOrBank, 0, amt)]
      );
      if (je) journals.push(je);
      continue;
    }

    if (
      entry.partyType === 'Supplier' &&
      entry.entryType === 'Payment' &&
      entry.credit > 0
    ) {
      const cashOrBank: AccountCode = entry.method === 'Bank' ? '1010' : '1000';
      const amt = Math.round(entry.credit);
      const je = makeJournal(
        `je-spay-${entry.id}`,
        entry.date,
        'supplier_payment',
        entry.id,
        entry.note || `Supplier payment to ${entry.partyName}`,
        [makeLine('2000', amt, 0), makeLine(cashOrBank, 0, amt)]
      );
      if (je) journals.push(je);
    }
  }

  // 4. Posted Operating Expenses (Cash & Bank)
  for (const exp of input.expenses.filter(isPostedExpense)) {
    const amt = Math.max(0, Math.round(exp.amount));
    if (amt <= 0) continue;
    const cashOrBank: AccountCode = exp.method === 'Bank' ? '1010' : '1000';
    const je = makeJournal(
      `je-exp-${exp.id}`,
      exp.date,
      'expense',
      exp.id,
      `Expense: ${exp.title}`,
      [makeLine('5100', amt, 0), makeLine(cashOrBank, 0, amt)]
    );
    if (je) journals.push(je);
  }

  return journals;
}

export function buildDoubleEntryTrialBalance(input: {
  openingCash: number;
  openingBank: number;
  openingPayable: number;
  startDate?: string;
  products: Product[];
  invoices: Invoice[];
  ledgerEntries: LedgerEntry[];
  expenses: ExpenseRecord[];
}): TrialBalanceReport {
  const journals = buildDoubleEntryJournals(input);
  const totals = new Map<AccountCode, { debit: number; credit: number }>();
  for (const acc of CHART_OF_ACCOUNTS) {
    totals.set(acc.code, { debit: 0, credit: 0 });
  }

  for (const je of journals) {
    for (const line of je.lines) {
      const curr = totals.get(line.accountCode)!;
      curr.debit += line.debit;
      curr.credit += line.credit;
    }
  }

  const rows: TrialBalanceRow[] = CHART_OF_ACCOUNTS.map((acc) => {
    const t = totals.get(acc.code)!;
    const netBalance =
      acc.normalSide === 'debit' ? t.debit - t.credit : t.credit - t.debit;
    return {
      accountCode: acc.code,
      accountName: acc.name,
      type: acc.type,
      debit: t.debit,
      credit: t.credit,
      netBalance,
    };
  });

  const totalDebits = rows.reduce((s, r) => s + r.debit, 0);
  const totalCredits = rows.reduce((s, r) => s + r.credit, 0);
  const imbalance = totalDebits - totalCredits;

  return {
    rows,
    journalCount: journals.length,
    totalDebits,
    totalCredits,
    imbalance,
    isBalanced: imbalance === 0,
  };
}
