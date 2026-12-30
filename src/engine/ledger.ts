import {
  BankAccount,
  Customer,
  ExpenseRecord,
  LedgerEntry,
  SupplierPayable,
} from '../schemas/erpSchemas.js';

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
  let totalBilled = Math.max(0, Math.round(customer.openingReceivable));
  let totalPaid = 0;

  for (const e of entries) {
    if (e.partyId !== customer.id) continue;
    totalBilled += Math.round(e.debit);
    // Cash/Bank return refunds are paid back immediately, so net Khata due stays unchanged
    if (e.entryType === 'Return' && e.method !== 'Ledger') continue;
    totalPaid += Math.round(e.credit);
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
  openingCash: number;
  openingBank: number;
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
  cashReversals: number;
  cashLoansOut: number;
  cashReturnRefunds: number;
  totalCashOutflows: number;
  totalBankOutflows: number;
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
  let cashReversals = 0;
  let cashLoansOut = 0;
  let cashReturnRefunds = 0;

  for (const e of entries) {
    if (e.partyType === 'Supplier') {
      const outflow = e.debit > 0 ? e.debit : e.entryType === 'Payable' && e.credit > 0 ? e.credit : 0;
      if (outflow > 0) {
        if (e.method === 'Cash') supplierCashOutflows += Math.round(outflow);
        if (e.method === 'Bank') supplierBankOutflows += Math.round(outflow);
      }
      continue;
    }
    if ((e.entryType === 'Loan' || e.entryType === 'Cash Reversal' || e.entryType === 'Reversal') && e.debit > 0) {
      const amt = Math.round(e.debit);
      if (e.method === 'Cash') {
        customerCashOutflows += amt;
        if (e.entryType === 'Loan') cashLoansOut += amt;
        else cashReversals += amt;
      }
      if (e.method === 'Bank') customerBankOutflows += amt;
      continue;
    }
    if (e.entryType === 'Return') {
      const amt = Math.round(e.credit);
      if (e.method === 'Cash') {
        customerCashOutflows += amt;
        cashReturnRefunds += amt;
      }
      if (e.method === 'Bank') customerBankOutflows += amt;
      continue;
    }
    if (e.credit <= 0) continue;
    if (e.method === 'Cash') cashInflows += Math.round(e.credit);
    if (e.method === 'Bank') bankInflows += Math.round(e.credit);
  }

  let cashExpenses = 0;
  let bankExpenses = 0;
  for (const ex of expenses) {
    if (ex.status === 'void') continue;
    if (ex.method === 'Cash') cashExpenses += Math.round(ex.amount);
    if (ex.method === 'Bank') bankExpenses += Math.round(ex.amount);
  }

  const totalCashOutflows = cashExpenses + supplierCashOutflows + customerCashOutflows;
  const totalBankOutflows = bankExpenses + supplierBankOutflows + customerBankOutflows;
  const cashInDrawer = Math.round(openingCash) + cashInflows - totalCashOutflows;
  const bankBalance = Math.round(openingBank) + bankInflows - totalBankOutflows;

  return {
    openingCash: Math.round(openingCash),
    openingBank: Math.round(openingBank),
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
    cashReversals,
    cashLoansOut,
    cashReturnRefunds,
    totalCashOutflows,
    totalBankOutflows,
    totalExpenses: cashExpenses + bankExpenses,
  };
}

export interface BankAccountSummary {
  account: BankAccount;
  inflows: number;
  outflows: number;
  balance: number;
}

export function computeBankAccountBalances(
  accounts: readonly BankAccount[],
  entries: readonly LedgerEntry[],
  expenses: readonly ExpenseRecord[]
): BankAccountSummary[] {
  const defaultId = accounts[0]?.id;
  return accounts.map((account) => {
    let inflows = 0;
    let outflows = 0;
    for (const e of entries) {
      if (e.method !== 'Bank') continue;
      const targetId = e.bankAccountId || defaultId;
      if (targetId !== account.id) continue;
      if (e.partyType === 'Supplier') {
        const out = e.debit > 0 ? e.debit : e.entryType === 'Payable' && e.credit > 0 ? e.credit : 0;
        outflows += Math.round(out);
      } else if (
        (e.entryType === 'Loan' || e.entryType === 'Cash Reversal' || e.entryType === 'Reversal') &&
        e.debit > 0
      ) {
        outflows += Math.round(e.debit);
      } else if (e.entryType === 'Return' && e.credit > 0) {
        outflows += Math.round(e.credit);
      } else if (e.credit > 0) {
        inflows += Math.round(e.credit);
      }
    }
    for (const ex of expenses) {
      if (ex.status === 'void' || ex.method !== 'Bank') continue;
      const targetId = ex.bankAccountId || defaultId;
      if (targetId !== account.id) continue;
      outflows += Math.round(ex.amount);
    }
    const opening = Math.round(account.openingBalance);
    return {
      account,
      inflows,
      outflows,
      balance: opening + inflows - outflows,
    };
  });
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

    if ((e.entryType === 'Loan' || e.entryType === 'Cash Reversal' || e.entryType === 'Reversal') && e.debit > 0) {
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
    if (ex.status === 'void') continue;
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
  const paidInEntries = supEntries.reduce((s, e) => s + e.debit, 0);
  const unrecordedBilled = Math.max(0, supplier.totalBilled - billedInEntries);
  const unrecordedPaid = Math.max(0, supplier.totalPaid - paidInEntries);

  const syntheticEntries: LedgerEntry[] = [];
  if (unrecordedBilled > 0) {
    syntheticEntries.push({
      id: `${supplier.id}-op-bill`,
      date: '2026-11-01',
      partyId: supplier.id,
      partyName: supplier.vendorName,
      partyType: 'Supplier',
      entryType: 'Opening',
      method: 'Ledger',
      debit: 0,
      credit: unrecordedBilled,
      note: 'Opening billed balance',
    });
  }
  if (unrecordedPaid > 0) {
    syntheticEntries.push({
      id: `${supplier.id}-op-paid`,
      date: '2026-11-01',
      partyId: supplier.id,
      partyName: supplier.vendorName,
      partyType: 'Supplier',
      entryType: 'Payment',
      method: 'Ledger',
      debit: unrecordedPaid,
      credit: 0,
      note: 'Opening paid balance',
    });
  }

  const combined = [...syntheticEntries, ...supEntries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)
  );

  let balance = 0;
  let openingBeforeRange = 0;
  let totalDebit = 0;
  let totalCredit = 0;
  const rows: PartyStatementRow[] = [];

  for (const e of combined) {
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
      refNo: refMatch ? refMatch[1] : e.entryType === 'Opening' ? 'OPENING' : e.method,
      voucherNo: e.entryType === 'Opening' ? 'OPEN' : e.id.toUpperCase(),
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
    if ((e.entryType === 'Loan' || e.entryType === 'Cash Reversal' || e.entryType === 'Reversal') && e.debit > 0) {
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
    if (ex.status === 'void') continue;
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
