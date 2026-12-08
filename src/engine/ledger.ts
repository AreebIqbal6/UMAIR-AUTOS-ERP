import { Customer, ExpenseRecord, LedgerEntry } from '../schemas/erpSchemas';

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

  const cashInDrawer = openingCash + cashInflows - cashExpenses - supplierCashOutflows;
  const bankBalance = openingBank + bankInflows - bankExpenses - supplierBankOutflows;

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
    totalExpenses: cashExpenses + bankExpenses,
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
