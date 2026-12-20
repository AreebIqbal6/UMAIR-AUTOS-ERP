import { Customer, ExpenseRecord, LedgerEntry, SupplierPayable } from '../schemas/erpSchemas.js';

export interface PartyBalance {
  partyId: string;
  partyName: string;
  totalBilled: number;
  totalPaid: number;
  netReceivable: number;
  advanceCredit: number;
}

/**
 * Computes net Receivable or Advance balance for a customer from opening balance + ledger entries.
 */
export function computeCustomerBalance(
  customer: Customer,
  entries: LedgerEntry[]
): PartyBalance {
  let totalBilled = Math.max(0, customer.openingReceivable);
  let totalPaid = 0;

  for (const e of entries) {
    if (e.partyId !== customer.id) continue;
    totalBilled += e.debit;
    // Cash/Bank return refunds are paid back immediately, so net Khata due stays unchanged
    if (e.entryType === 'Return' && e.method !== 'Ledger') continue;
    totalPaid += e.credit;
  }

  const net = totalBilled - totalPaid;
  return {
    partyId: customer.id,
    partyName: customer.name,
    totalBilled,
    totalPaid,
    netReceivable: net > 0 ? net : 0,
    advanceCredit: net < 0 ? Math.abs(net) : 0,
  };
}

export function computeDailyReceivables(
  entries: LedgerEntry[],
  date: string
): {
  totalCollectedToday: number;
  walkingCollectedToday: number;
  ledgerCollectedToday: number;
  billedToday: number;
} {
  let walkingCollectedToday = 0;
  let ledgerCollectedToday = 0;
  let billedToday = 0;

  for (const e of entries) {
    if (e.date !== date) continue;
    // Supplier payouts are money flowing OUT, never customer receivables/collections
    if (e.partyType === 'Supplier') continue;
    if (e.entryType === 'Bill') {
      billedToday += e.debit;
    }
    if (e.entryType === 'Return') continue;
    if (e.credit > 0) {
      if (e.partyType === 'Walking') {
        walkingCollectedToday += e.credit;
      } else {
        ledgerCollectedToday += e.credit;
      }
    }
  }

  return {
    totalCollectedToday: walkingCollectedToday + ledgerCollectedToday,
    walkingCollectedToday,
    ledgerCollectedToday,
    billedToday,
  };
}

export interface CashDrawerSummary {
  cashInDrawer: number;
  bankBalance: number;
  totalLiquid: number;
  cashInflows: number;
  bankInflows: number;
  cashExpenses: number;
  bankExpenses: number;
  supplierCashOutflows: number;
  supplierBankOutflows: number;
  customerCashOutflows: number;
  customerBankOutflows: number;
  totalExpenses: number;
}

export function computeCashDrawerSummary(
  openingCash: number,
  openingBank: number,
  entries: LedgerEntry[],
  expenses: ExpenseRecord[]
): CashDrawerSummary {
  let cashInflows = 0;
  let bankInflows = 0;
  let supplierCashOutflows = 0;
  let supplierBankOutflows = 0;
  let customerCashOutflows = 0;
  let customerBankOutflows = 0;

  for (const e of entries) {
    if (e.partyType === 'Supplier') {
      // Support both proper debit payouts and legacy payable-credit payout backups safely
      const outflow = e.debit > 0 ? e.debit : e.entryType === 'Payable' && e.credit > 0 ? e.credit : 0;
      if (outflow > 0) {
        if (e.method === 'Cash') supplierCashOutflows += outflow;
        if (e.method === 'Bank') supplierBankOutflows += outflow;
      }
      continue;
    }
    if ((e.entryType === 'Loan' || e.entryType === 'Cash Reversal') && e.debit > 0) {
      if (e.method === 'Cash') customerCashOutflows += e.debit;
      if (e.method === 'Bank') customerBankOutflows += e.debit;
      continue;
    }
    if (e.entryType === 'Return') {
      if (e.method === 'Cash') customerCashOutflows += e.credit;
      if (e.method === 'Bank') customerBankOutflows += e.credit;
      continue;
    }
    if (e.credit <= 0) continue;
    if (e.method === 'Cash') cashInflows += e.credit;
    if (e.method === 'Bank') bankInflows += e.credit;
  }

  let cashExpenses = 0;
  let bankExpenses = 0;
  for (const ex of expenses) {
    if (ex.method === 'Cash') cashExpenses += ex.amount;
    if (ex.method === 'Bank') bankExpenses += ex.amount;
  }

  const cashInDrawer =
    openingCash + cashInflows - cashExpenses - supplierCashOutflows - customerCashOutflows;
  const bankBalance =
    openingBank + bankInflows - bankExpenses - supplierBankOutflows - customerBankOutflows;

  return {
    cashInDrawer,
    bankBalance,
    totalLiquid: cashInDrawer + bankBalance,
    cashInflows,
    bankInflows,
    cashExpenses,
    bankExpenses,
    supplierCashOutflows,
    supplierBankOutflows,
    customerCashOutflows,
    customerBankOutflows,
    totalExpenses: cashExpenses + bankExpenses,
  };
}

export interface CashFlowTransaction {
  id: string;
  date: string;
  refLabel: string;
  partyOrTitle: string;
  typeLabel: string;
  method: 'Cash' | 'Bank';
  cashIn: number;
  cashOut: number;
  bankIn: number;
  bankOut: number;
  runningCash: number;
  runningBank: number;
}

/**
 * Computes every individual cash/bank transaction separately (bank-statement style, never summed per day).
 */
export function computeCashFlowTransactions(
  openingCash: number,
  openingBank: number,
  entries: readonly LedgerEntry[],
  expenses: readonly ExpenseRecord[]
): CashFlowTransaction[] {
  type RawTx = Omit<CashFlowTransaction, 'runningCash' | 'runningBank'> & { sortOrder: number };
  const raw: RawTx[] = [];

  for (const e of entries) {
    if (e.method !== 'Cash' && e.method !== 'Bank') continue;

    if (e.partyType === 'Supplier') {
      const outflow = e.debit > 0 ? e.debit : e.entryType === 'Payable' && e.credit > 0 ? e.credit : 0;
      if (outflow <= 0) continue;
      raw.push({
        id: e.id,
        date: e.date,
        refLabel: e.id.toUpperCase(),
        partyOrTitle: e.partyName,
        typeLabel: `Supplier Payout · ${e.note || e.entryType}`,
        method: e.method,
        cashIn: 0,
        cashOut: e.method === 'Cash' ? outflow : 0,
        bankIn: 0,
        bankOut: e.method === 'Bank' ? outflow : 0,
        sortOrder: 0,
      });
      continue;
    }

    if ((e.entryType === 'Loan' || e.entryType === 'Cash Reversal') && e.debit > 0) {
      raw.push({
        id: e.id,
        date: e.date,
        refLabel: e.id.toUpperCase(),
        partyOrTitle: e.partyName,
        typeLabel: `${e.entryType} · ${e.note || 'Party Adjustment'}`,
        method: e.method,
        cashIn: 0,
        cashOut: e.method === 'Cash' ? e.debit : 0,
        bankIn: 0,
        bankOut: e.method === 'Bank' ? e.debit : 0,
        sortOrder: 0,
      });
      continue;
    }

    if (e.entryType === 'Return') {
      if (e.credit > 0) {
        raw.push({
          id: e.id,
          date: e.date,
          refLabel: e.id.toUpperCase(),
          partyOrTitle: e.partyName,
          typeLabel: `Return Refund · ${e.note || 'Return Goods'}`,
          method: e.method,
          cashIn: 0,
          cashOut: e.method === 'Cash' ? e.credit : 0,
          bankIn: 0,
          bankOut: e.method === 'Bank' ? e.credit : 0,
          sortOrder: 0,
        });
      }
      continue;
    }

    if (e.credit > 0) {
      raw.push({
        id: e.id,
        date: e.date,
        refLabel: e.id.toUpperCase(),
        partyOrTitle: e.partyName,
        typeLabel: `${e.entryType} · ${e.note || 'Receipt'}`,
        method: e.method,
        cashIn: e.method === 'Cash' ? e.credit : 0,
        cashOut: 0,
        bankIn: e.method === 'Bank' ? e.credit : 0,
        bankOut: 0,
        sortOrder: 0,
      });
    }
  }

  for (const ex of expenses) {
    raw.push({
      id: ex.id,
      date: ex.date,
      refLabel: ex.id.toUpperCase(),
      partyOrTitle: ex.title,
      typeLabel: `Expense · ${ex.category}`,
      method: ex.method,
      cashIn: 0,
      cashOut: ex.method === 'Cash' ? ex.amount : 0,
      bankIn: 0,
      bankOut: ex.method === 'Bank' ? ex.amount : 0,
      sortOrder: 1,
    });
  }

  raw.sort((a, b) => a.date.localeCompare(b.date) || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

  let runningCash = openingCash;
  let runningBank = openingBank;

  return raw.map(({ sortOrder: _so, ...tx }) => {
    runningCash += tx.cashIn - tx.cashOut;
    runningBank += tx.bankIn - tx.bankOut;
    return {
      ...tx,
      runningCash,
      runningBank,
    };
  });
}

export interface PartyStatementRow {
  entry: LedgerEntry;
  refNo: string;
  voucherNo: string;
  runningBalance: number;
}

export interface PartyRunningStatement {
  openingBeforeRange: number;
  closingBalance: number;
  totalDebit: number;
  totalCredit: number;
  rows: PartyStatementRow[];
}

export function computePartyRunningStatement(
  customer: Customer,
  entries: readonly LedgerEntry[],
  options?: { startDate?: string; endDate?: string }
): PartyRunningStatement {
  const { startDate, endDate } = options ?? {};
  const partyEntries = entries
    .filter((e) => e.partyId === customer.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  let balance = Math.max(0, customer.openingReceivable);
  let openingBeforeRange = balance;
  let totalDebit = 0;
  let totalCredit = 0;
  const rows: PartyStatementRow[] = [];

  for (const e of partyEntries) {
    const isDirectCashBankReturn = e.entryType === 'Return' && e.method !== 'Ledger';
    const nextBal = isDirectCashBankReturn ? balance : balance + e.debit - e.credit;
    if (startDate && e.date < startDate) {
      balance = nextBal;
      openingBeforeRange = balance;
      continue;
    }
    if (endDate && e.date > endDate) {
      continue;
    }
    balance = nextBal;
    totalDebit += e.debit;
    if (!isDirectCashBankReturn) {
      totalCredit += e.credit;
    }
    const invMatch = e.note.match(/(INV-\d+)/i);
    rows.push({
      entry: e,
      refNo: isDirectCashBankReturn
        ? `${e.method} Return`
        : invMatch
        ? invMatch[1]
        : e.method,
      voucherNo: e.id.toUpperCase(),
      runningBalance: balance,
    });
  }

  return {
    openingBeforeRange,
    closingBalance: balance,
    totalDebit,
    totalCredit,
    rows,
  };
}

export interface SupplierBalance {
  totalBilled: number;
  totalPaid: number;
  netPayable: number;
}

/**
 * Computes net payable to a supplier from their master record + supplier ledger entries.
 * Credits (bills/opening) increase payable; Debits (payments) reduce payable.
 */
export function computeSupplierBalance(
  supplier: SupplierPayable,
  entries: readonly LedgerEntry[]
): SupplierBalance {
  const supEntries = entries.filter((e) => e.partyId === supplier.id && e.partyType === 'Supplier');
  if (supEntries.length === 0) {
    return {
      totalBilled: supplier.totalBilled,
      totalPaid: supplier.totalPaid,
      netPayable: Math.max(0, supplier.totalBilled - supplier.totalPaid),
    };
  }
  const hasOpeningOrBill = supEntries.some((e) => e.entryType === 'Bill' || e.entryType === 'Opening');
  const billedFromEntries = supEntries.reduce((s, e) => s + e.credit, 0);
  const paidFromEntries = supEntries.reduce((s, e) => s + e.debit, 0);
  const totalBilled = hasOpeningOrBill
    ? Math.max(supplier.totalBilled, billedFromEntries)
    : supplier.totalBilled + billedFromEntries;
  const totalPaid = Math.max(supplier.totalPaid, paidFromEntries);
  return {
    totalBilled,
    totalPaid,
    netPayable: Math.max(0, totalBilled - totalPaid),
  };
}

/**
 * Builds chronological Supplier Khata statement (Date | Details | Ref | Voucher | Debit (Paid) | Credit (Bill) | Balance Payable).
 */
export function computeSupplierRunningStatement(
  supplier: SupplierPayable,
  entries: readonly LedgerEntry[],
  options?: { startDate?: string; endDate?: string }
): PartyRunningStatement {
  const { startDate, endDate } = options ?? {};
  const supEntries = entries
    .filter((e) => e.partyId === supplier.id && e.partyType === 'Supplier')
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const billedInEntries = supEntries.reduce((s, e) => s + e.credit, 0);
  const unrecordedOpening = Math.max(0, supplier.totalBilled - billedInEntries);
  let balance = unrecordedOpening;
  let openingBeforeRange = balance;
  let totalDebit = 0;
  let totalCredit = 0;
  const rows: PartyStatementRow[] = [];

  for (const e of supEntries) {
    const nextBal = Math.max(0, balance + e.credit - e.debit);
    if (startDate && e.date < startDate) {
      balance = nextBal;
      openingBeforeRange = balance;
      continue;
    }
    if (endDate && e.date > endDate) {
      continue;
    }
    balance = nextBal;
    totalDebit += e.debit;
    totalCredit += e.credit;
    const refMatch = e.note.match(/(RCV-\d+|CH-[A-Z0-9-]+)/i);
    rows.push({
      entry: e,
      refNo: refMatch ? refMatch[1] : e.method,
      voucherNo: e.id.toUpperCase(),
      runningBalance: balance,
    });
  }

  return {
    openingBeforeRange,
    closingBalance: balance,
    totalDebit,
    totalCredit,
    rows,
  };
}

export interface CashFlowPoint {
  date: string;
  label: string;
  cashIn: number;
  cashOut: number;
  cashExpense: number;
  bankIn: number;
  bankOut: number;
  runningCash: number;
  runningBank: number;
}

/**
 * Computes real date-ordered daily Cash Inflow, Cash Outflow, Expenses & Bank Balance timeline.
 */
export function computeCashFlowTimeline(
  openingCash: number,
  openingBank: number,
  entries: readonly LedgerEntry[],
  expenses: readonly ExpenseRecord[]
): CashFlowPoint[] {
  const byDate = new Map<
    string,
    { cashIn: number; cashOut: number; cashExpense: number; bankIn: number; bankOut: number }
  >();

  const ensureDay = (date: string) => {
    let cur = byDate.get(date);
    if (!cur) {
      cur = { cashIn: 0, cashOut: 0, cashExpense: 0, bankIn: 0, bankOut: 0 };
      byDate.set(date, cur);
    }
    return cur;
  };

  for (const e of entries) {
    const day = ensureDay(e.date);
    if (e.partyType === 'Supplier') {
      const outflow = e.debit > 0 ? e.debit : e.entryType === 'Payable' && e.credit > 0 ? e.credit : 0;
      if (outflow > 0) {
        if (e.method === 'Cash') day.cashOut += outflow;
        if (e.method === 'Bank') day.bankOut += outflow;
      }
      continue;
    }
    if ((e.entryType === 'Loan' || e.entryType === 'Cash Reversal') && e.debit > 0) {
      if (e.method === 'Cash') day.cashOut += e.debit;
      if (e.method === 'Bank') day.bankOut += e.debit;
      continue;
    }
    if (e.entryType === 'Return') {
      if (e.method === 'Cash') day.cashOut += e.credit;
      if (e.method === 'Bank') day.bankOut += e.credit;
      continue;
    }
    if (e.credit > 0) {
      if (e.method === 'Cash') day.cashIn += e.credit;
      if (e.method === 'Bank') day.bankIn += e.credit;
    }
  }

  for (const ex of expenses) {
    const day = ensureDay(ex.date);
    if (ex.method === 'Cash') {
      day.cashExpense += ex.amount;
      day.cashOut += ex.amount;
    } else if (ex.method === 'Bank') {
      day.bankOut += ex.amount;
    }
  }

  const dates = [...byDate.keys()].sort();
  let runningCash = openingCash;
  let runningBank = openingBank;

  return dates.map((date) => {
    const d = byDate.get(date)!;
    runningCash += d.cashIn - d.cashOut;
    runningBank += d.bankIn - d.bankOut;
    return {
      date,
      label: date.slice(5),
      ...d,
      runningCash,
      runningBank,
    };
  });
}
