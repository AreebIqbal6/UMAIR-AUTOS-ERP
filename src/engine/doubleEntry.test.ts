import { describe, expect, it } from 'vitest';
import {
  buildDoubleEntryJournals,
  buildDoubleEntryTrialBalance,
  isDateLocked,
} from './doubleEntry';
import type { ExpenseRecord, Invoice, LedgerEntry, Product } from '../schemas/erpSchemas';

const sampleProducts: Product[] = [
  {
    id: 'p1',
    sku: 'KI-2625',
    brand: 'King',
    name: '26*25 5r',
    category: 'Radiator',
    size: '26*25',
    unitMode: 'pc',
    avgCost: 15000,
    sellPrice: 22000,
    kgPerPc: 5,
    reorderPoint: 3,
    stockByGodam: { '1FA': 10, BSM: 5 },
    batches: [],
  },
];

const sampleInvoices: Invoice[] = [
  {
    id: 'INV-1001',
    date: '2026-12-01',
    customerId: 'c1',
    customerName: 'Al-Madina Autos',
    isWalking: false,
    status: 'posted',
    paymentMethod: 'Credit',
    paidAmount: 20000,
    subtotal: 44000,
    totalProfit: 14000,
    lines: [
      {
        productId: 'p1',
        productName: '26*25 5r',
        brand: 'King',
        size: '26*25',
        godam: '1FA',
        unitMode: 'pc',
        qty: 2,
        weightKg: 10,
        sellRate: 22000,
        avgCostSnapshot: 15000,
        lineTotal: 44000,
        lineProfit: 14000,
      },
    ],
  },
  {
    id: 'INV-1002',
    date: '2026-12-02',
    customerId: 'c1',
    customerName: 'Al-Madina Autos',
    isWalking: false,
    status: 'void',
    paymentMethod: 'Cash',
    paidAmount: 22000,
    subtotal: 22000,
    totalProfit: 7000,
    lines: [],
  },
  {
    id: 'INV-1003',
    date: '2026-12-03',
    customerId: 'c1',
    customerName: 'Al-Madina Autos',
    isWalking: false,
    status: 'draft',
    paymentMethod: 'Cash',
    paidAmount: 0,
    subtotal: 22000,
    totalProfit: 7000,
    lines: [],
  },
];

const sampleLedgers: LedgerEntry[] = [
  {
    id: 'ld-open',
    date: '2026-11-01',
    partyId: 'c1',
    partyName: 'Al-Madina Autos',
    partyType: 'Customer',
    entryType: 'Opening',
    method: 'Ledger',
    debit: 30000,
    credit: 0,
    note: 'Opening balance',
  },
  {
    id: 'ld-pay-1',
    date: '2026-12-01',
    partyId: 'c1',
    partyName: 'Al-Madina Autos',
    partyType: 'Customer',
    entryType: 'Payment',
    method: 'Cash',
    debit: 0,
    credit: 20000,
    note: 'Partial payment against INV-1001',
  },
  {
    id: 'ld-ret-1',
    date: '2026-12-04',
    partyId: 'c1',
    partyName: 'Al-Madina Autos',
    partyType: 'Customer',
    entryType: 'Return',
    method: 'Ledger',
    debit: 0,
    credit: 5000,
    note: 'Leak return credit',
  },
  {
    id: 'ld-spay-1',
    date: '2026-12-05',
    partyId: 'sup1',
    partyName: 'Ravi Core Factory',
    partyType: 'Supplier',
    entryType: 'Payment',
    method: 'Bank',
    debit: 0,
    credit: 25000,
    note: 'Bank settlement',
  },
];

const sampleExpenses: ExpenseRecord[] = [
  {
    id: 'EXP-1',
    date: '2026-12-02',
    title: 'Shop Electricity',
    category: 'Electricity & Fuel',
    amount: 8500,
    method: 'Cash',
    paymentLabel: 'Cash',
    status: 'posted',
  },
  {
    id: 'EXP-2',
    date: '2026-12-03',
    title: 'Voided Duplicate',
    category: 'Electricity & Fuel',
    amount: 5000,
    method: 'Bank',
    paymentLabel: 'Bank Transfer',
    status: 'void',
  },
];

describe('double-entry general ledger & trial balance', () => {
  it('guarantees Dr === Cr on every journal entry and excludes void/draft records', () => {
    const journals = buildDoubleEntryJournals({
      openingCash: 100000,
      openingBank: 250000,
      openingPayable: 50000,
      startDate: '2026-11-01',
      products: sampleProducts,
      invoices: sampleInvoices,
      ledgerEntries: sampleLedgers,
      expenses: sampleExpenses,
    });

    expect(journals.some((j) => j.refId === 'INV-1001')).toBe(true);
    expect(journals.some((j) => j.refId === 'INV-1002')).toBe(false);
    expect(journals.some((j) => j.refId === 'INV-1003')).toBe(false);
    expect(journals.some((j) => j.refId === 'EXP-1')).toBe(true);
    expect(journals.some((j) => j.refId === 'EXP-2')).toBe(false);

    for (const je of journals) {
      expect(je.totalDebit).toBe(je.totalCredit);
      expect(je.totalDebit).toBeGreaterThan(0);
    }
  });

  it('produces a perfectly balanced Trial Balance with exact account movements', () => {
    const tb = buildDoubleEntryTrialBalance({
      openingCash: 100000,
      openingBank: 250000,
      openingPayable: 50000,
      startDate: '2026-11-01',
      products: sampleProducts,
      invoices: sampleInvoices,
      ledgerEntries: sampleLedgers,
      expenses: sampleExpenses,
    });

    expect(tb.isBalanced).toBe(true);
    expect(tb.imbalance).toBe(0);
    expect(tb.totalDebits).toBe(tb.totalCredits);

    const cashRow = tb.rows.find((r) => r.accountCode === '1000')!;
    // Opening 100k + Payment 20k - Cash Expense 8.5k = 111,500
    expect(cashRow.netBalance).toBe(111500);

    const bankRow = tb.rows.find((r) => r.accountCode === '1010')!;
    // Opening 250k - Supplier Bank Payment 25k = 225,000
    expect(bankRow.netBalance).toBe(225000);

    const salesRow = tb.rows.find((r) => r.accountCode === '4000')!;
    expect(salesRow.netBalance).toBe(44000);

    const expRow = tb.rows.find((r) => r.accountCode === '5100')!;
    expect(expRow.netBalance).toBe(8500);
  });

  it('journals Cash Reversal and Loan entries while staying perfectly balanced', () => {
    const withAdjustments: LedgerEntry[] = [
      ...sampleLedgers,
      {
        id: 'ld-rev-1',
        date: '2026-12-05',
        partyId: 'c1',
        partyName: 'Al-Madina Autos',
        partyType: 'Customer',
        entryType: 'Cash Reversal',
        method: 'Cash',
        debit: 5000,
        credit: 0,
        note: 'Cash reversal',
      },
      {
        id: 'ld-loan-1',
        date: '2026-12-06',
        partyId: 'c1',
        partyName: 'Al-Madina Autos',
        partyType: 'Customer',
        entryType: 'Loan',
        method: 'Bank',
        debit: 10000,
        credit: 0,
        note: 'Short loan',
      },
    ];
    const tb = buildDoubleEntryTrialBalance({
      openingCash: 100000,
      openingBank: 250000,
      openingPayable: 50000,
      startDate: '2026-11-01',
      products: sampleProducts,
      invoices: sampleInvoices,
      ledgerEntries: withAdjustments,
      expenses: sampleExpenses,
    });
    expect(tb.isBalanced).toBe(true);
    expect(tb.imbalance).toBe(0);
    // Cash: 111,500 - 5,000 reversal = 106,500
    expect(tb.rows.find((r) => r.accountCode === '1000')!.netBalance).toBe(106500);
    // Bank: 225,000 - 10,000 loan = 215,000
    expect(tb.rows.find((r) => r.accountCode === '1010')!.netBalance).toBe(215000);
  });

  it('enforces fiscal period lock boundaries accurately', () => {
    expect(isDateLocked('2026-11-30', '2026-11-30')).toBe(true);
    expect(isDateLocked('2026-11-15', '2026-11-30')).toBe(true);
    expect(isDateLocked('2026-12-01', '2026-11-30')).toBe(false);
    expect(isDateLocked('2026-11-15', null)).toBe(false);
    expect(isDateLocked('invalid', '2026-11-30')).toBe(false);
  });
});
