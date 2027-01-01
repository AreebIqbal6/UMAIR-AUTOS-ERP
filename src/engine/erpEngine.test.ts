import { describe, expect, it } from 'vitest';
import { computeLineAmounts, computeWeightedAverageCost } from './costing';
import {
  checkGodamStockAvailability,
  filterProducts,
  getCustomerLastRate,
  getStockValuation,
  getTotalStock,
  matchesProductQuery,
  pickBestGodam,
  planGodamFulfillment,
} from './inventory';
import {
  CATALOG_EXPECTED_TOTALS,
  generateSmartSku,
  getBrandInitialCode,
  INITIAL_WAREHOUSES,
} from '../data/inventoryCatalog';
import {
  computeCashDrawerSummary,
  computeCashFlowTimeline,
  computeCashFlowTransactions,
  computeCustomerBalance,
  computeDailyReceivables,
  computePartyRunningStatement,
  computeSupplierBalance,
  computeSupplierRunningStatement,
} from './ledger';
import {
  computeBrandProfitAnalysis,
  computeCustomerProfitAnalysis,
  computeInvoiceAgingSummary,
  computeMonthlySummary,
  computePeriodProfitSeries,
  computeProductForecasting,
  computeProfitAndLossStatement,
  computeReceivablesHealth,
} from './analytics';
import {
  BrandMeta,
  canApproveDevices,
  canEditRecords,
  canSeeModule,
  canSeeProfit,
  CreateInvoiceSchema,
  Customer,
  DecideDeviceSchema,
  defaultHomeForRole,
  ExpenseRecord,
  Invoice,
  isMainAdmin,
  isRouteAllowedForRole,
  LedgerEntry,
  OpeningBalanceSchema,
  OpeningStockUpdateSchema,
  OPERATOR_ROLES,
  ProcessReturnSchema,
  Product,
  PROFILE_CLOUD_EMAILS,
  SupplierPaymentSchema,
  TransferStockSchema,
  UpdateProfilePermissionsSchema,
} from '../schemas/erpSchemas';
import {
  buildWhatsAppUrl,
  formatPhoneNumberForWhatsApp,
  generateDailyOwnerDigestText,
  generateInvoiceWhatsAppText,
  generatePickingSlipText,
  generateWarehouseStockWhatsAppText,
} from '../utils/whatsapp';
import {
  buildPriceListCsvTemplate,
  hasZipMagicBytes,
  MAX_PRICE_FILE_BYTES,
  matchPriceListRows,
  parseCsvPriceList,
  parsePriceListFile,
} from '../utils/priceListImport';
import { ERP_VAULT_STORAGE_KEY, idbGet, idbSet } from '../utils/idbStorage';
import {
  clearSyncQueue,
  enqueueSyncMutation,
  flushSyncQueue,
  getPendingSyncQueue,
  KIND_ENDPOINT_MAP,
} from '../utils/safeSync';
import { resetBootstrapEtagCache } from '../lib/apiClient';
import { amountToWordsPkr, formatAmountInWordsReadable } from '../utils/currency';
import { generateInvoiceSql, getBackupSnapshots, parseFullErpJsonBackup, recordRollingSnapshot } from '../utils/autoBackup';
import { getKarachiTodayIso } from '../utils/date';
import { escapeCsvField, sanitizeSpreadsheetCell } from '../utils/exportSafe';
import {
  buildInvoicePdfBytes,
  buildPartyLedgerPdfBytes,
  buildProfitReportPdfBytes,
  buildReceivingBatchPdfBytes,
} from '../utils/exportPdf';
import { buildSingleInvoiceExcelBytes } from '../utils/exportExcel';
import fs from 'node:fs';
import path from 'node:path';
import {
  findRestrictedSlashMatch,
  getSlashCommandsForRole,
  resolveRoleRoute,
} from '../utils/rbacRoutes';
import {
  buildEscPosReceiptLines,
  isPrivateLanIpv4,
  saveLanPrinterConfig,
} from '../utils/thermalPrint';
import { compareVersions, CURRENT_APP_VERSION, isVersionOutdated } from '../utils/versionEnforcer';
import { useErpStore } from '../store/useErpStore';
import { fmtNum, formatPkr, formatRowsLabel, formatVoucherId, pluralize } from '../utils/format';
import { erpApp, isTrustedRequestOrigin } from '../server/app';
import { resolveDatabaseUrl } from '../db';

const sampleProduct: Product = {
  id: 'p-king-4r',
  sku: 'KNG-26-4R',
  brand: 'King',
  name: '26" 2x25 4 Row Radiator',
  category: 'Radiator',
  size: '26" 2x25',
  rows: '4 Row',
  unitMode: 'pc',
  avgCost: 51111,
  sellPrice: 53000,
  kgPerPc: 14,
  reorderPoint: 5,
  stockByGodam: { G1: 3, G2: 3, G3: 11, G4: 1, G5: 0 },
  batches: [],
};

const sampleTank: Product = {
  id: 'p-tank-50',
  sku: 'TNK-50-KG',
  brand: 'Force',
  name: 'Heavy Brass Radiator Tank',
  category: 'Tank',
  size: '50-500kg',
  unitMode: 'kg',
  avgCost: 2200,
  sellPrice: 2600,
  kgPerPc: 10,
  reorderPoint: 10,
  stockByGodam: { G1: 20, G2: 10, G3: 0, G4: 0, G5: 0 },
  batches: [],
};

describe('Costing & Weighted Average Engine', () => {
  it('computes exact moving weighted average cost per handwritten spec', () => {
    // 8 units @ 50,000 = 400,000 + 10 units @ 52,000 = 520,000 => 920,000 / 18 = 51,111
    const avg = computeWeightedAverageCost(8, 50000, 10, 52000);
    expect(avg).toBe(51111);
  });

  it('handles zero existing stock safely without division by zero', () => {
    expect(computeWeightedAverageCost(0, 0, 5, 48000)).toBe(48000);
    expect(computeWeightedAverageCost(0, 0, 0, 0)).toBe(0);
  });

  it('calculates per-piece and per-kg line totals and profit', () => {
    const pcRes = computeLineAmounts({
      unitMode: 'pc',
      qty: 2,
      weightKg: 0,
      sellRate: 53000,
      avgCost: 50000,
    });
    expect(pcRes.lineTotal).toBe(106000);
    expect(pcRes.lineProfit).toBe(6000);

    const kgRes = computeLineAmounts({
      unitMode: 'kg',
      qty: 5,
      weightKg: 50,
      sellRate: 2600,
      avgCost: 2200,
    });
    expect(kgRes.billableUnits).toBe(50);
    expect(kgRes.lineTotal).toBe(130000);
    expect(kgRes.lineProfit).toBe(20000);
  });
});

describe('Multi-Godam Inventory & Fallback Fulfillment', () => {
  it('sums stock across G1-G5 and evaluates total valuation', () => {
    expect(getTotalStock(sampleProduct)).toBe(18);
    const val = getStockValuation([sampleProduct, sampleTank]);
    expect(val.totalUnits).toBe(48);
    expect(val.totalAmount).toBe(18 * 51111 + 30 * 10 * 2200);
  });

  it('plans automatic multi-godam fallback when preferred godam is short', () => {
    const plan = planGodamFulfillment(sampleProduct, 'G1', 5);
    expect(plan.canFulfill).toBe(true);
    expect(plan.requiresFallback).toBe(true);
    expect(plan.slices).toEqual([
      { godam: 'G1', qty: 3 },
      { godam: 'G2', qty: 2 },
    ]);
  });

  it('detects shortfall cleanly when total factory stock is insufficient', () => {
    const plan = planGodamFulfillment(sampleProduct, 'G1', 25);
    expect(plan.canFulfill).toBe(false);
    expect(plan.shortfall).toBe(7);
  });

  it('filters products by brand, size, category, and godam', () => {
    const res = filterProducts([sampleProduct, sampleTank], {
      brand: 'King',
      category: 'Radiator',
      godam: 'G3',
    });
    expect(res).toHaveLength(1);
    expect(res[0].id).toBe('p-king-4r');
  });
});

describe('Ledger, Daily Receivables & Cash Drawer', () => {
  const customer: Customer = {
    id: 'c-plaza',
    name: 'Plaza Auto Cooling',
    city: 'Karachi',
    isWalking: false,
    openingReceivable: 0,
  };

  const entries: LedgerEntry[] = [
    {
      id: 'l1',
      date: '2026-11-28',
      partyId: 'c-plaza',
      partyName: 'Plaza Auto Cooling',
      partyType: 'Customer',
      entryType: 'Bill',
      method: 'Ledger',
      debit: 500000,
      credit: 0,
      note: 'INV-101',
    },
    {
      id: 'l2',
      date: '2026-11-29',
      partyId: 'c-plaza',
      partyName: 'Plaza Auto Cooling',
      partyType: 'Customer',
      entryType: 'Payment',
      method: 'Cash',
      debit: 0,
      credit: 120000,
      note: 'Cash installment 1',
    },
    {
      id: 'l3',
      date: '2026-11-29',
      partyId: 'c-plaza',
      partyName: 'Plaza Auto Cooling',
      partyType: 'Customer',
      entryType: 'Payment',
      method: 'Bank',
      debit: 0,
      credit: 80000,
      note: 'Bank transfer 2',
    },
    {
      id: 'l4',
      date: '2026-11-29',
      partyId: 'c-plaza',
      partyName: 'Plaza Auto Cooling',
      partyType: 'Customer',
      entryType: 'Payment',
      method: 'Cash',
      debit: 0,
      credit: 50000,
      note: 'Cash installment 3',
    },
    {
      id: 'l5',
      date: '2026-11-29',
      partyId: 'c-walk',
      partyName: 'Walking Customer',
      partyType: 'Walking',
      entryType: 'Payment',
      method: 'Cash',
      debit: 0,
      credit: 100000,
      note: 'Counter cash',
    },
  ];

  const expenses: ExpenseRecord[] = [
    {
      id: 'e1',
      date: '2026-11-29',
      title: 'Brazing Gas & Flux',
      category: 'Materials & Consumables',
      amount: 15000,
      method: 'Cash',
    },
  ];

  it('tracks exact Plaza Auto Cooling (Karachi) ledger balance (5 lac - 2.5 lac = 2.5 lac)', () => {
    const bal = computeCustomerBalance(customer, entries);
    expect(bal.totalBilled).toBe(500000);
    expect(bal.totalPaid).toBe(250000);
    expect(bal.netReceivable).toBe(250000);
    expect(bal.advanceCredit).toBe(0);
  });

  it('separates daily walking vs ledger collections and updates cash drawer', () => {
    const daily = computeDailyReceivables(entries, '2026-11-29');
    expect(daily.walkingCollectedToday).toBe(100000);
    expect(daily.ledgerCollectedToday).toBe(250000);
    expect(daily.totalCollectedToday).toBe(350000);

    const drawer = computeCashDrawerSummary(50000, 100000, entries, expenses);
    expect(drawer.cashInDrawer).toBe(50000 + 120000 + 50000 + 100000 - 15000);
    expect(drawer.bankBalance).toBe(100000 + 80000);
  });
});

describe('Analytics, Forecasting & Security Schema Validation', () => {
  const invoices: Invoice[] = [
    {
      id: 'INV-1',
      date: '2026-11-28',
      customerId: 'c-plaza',
      customerName: 'Plaza Auto Cooling',
      isWalking: false,
      paymentMethod: 'Credit',
      paidAmount: 250000,
      subtotal: 500000,
      totalProfit: 45000,
      lines: [
        {
          productId: 'p-king-4r',
          productName: '26" 2x25 4 Row Radiator',
          brand: 'King',
          size: '26" 2x25',
          godam: 'G1',
          unitMode: 'pc',
          qty: 10,
          weightKg: 0,
          sellRate: 50000,
          avgCostSnapshot: 45500,
          lineTotal: 500000,
          lineProfit: 45000,
        },
      ],
    },
  ];

  it('computes customer-wise profit, hot product forecast, and monthly summary', () => {
    const custProfits = computeCustomerProfitAnalysis(invoices, '2026-11');
    expect(custProfits[0].profit).toBe(45000);
    expect(custProfits[0].marginPct).toBe(9.0);

    const forecast = computeProductForecasting(invoices, [sampleProduct], {
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    expect(forecast[0].unitsSold).toBe(10);

    const summary = computeMonthlySummary({
      invoices,
      products: [sampleProduct],
      customers: [{ id: 'c-plaza', name: 'Plaza Auto Cooling', city: 'Karachi', isWalking: false, openingReceivable: 0 }],
      ledgerEntries: [],
      expenses: [{ id: 'x1', date: '2026-11-28', title: 'Labor', category: 'Factory Labor', amount: 12000, method: 'Cash' }],
      openingPayable: 25000,
      monthPrefix: '2026-11',
    });
    expect(summary.netProfit).toBe(33000);
    expect(summary.totalPayables).toBe(25000);
  });

  it('rejects invalid transfer inputs via Zod validation (negative test)', () => {
    const sameGodam = TransferStockSchema.safeParse({
      productId: 'p-king-4r',
      fromGodam: 'G1',
      toGodam: 'G1',
      qty: 5,
    });
    expect(sameGodam.success).toBe(false);

    const negQty = TransferStockSchema.safeParse({
      productId: 'p-king-4r',
      fromGodam: 'G1',
      toGodam: 'G2',
      qty: -3,
    });
    expect(negQty.success).toBe(false);
  });

  it('formats Pakistani phone numbers and phone-less Umair Autos WhatsApp URLs cleanly', async () => {
    expect(formatPhoneNumberForWhatsApp('0333-3018956')).toBe('923333018956');
    expect(formatPhoneNumberForWhatsApp('3343978359')).toBe('923343978359');

    const msg = generateInvoiceWhatsAppText(invoices[0]);
    expect(msg).toContain('UMAIR AUTOS');
    expect(msg).toContain('INV-1');
    expect(msg).not.toContain('[G1]');

    const url = buildWhatsAppUrl(msg);
    expect(url.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    expect(url).not.toContain('phone=');

    await idbSet('test_erp_key', { count: 42 });
    const loaded = await idbGet('test_erp_key', { count: 0 });
    expect(loaded.count).toBe(42);
  });

  it('queues offline mutations cleanly and supports product creation, shift Z-report & supplier settlement', async () => {
    await clearSyncQueue();
    const qLen = await enqueueSyncMutation('INVOICE', 'INV-TEST', { subtotal: 1000 });
    expect(qLen).toBe(1);
    const queue = await getPendingSyncQueue();
    expect(queue[0].summary).toBe('INV-TEST');
    await clearSyncQueue();

    const store = useErpStore.getState();
    store.setOperatorRole('admin1');
    const addRes = store.addProduct({
      sku: 'MX-COIL-99',
      brand: 'Maxim',
      name: 'Copper Finned Condenser Coil',
      category: 'Condenser Coil',
      size: '30x30',
      unitMode: 'pc',
      avgCost: 34000,
      sellPrice: 42000,
      kgPerPc: 18,
      reorderPoint: 4,
      initialGodam: 'G3',
      initialQty: 6,
    });
    expect(addRes.ok).toBe(true);

    const supRes = store.recordSupplierPayment({
      supplierId: 'sup-brass',
      amount: 15000,
      method: 'Bank',
      date: '2026-11-30',
      note: 'IBFT #442',
    });
    expect(supRes.ok).toBe(true);

    const shiftRes = store.recordShiftClosing({
      operatorName: 'Counter Lead',
      countedCash: 378000,
      date: '2026-11-30',
      note: 'Shift close test',
    });
    expect(shiftRes.ok).toBe(true);

    expect(amountToWordsPkr(500000)).toContain('FIVE HUNDRED THOUSAND RUPEES ONLY');

    const sql = generateInvoiceSql(invoices[0]);
    expect(sql).toContain('INSERT INTO public.invoices');
    expect(sql).toContain('INV-1');

    await recordRollingSnapshot({
      reason: 'Unit Test Snapshot',
      invoiceCount: 1,
      ledgerCount: 2,
      productCount: 10,
      totalValuation: 500000,
      latestInvoice: invoices[0],
    });
    const snaps = await getBackupSnapshots();
    expect(snaps[0].reason).toBe('Unit Test Snapshot');

    expect(compareVersions('1.0.0', '1.0.1')).toBe(-1);
    expect(isVersionOutdated('1.0.0', '1.1.0')).toBe(true);
    expect(isVersionOutdated('1.1.0', '1.1.0')).toBe(false);
  });

  it('computes Invelo Receivables Health & Aging summary accurately from live khata state', () => {
    const customers: Customer[] = [
      { id: 'c-plaza', name: 'Plaza Auto Cooling', city: 'Karachi', isWalking: false, openingReceivable: 0 },
    ];
    const ledgerEntries: LedgerEntry[] = [
      {
        id: 'l-b1',
        date: '2026-11-28',
        partyId: 'c-plaza',
        partyName: 'Plaza Auto Cooling',
        partyType: 'Customer',
        entryType: 'Bill',
        method: 'Ledger',
        debit: 500000,
        credit: 0,
        note: 'INV-1',
      },
      {
        id: 'l-p1',
        date: '2026-11-29',
        partyId: 'c-plaza',
        partyName: 'Plaza Auto Cooling',
        partyType: 'Customer',
        entryType: 'Payment',
        method: 'Cash',
        debit: 0,
        credit: 250000,
        note: 'Partial settlement',
      },
    ];

    const aging = computeInvoiceAgingSummary({
      invoices,
      customers,
      ledgerEntries,
      referenceDate: '2026-12-01',
    });
    expect(aging.totalUnpaid).toBe(250000);
    expect(aging.overdueCount).toBe(1);
    expect(aging.invoiceStatuses['INV-1'].status).toBe('overdue');

    const health = computeReceivablesHealth({
      invoices,
      customers,
      ledgerEntries,
      referenceDate: '2026-12-01',
    });
    expect(health.collectionRatePct).toBe(50);
    expect(health.score).toBeGreaterThanOrEqual(25);
    expect(health.score).toBeLessThanOrEqual(99);
  });

  it('executes and cleanly rolls back owner approvals (decideApproval + undoApprovalDecision)', () => {
    const store = useErpStore.getState();
    store.setOperatorRole('admin1');
    store.resetDemoData();
    expect(useErpStore.getState().approvals).toHaveLength(0);
    useErpStore.setState({
      approvals: [
        {
          id: 'apr-2',
          refCode: 'EXP-9001',
          type: 'Expense',
          title: 'Godown Freight Petty Cash',
          numericAmount: 3500,
          amountLabel: 'Rs 3,500',
          targetPartyOrGodam: 'Cash Drawer',
          reason: 'Loader cartage',
          requestedBy: 'Saad',
          requesterRole: 'admin_2',
          requestedAtLabel: 'Today',
          createdDate: '2026-12-16',
          status: 'pending',
          expenseCategory: 'Freight & Cartage',
        },
      ],
    });
    const initialExpensesCount = useErpStore.getState().expenses.length;

    const approveRes = useErpStore.getState().decideApproval('apr-2', 'approved');
    expect(approveRes.ok).toBe(true);
    expect(useErpStore.getState().expenses.length).toBe(initialExpensesCount + 1);
    expect(useErpStore.getState().approvals.find((a) => a.id === 'apr-2')?.status).toBe('approved');

    const undoRes = useErpStore.getState().undoApprovalDecision('apr-2');
    expect(undoRes.ok).toBe(true);
    expect(useErpStore.getState().expenses.length).toBe(initialExpensesCount);
    expect(useErpStore.getState().approvals.find((a) => a.id === 'apr-2')?.status).toBe('pending');
  });

  it('strictly blocks insufficient single-godam stock, honors Credit dueDate, and emits device activity alerts', () => {
    const avail = checkGodamStockAvailability(sampleProduct, 'G1', 5);
    expect(avail.canFulfillFromSelected).toBe(false);
    expect(avail.availableInSelected).toBe(3);
    expect(avail.shortfall).toBe(2);
    expect(avail.alternateGodams[0].godam).toBe('G3');

    const store = useErpStore.getState();
    store.setOperatorRole('admin1');
    store.resetDemoData();
    store.setDeviceName('Godam Counter Tablet');

    const targetSku = useErpStore
      .getState()
      .products.find((p) => Object.values(p.stockByGodam).some((q) => q >= 2))!;
    const activeGodam = pickBestGodam(targetSku, useErpStore.getState().warehouses);
    const g1Qty = targetSku.stockByGodam[activeGodam];
    const customer = useErpStore.getState().customers.find((c) => !c.isWalking)!;

    // Request more than activeGodam has -> must return strict error and offer alternate Warehouse
    const blocked = useErpStore.getState().createInvoice({
      customerId: customer.id,
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: '2026-12-01',
      dueDate: '2026-12-10',
      lines: [
        {
          productId: targetSku.id,
          godam: activeGodam,
          unitMode: targetSku.unitMode,
          qty: g1Qty + 1,
          weightKg: targetSku.kgPerPc * (g1Qty + 1),
          sellRate: targetSku.sellPrice,
        },
      ],
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error).toContain(`Insufficient stock in ${activeGodam}`);
    }

    // Valid invoice inside activeGodam -> creates Credit bill with dueDate and Owner Alert tagged with deviceName
    const created = useErpStore.getState().createInvoice({
      customerId: customer.id,
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: '2026-12-01',
      dueDate: '2026-12-10',
      lines: [
        {
          productId: targetSku.id,
          godam: activeGodam,
          unitMode: targetSku.unitMode,
          qty: 1,
          weightKg: targetSku.kgPerPc,
          sellRate: targetSku.sellPrice,
        },
      ],
    });
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.invoice?.dueDate).toBe('2026-12-10');
      expect(created.invoice?.deviceName).toBe('Godam Counter Tablet');
    }
    const alerts = useErpStore.getState().ownerAlerts;
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts[0].deviceName).toBe('Godam Counter Tablet');

    // Verify overdue calculation respects decided dueDate
    const freshCust: Customer = {
      id: 'c-credit-test',
      name: 'Credit Party',
      city: 'Karachi',
      isWalking: false,
      openingReceivable: 0,
    };
    const creditInv: Invoice = {
      id: 'INV-TEST-DUE',
      date: '2026-12-01',
      dueDate: '2026-12-10',
      customerId: 'c-credit-test',
      customerName: 'Credit Party',
      isWalking: false,
      paymentMethod: 'Credit',
      paidAmount: 0,
      subtotal: 100000,
      totalProfit: 15000,
      lines: [],
    };
    const billLedger: LedgerEntry[] = [
      {
        id: 'lg-due-test',
        date: '2026-12-01',
        partyId: 'c-credit-test',
        partyName: 'Credit Party',
        partyType: 'Customer',
        entryType: 'Bill',
        method: 'Ledger',
        debit: 100000,
        credit: 0,
        note: 'INV-TEST-DUE',
      },
    ];
    const beforeDue = computeInvoiceAgingSummary({
      invoices: [creditInv],
      customers: [freshCust],
      ledgerEntries: billLedger,
      referenceDate: '2026-12-08',
    });
    expect(beforeDue.overdueCount).toBe(0);
    expect(beforeDue.invoiceStatuses['INV-TEST-DUE'].status).toBe('current');

    const afterDue = computeInvoiceAgingSummary({
      invoices: [creditInv],
      customers: [freshCust],
      ledgerEntries: billLedger,
      referenceDate: '2026-12-12',
    });
    expect(afterDue.overdueCount).toBe(1);
    expect(afterDue.invoiceStatuses['INV-TEST-DUE'].status).toBe('overdue');

    // Opening stock handover per SKU/Warehouse
    const handoverRes = useErpStore.getState().setOpeningStockForSku({
      productId: targetSku.id,
      godam: 'GSA',
      qty: 19,
      avgCost: 47500,
    });
    expect(handoverRes.ok).toBe(true);
    expect(
      useErpStore.getState().products.find((p) => p.id === targetSku.id)?.stockByGodam.GSA
    ).toBe(19);
  });

  it('serves Hono API health, blocks unauthorized cron scans, and handles unprovisioned Postgres cleanly', async () => {
    const healthRes = await erpApp.request('/api/health');
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { ok: boolean; mode: string };
    expect(healthJson.ok).toBe(true);
    expect(['standalone-local', 'neon-postgres']).toContain(healthJson.mode);

    const bootstrapRes = await erpApp.request('/api/erp/bootstrap');
    expect([401, 503]).toContain(bootstrapRes.status);

    const cronRes = await erpApp.request('/api/cron/overdue-scan', { method: 'POST' });
    expect(cronRes.status).toBe(401);
  });

  it('builds headless PDF and Excel invoice backup bytes and merges cloud snapshot cleanly', async () => {
    const sampleInv = invoices[0];
    const pdfBytes = buildInvoicePdfBytes(sampleInv);
    expect(pdfBytes.length).toBeGreaterThan(500);
    // Standard PDF magic bytes %PDF-
    expect(String.fromCharCode(...pdfBytes.slice(0, 5))).toBe('%PDF-');

    const xlsxBytes = await buildSingleInvoiceExcelBytes(sampleInv);
    expect(xlsxBytes.length).toBeGreaterThan(1000);
    // Standard ZIP/XLSX magic bytes PK
    expect(xlsxBytes[0]).toBe(0x50);
    expect(xlsxBytes[1]).toBe(0x4b);

    const store = useErpStore.getState();
    store.resetDemoData();
    useErpStore.setState({ pendingSyncCount: 0 });
    store.hydrateFromCloud({ openingCash: 333000, startDate: '2026-12-01' });
    expect(useErpStore.getState().openingCash).toBe(333000);
    expect(useErpStore.getState().startDate).toBe('2026-12-01');
  });

  it('subtracts supplier cash/bank payouts from drawer & payables without inflating receivables', () => {
    useErpStore.getState().resetDemoData();
    const before = useErpStore.getState();
    const beforeDrawer = computeCashDrawerSummary(
      before.openingCash,
      before.openingBank,
      before.ledgerEntries,
      before.expenses
    );
    const beforeDaily = computeDailyReceivables(before.ledgerEntries, '2026-12-04');
    const beforeSummary = computeMonthlySummary({
      invoices: before.invoices,
      products: before.products,
      customers: before.customers,
      ledgerEntries: before.ledgerEntries,
      expenses: before.expenses,
      openingPayable: before.openingPayable,
    });

    // Overpayment beyond remaining Rs 75,000 payable must be rejected
    const overPayRes = useErpStore.getState().recordSupplierPayment({
      supplierId: 'sup-brass',
      amount: 100000,
      method: 'Cash',
      date: '2026-12-04',
      note: 'Overpayment test',
    });
    expect(overPayRes.ok).toBe(false);

    const payRes = useErpStore.getState().recordSupplierPayment({
      supplierId: 'sup-brass',
      amount: 50000,
      method: 'Cash',
      date: '2026-12-04',
      note: 'Cash paid to supplier',
    });
    expect(payRes.ok).toBe(true);

    const after = useErpStore.getState();
    const afterDrawer = computeCashDrawerSummary(
      after.openingCash,
      after.openingBank,
      after.ledgerEntries,
      after.expenses
    );
    const afterDaily = computeDailyReceivables(after.ledgerEntries, '2026-12-04');
    const afterSummary = computeMonthlySummary({
      invoices: after.invoices,
      products: after.products,
      customers: after.customers,
      ledgerEntries: after.ledgerEntries,
      expenses: after.expenses,
      openingPayable: after.openingPayable,
    });

    // Cash drawer MUST drop by 50,000 (not increase!)
    expect(afterDrawer.cashInDrawer).toBe(beforeDrawer.cashInDrawer - 50000);
    expect(afterDrawer.supplierCashOutflows).toBe(beforeDrawer.supplierCashOutflows + 50000);
    // Customer daily receivables must be completely unaffected by supplier payout
    expect(afterDaily.ledgerCollectedToday).toBe(beforeDaily.ledgerCollectedToday);
    // Total payables must decrease by 50,000
    expect(afterSummary.totalPayables).toBe(Math.max(0, beforeSummary.totalPayables - 50000));
  });

  it('blocks multi-line same-SKU oversells and enforces integer qty & dueDate >= date', () => {
    const store = useErpStore.getState();
    store.resetDemoData();
    const prod = useErpStore
      .getState()
      .products.find((p) => Object.values(p.stockByGodam).some((q) => q >= 2))!;
    const activeGodam = pickBestGodam(prod, useErpStore.getState().warehouses);
    const cust = useErpStore.getState().customers.find((c) => !c.isWalking)!;
    const g1Qty = prod.stockByGodam[activeGodam];

    // Two lines in the same bill for the same SKU in activeGodam summing > g1Qty
    const oversellRes = useErpStore.getState().createInvoice({
      customerId: cust.id,
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: '2026-12-04',
      dueDate: '2026-12-15',
      lines: [
        {
          productId: prod.id,
          godam: activeGodam,
          unitMode: prod.unitMode,
          qty: Math.max(1, g1Qty - 1),
          weightKg: prod.kgPerPc,
          sellRate: prod.sellPrice,
        },
        {
          productId: prod.id,
          godam: activeGodam,
          unitMode: prod.unitMode,
          qty: 2,
          weightKg: prod.kgPerPc * 2,
          sellRate: prod.sellPrice,
        },
      ],
    });
    expect(oversellRes.ok).toBe(false);

    // Schema rejects dueDate earlier than date and fractional qty
    const badDateSchema = CreateInvoiceSchema.safeParse({
      customerId: cust.id,
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: '2026-12-10',
      dueDate: '2026-12-01',
      lines: [
        {
          productId: prod.id,
          godam: 'G1',
          unitMode: 'pc',
          qty: 1,
          weightKg: 0,
          sellRate: 53000,
        },
      ],
    });
    expect(badDateSchema.success).toBe(false);

    const fractionalQtySchema = CreateInvoiceSchema.safeParse({
      customerId: cust.id,
      paymentMethod: 'Cash',
      paidAmount: 53000,
      date: '2026-12-10',
      lines: [
        {
          productId: prod.id,
          godam: 'G1',
          unitMode: 'pc',
          qty: 1.5,
          weightKg: 0,
          sellRate: 53000,
        },
      ],
    });
    expect(fractionalQtySchema.success).toBe(false);
  });

  it('neutralizes CSV/Excel formula injection, validates backups via Zod & computes PKT dates', () => {
    expect(sanitizeSpreadsheetCell('=CMD|"/C calc"!A0')).toBe('\'=CMD|"/C calc"!A0');
    expect(sanitizeSpreadsheetCell('+SUM(A1:A5)')).toBe('\'+SUM(A1:A5)');
    expect(escapeCsvField('=1+1, "quote"')).toBe('"\'=1+1, ""quote"""');

    // UTC 20:30 on Dec 4 is already Dec 05 01:30 AM in Karachi (PKT UTC+5)
    expect(getKarachiTodayIso(new Date('2026-12-04T20:30:00Z'))).toBe('2026-12-05');

    // Reject negative stock or corrupted backup schema and strip prototype pollution keys
    const badBackup = parseFullErpJsonBackup(
      JSON.stringify({
        products: [
          {
            id: 'p1',
            sku: 'K1',
            brand: 'King',
            name: 'Bad',
            category: 'Radiator',
            size: '26"',
            unitMode: 'pc',
            avgCost: -500,
            sellPrice: 1000,
            kgPerPc: 10,
            reorderPoint: 2,
            stockByGodam: { G1: 1, G2: 0, G3: 0, G4: 0, G5: 0 },
          },
        ],
        customers: [],
        invoices: [],
        ledgerEntries: [],
      })
    );
    expect(badBackup.ok).toBe(false);
  });

  it('locks protected alert dismissal behind auth and rejects oversized/malformed requests', async () => {
    const alertRes = await erpApp.request('/api/erp/alerts/alr-1/read', { method: 'POST' });
    expect([401, 503]).toContain(alertRes.status);

    const oversizeRes = await erpApp.request('/api/erp/invoices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'x'.repeat(1_050_000),
    });
    expect(oversizeRes.status).toBe(413);
  });

  it('preserves concurrent sync mutations enqueued during flushSyncQueue', async () => {
    await clearSyncQueue();
    await enqueueSyncMutation('SHIFT_CLOSE', 'SHF-CONC', { date: '2026-12-04', operatorName: 'Waleed', countedCash: 1000, note: '' });
    const [flushRes, enqueueCount] = await Promise.all([
      flushSyncQueue(),
      enqueueSyncMutation('EXPENSE', 'EXP-CONC', { title: 'Test', category: 'Factory Labor', amount: 500, method: 'Cash', date: '2026-12-04' }),
    ]);
    expect(enqueueCount).toBeGreaterThanOrEqual(1);
    const q = await getPendingSyncQueue();
    expect(q.some((m) => m.summary === 'SHF-CONC')).toBe(true);
    expect(q.some((m) => m.summary === 'EXP-CONC')).toBe(true);
    expect(flushRes.remaining).toBeGreaterThanOrEqual(1);
    await clearSyncQueue();
  });

  it('loads all 7 Karachi warehouses with exact stock-sheet totals and ready ground shops', () => {
    const store = useErpStore.getState();
    store.resetDemoData();
    const { warehouses, products } = useErpStore.getState();

    expect(warehouses.map((w) => w.id)).toEqual(['1FA', '1FB', 'BSM', 'GSA', 'GSB', 'GSC', 'KRG']);
    expect(products.length).toBeGreaterThan(300);

    const val = getStockValuation(
      products,
      warehouses.map((w) => w.id)
    );
    for (const row of val.byGodam) {
      expect(row.units).toBe(CATALOG_EXPECTED_TOTALS[row.godam] ?? 0);
    }
    expect(val.byGodam.find((g) => g.godam === 'GSA')?.units).toBe(0);
    expect(val.byGodam.find((g) => g.godam === 'GSB')?.units).toBe(0);
    expect(val.byGodam.find((g) => g.godam === 'GSC')?.units).toBe(0);
  });

  it('supports adding dynamic warehouses, receiving stock, transferring, and editing SKU pricing', () => {
    const store = useErpStore.getState();
    store.setOperatorRole('admin1');
    store.resetDemoData();

    const addWhRes = store.addWarehouse({
      code: 'w8',
      name: 'Shershah Yard',
      subtitle: 'Plot 14 Heavy Stock',
      capacityBins: 100,
    });
    expect(addWhRes.ok).toBe(true);
    expect(useErpStore.getState().warehouses.some((w) => w.id === 'W8')).toBe(true);

    // Reject duplicate warehouse code
    const dupWhRes = useErpStore.getState().addWarehouse({
      code: 'W8',
      name: 'Duplicate Yard',
    });
    expect(dupWhRes.ok).toBe(false);

    // Intake + Transfer into W8 works end to end
    const targetSku = useErpStore
      .getState()
      .products.find((p) => (p.stockByGodam['1FA'] || 0) >= 2)!;
    const intakeRes = useErpStore.getState().addStockIntake({
      productId: targetSku.id,
      godam: 'W8',
      qty: 4,
      unitCost: targetSku.avgCost,
      date: '2026-12-07',
    });
    expect(intakeRes.ok).toBe(true);
    expect(
      useErpStore.getState().products.find((p) => p.id === targetSku.id)?.stockByGodam.W8
    ).toBe(4);

    const trfRes = useErpStore.getState().transferStock({
      productId: targetSku.id,
      fromGodam: '1FA',
      toGodam: 'W8',
      qty: 1,
    });
    expect(trfRes.ok).toBe(true);
    expect(
      useErpStore.getState().products.find((p) => p.id === targetSku.id)?.stockByGodam.W8
    ).toBe(5);

    // Update placeholder pricing on any SKU
    const priceRes = useErpStore.getState().updateProductPricing({
      productId: targetSku.id,
      avgCost: 48500,
      sellPrice: 56000,
    });
    expect(priceRes.ok).toBe(true);
    const updatedProd = useErpStore.getState().products.find((p) => p.id === targetSku.id)!;
    expect(updatedProd.avgCost).toBe(48500);
    expect(updatedProd.sellPrice).toBe(56000);

    const badPriceRes = useErpStore.getState().updateProductPricing({
      productId: targetSku.id,
      avgCost: 1000,
      sellPrice: -100,
    });
    expect(badPriceRes.ok).toBe(false);
  });

  it('generates KI-2625 smart SKUs and matches multi-format product queries', () => {
    const used = new Set<string>();
    const first = generateSmartSku('King', '26*25 5R', used);
    expect(first).toBe('KI-2625');
    const second = generateSmartSku('King', '26x25 5R', used);
    expect(second).not.toBe('KI-2625');

    const kingProduct: Product = {
      ...sampleProduct,
      sku: 'KI-2625',
      brand: 'King',
      name: '26x25 5R Radiator',
      size: '26x25',
      rows: '5 Row',
      stockByGodam: { BSM: 4 },
    };

    expect(matchesProductQuery(kingProduct, '26*25', INITIAL_WAREHOUSES)).toBe(true);
    expect(matchesProductQuery(kingProduct, '26 25', INITIAL_WAREHOUSES)).toBe(true);
    expect(matchesProductQuery(kingProduct, 'KI-2625', INITIAL_WAREHOUSES)).toBe(true);
    expect(matchesProductQuery(kingProduct, '5 row', INITIAL_WAREHOUSES)).toBe(true);
    expect(matchesProductQuery(kingProduct, 'bsm', INITIAL_WAREHOUSES)).toBe(true);
    expect(matchesProductQuery(kingProduct, '99x99', INITIAL_WAREHOUSES)).toBe(false);
  });

  it('computes graphical Cash Flow & Bank timeline and customer last-sold rates', () => {
    const timeline = computeCashFlowTimeline(
      100000,
      500000,
      [
        {
          id: 'le-1',
          date: '2026-12-01',
          partyId: 'c1',
          partyName: 'Plaza Auto',
          partyType: 'Customer',
          entryType: 'Payment',
          method: 'Cash',
          debit: 0,
          credit: 75000,
          note: 'Cash receipt',
        },
        {
          id: 'le-2',
          date: '2026-12-02',
          partyId: 'sup-1',
          partyName: 'Brass Mill',
          partyType: 'Supplier',
          entryType: 'Payable',
          method: 'Bank',
          debit: 120000,
          credit: 0,
          note: 'IBFT payment',
        },
      ],
      [
        {
          id: 'ex-1',
          date: '2026-12-01',
          title: 'Bilty',
          category: 'Freight & Cartage',
          amount: 5000,
          method: 'Cash',
        },
      ]
    );

    expect(timeline).toHaveLength(2);
    expect(timeline[0].cashIn).toBe(75000);
    expect(timeline[0].cashExpense).toBe(5000);
    expect(timeline[0].runningCash).toBe(170000);
    expect(timeline[1].bankOut).toBe(120000);
    expect(timeline[1].runningBank).toBe(380000);

    const lastRate = getCustomerLastRate(useErpStore.getState().invoices, 'cust-plaza', 'nonexistent');
    expect(lastRate).toBeNull();
  });

  it('enforces 3-profile RBAC (admin, accountant, counter) and Device Approval', async () => {
    const store = useErpStore.getState();
    store.setOperatorRole('admin1');
    store.resetDemoData();
    const targetSku = useErpStore.getState().products[0];
    const origSell = targetSku.sellPrice;

    // Switch to counter / accountant RBAC checks
    store.setOperatorRole('counter');
    expect(canEditRecords('counter')).toBe(true);
    expect(canEditRecords('accountant')).toBe(true);
    expect(canApproveDevices('counter')).toBe(false);
    expect(canApproveDevices('accountant')).toBe(false);
    expect(isMainAdmin('counter')).toBe(false);
    expect(isMainAdmin('admin1')).toBe(true);
    expect(canApproveDevices('admin1')).toBe(true);
    expect(canSeeProfit('counter')).toBe(false);

    // Direct price edits blocked for counter
    expect(
      useErpStore.getState().updateProductPricing({
        productId: targetSku.id,
        avgCost: targetSku.avgCost,
        sellPrice: origSell + 2500,
      }).ok
    ).toBe(false);

    // Admin controls module & profit visibility
    expect(
      useErpStore.getState().updateProfileVisibility('accountant', {
        modules: {
          ...useErpStore.getState().profileVisibility.accountant.modules,
          reporting: true,
        },
        viewProfitAndCost: true,
      }).ok
    ).toBe(false); // Blocked for non-admin

    useErpStore.getState().setOperatorRole('admin1');
    expect(
      useErpStore.getState().updateProfileVisibility('accountant', {
        modules: {
          ...useErpStore.getState().profileVisibility.accountant.modules,
          reporting: true,
        },
        viewProfitAndCost: true,
      }).ok
    ).toBe(true);
    expect(
      canSeeModule('accountant', 'reporting', useErpStore.getState().profileVisibility)
    ).toBe(true);
    expect(
      canSeeProfit('accountant', useErpStore.getState().profileVisibility)
    ).toBe(true);

    // Device Access approval requires admin + valid admin password
    const reqRes = useErpStore.getState().requestNewDeviceAccess({
      deviceName: 'Korangi Counter PC',
      requestedRole: 'counter',
      requestedBy: 'Saad',
    });
    expect(reqRes.ok).toBe(true);
    const pendingDev = useErpStore
      .getState()
      .registeredDevices.find((d) => d.deviceName === 'Korangi Counter PC')!;
    expect(pendingDev.status).toBe('pending');

    // Wrong password is rejected
    const badApprove = await useErpStore
      .getState()
      .decideDeviceAccess(pendingDev.id, 'active', 'wrong-pass');
    expect(badApprove.ok).toBe(false);

    // Default admin password succeeds
    const goodApprove = await useErpStore
      .getState()
      .decideDeviceAccess(pendingDev.id, 'active', 'umair123');
    expect(goodApprove.ok).toBe(true);
    expect(
      useErpStore.getState().registeredDevices.find((d) => d.id === pendingDev.id)?.status
    ).toBe('active');
  });

  it('creates multi-line Receiving Batch invoices, processes Returns, and exports Slips/PDFs', () => {
    const store = useErpStore.getState();
    store.resetDemoData();
    const state = useErpStore.getState();
    const p1 = state.products[0];
    const p2 = state.products[1];
    const wh = state.warehouses[0].id;
    const prevStock1 = p1.stockByGodam[wh] || 0;

    const batchRes = store.receiveBatchInvoice({
      supplierName: 'Al-Noor Copper Mill',
      godam: wh,
      date: '2026-12-08',
      referenceNo: 'CH-771',
      lines: [
        { productId: p1.id, qty: 4, unitCost: p1.avgCost + 1000 },
        { productId: p2.id, qty: 2, unitCost: p2.avgCost },
      ],
    });
    expect(batchRes.ok).toBe(true);
    if (!batchRes.ok || !batchRes.batch) {
      throw new Error('Expected receiving batch to be created');
    }
    expect(batchRes.batch.totalQty).toBe(6);
    expect(batchRes.batch.id.startsWith('RCV-')).toBe(true);
    expect(
      useErpStore.getState().products.find((p) => p.id === p1.id)?.stockByGodam[wh]
    ).toBe(prevStock1 + 4);

    // Receiving batch PDF & Profit Report PDF generate valid PDF headers
    const rcvPdf = buildReceivingBatchPdfBytes(batchRes.batch, state.warehouses[0].name);
    expect(String.fromCharCode(...rcvPdf.slice(0, 4))).toBe('%PDF');

    const latestState = useErpStore.getState();
    const summary = computeMonthlySummary({
      invoices: latestState.invoices,
      products: latestState.products,
      customers: latestState.customers,
      ledgerEntries: latestState.ledgerEntries,
      expenses: latestState.expenses,
      openingPayable: latestState.openingPayable,
    });
    const profitPdf = buildProfitReportPdfBytes({
      periodLabel: '2026-12',
      summary,
      expenses: latestState.expenses,
      customerProfits: computeCustomerProfitAnalysis(latestState.invoices),
      brandProfits: computeBrandProfitAnalysis(latestState.invoices),
    });
    expect(String.fromCharCode(...profitPdf.slice(0, 4))).toBe('%PDF');

    // Picking slip excludes Rs prices; warehouse stock uses *BRAND* format
    const inv = latestState.invoices[0];
    const parchi = generatePickingSlipText(inv, latestState.warehouses);
    expect(parchi).toContain('GODOWN PARCHI');
    expect(parchi).not.toContain(`Rs ${inv.subtotal.toLocaleString()}`);

    const whText = generateWarehouseStockWhatsAppText(latestState.warehouses[0], latestState.products);
    expect(whText).toContain('pc');
  });

  it('parses CSV price lists, computes brand-wise profits, and formats Daily Closing Summary with New Udhaar', () => {
    const storeState = useErpStore.getState();
    const target = storeState.products[0];
    const templateCsv = buildPriceListCsvTemplate([target], true);
    expect(templateCsv).toContain(target.sku);
    expect(templateCsv).toContain('AvgCost');

    const editedCsv = [
      'SKU,Brand,Name,AvgCost,SellPrice',
      `${target.sku},${target.brand},"${target.name}",${target.avgCost + 500},${target.sellPrice + 1500}`,
      'MISSING-SKU,Unknown,Item,100,200',
    ].join('\n');

    const parsedRows = parseCsvPriceList(editedCsv);
    expect(parsedRows).toHaveLength(2);
    const matchRes = matchPriceListRows(parsedRows, [target]);
    expect(matchRes.matchedCount).toBe(1);
    expect(matchRes.skippedCount).toBe(1);
    expect(matchRes.matched[target.id]).toEqual({
      avgCost: target.avgCost + 500,
      sellPrice: target.sellPrice + 1500,
    });

    const brandProfits = computeBrandProfitAnalysis(storeState.invoices);
    expect(brandProfits.length).toBeGreaterThan(0);

    const digest = generateDailyOwnerDigestText({
      date: '2026-12-09',
      salesToday: 250000,
      cashCollectedToday: 100000,
      bankCollectedToday: 80000,
      newUdhaarToday: 70000,
      cashExpensesToday: 5000,
      cashInDrawer: 350000,
      pendingApprovalsCount: 2,
    });
    expect(digest).toContain('DAILY CLOSING SUMMARY');
    expect(digest).not.toContain('Raat ka Hisaab');
    expect(digest).toContain('New Udhaar (Credit):* Rs 70,000');
    expect(digest).toContain('Cash Collected:* Rs 100,000');
    expect(digest).toContain('Bank Received:* Rs 80,000');
  });

  it('enforces upload magic bytes & size caps, ADMIN 1 setup lock, and server fail-closed checks', async () => {
    expect(ERP_VAULT_STORAGE_KEY).toBe('umair_autos_karachi_erp_v5');

    // Magic-byte signature check for XLSX ZIP containers
    expect(hasZipMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(hasZipMagicBytes(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))).toBe(false);

    // Reject oversized or spoofed .xlsx file
    const fakeXlsx = new File(['not-a-zip'], 'rates.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    await expect(parsePriceListFile(fakeXlsx, useErpStore.getState().products)).rejects.toThrow(
      /signature/i
    );

    const bigMockFile = {
      name: 'huge.csv',
      type: 'text/csv',
      size: MAX_PRICE_FILE_BYTES + 1,
    } as File;
    await expect(parsePriceListFile(bigMockFile, useErpStore.getState().products)).rejects.toThrow(
      /5 MB/i
    );

    // Non-admin cannot reset demo data or overwrite opening balances
    const store = useErpStore.getState();
    store.setOperatorRole('admin1');
    store.resetDemoData();
    const initialCash = useErpStore.getState().openingCash;
    store.addBrand({ name: 'LockSentinelBrand', finTypes: ['ZigZag'], minRows: 2, maxRows: 8 });

    useErpStore.getState().setOperatorRole('accountant');
    expect(
      useErpStore.getState().updateOpeningBalances({
        openingCash: 1,
        openingBank: 1,
        openingPayable: 1,
        startDate: '2026-12-01',
      }).ok
    ).toBe(false);
    useErpStore.getState().resetDemoData();
    expect(useErpStore.getState().openingCash).toBe(initialCash);
    expect(useErpStore.getState().brands).toContain('LockSentinelBrand');
    useErpStore.getState().setOperatorRole('admin1');

    // API routes fail closed when database is unconfigured (503) instead of bypassing auth
    const invRes = await erpApp.request('/api/erp/invoices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(invRes.status).toBe(503);

    for (const ep of [
      '/api/erp/brands',
      '/api/erp/customers',
      '/api/erp/products',
      '/api/erp/pricing',
      '/api/erp/receiving-batches',
      '/api/erp/approvals',
      '/api/erp/approvals/undo',
      '/api/erp/alerts/read',
      '/api/erp/alerts/read-all',
      '/api/erp/users/password',
      '/api/erp/backup/restore',
    ]) {
      const r = await erpApp.request(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(r.status).toBe(503);
    }

    // Database URL resolver supports both DATABASE_URL and Vercel POSTGRES_URL
    const prevDb = process.env.DATABASE_URL;
    const prevPg = process.env.POSTGRES_URL;
    try {
      delete process.env.DATABASE_URL;
      process.env.POSTGRES_URL = 'postgresql://neon:pass@ep-demo.neon.tech/neondb?sslmode=require';
      expect(resolveDatabaseUrl()).toContain('ep-demo.neon.tech');
      process.env.DATABASE_URL = 'postgresql://neon:pass@ep-primary.neon.tech/neondb?sslmode=require';
      expect(resolveDatabaseUrl()).toContain('ep-primary.neon.tech');
    } finally {
      if (prevDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDb;
      if (prevPg === undefined) delete process.env.POSTGRES_URL;
      else process.env.POSTGRES_URL = prevPg;
    }
  });

  it('supports case-insensitive search (Core Max/XLI/26,5), tx-by-tx Cash Flow, running Khata Balance, Loan/Reversal, P&L periods, and Return price cross-check', () => {
    const store = useErpStore.getState();
    store.setOperatorRole('admin1');
    store.resetDemoData();
    const state = useErpStore.getState();

    // Case-insensitive search preserves 'x' in words and handles '26,5' shorthand
    const coreMaxProd = state.products.find((p) => /core max/i.test(p.brand));
    if (coreMaxProd) {
      expect(matchesProductQuery(coreMaxProd, 'core max', state.warehouses)).toBe(true);
    }
    const prod26_5 = state.products.find(
      (p) => p.size.includes('26') && (p.rows ?? '').includes('5')
    );
    if (prod26_5) {
      expect(matchesProductQuery(prod26_5, '26,5', state.warehouses)).toBe(true);
    }

    // Walk-in named customer + comment + Balance Due in WhatsApp
    const walkIn = state.customers.find((c) => c.isWalking)!;
    const sellProd = state.products.find((p) =>
      Object.values(p.stockByGodam).some((q) => q >= 3)
    )!;
    const availWh = Object.entries(sellProd.stockByGodam).find(([, q]) => q >= 3)![0];
    const invRes = useErpStore.getState().createInvoice({
      customerId: walkIn.id,
      walkInName: 'Haji Imran Auto Works',
      comment: 'Deliver via Bilal Loader',
      paymentMethod: 'Cash',
      paidAmount: sellProd.sellPrice,
      date: '2026-12-16',
      lines: [
        {
          productId: sellProd.id,
          godam: availWh,
          unitMode: 'pc',
          qty: 1,
          weightKg: sellProd.kgPerPc,
          sellRate: sellProd.sellPrice,
        },
      ],
    });
    expect(invRes.ok).toBe(true);
    if (invRes.ok) {
      const createdInv = useErpStore.getState().invoices[0]!;
      expect(createdInv.walkInName).toBe('Haji Imran Auto Works');
      const waInv = generateInvoiceWhatsAppText(createdInv, 0);
      expect(waInv).toContain('Haji Imran Auto Works');
      expect(waInv).toContain('Deliver via Bilal Loader');
      expect(waInv).toContain('*Balance Due:* Rs 0');
    }

    // Tx-by-tx Cash Flow never sums same-day entries into 1 row
    const s2 = useErpStore.getState();
    const txRows = computeCashFlowTransactions(
      s2.openingCash,
      s2.openingBank,
      s2.ledgerEntries,
      s2.expenses
    );
    expect(txRows.length).toBeGreaterThanOrEqual(s2.expenses.length);

    // Misc Loan & Cash Reversal affect both Party Khata and Cash Drawer
    const party = s2.customers.find((c) => !c.isWalking)!;
    const beforeBal = computeCustomerBalance(party, s2.ledgerEntries).netReceivable;
    const beforeCash = computeCashDrawerSummary(
      s2.openingCash,
      s2.openingBank,
      s2.ledgerEntries,
      s2.expenses
    ).cashInDrawer;

    const loanRes = useErpStore.getState().recordLedgerAdjustment({
      customerId: party.id,
      entryType: 'Loan',
      method: 'Cash',
      amount: 10000,
      date: '2026-12-16',
      note: 'Misc cash loan',
    });
    expect(loanRes.ok).toBe(true);
    const s3 = useErpStore.getState();
    expect(computeCustomerBalance(party, s3.ledgerEntries).netReceivable).toBe(beforeBal + 10000);
    expect(
      computeCashDrawerSummary(s3.openingCash, s3.openingBank, s3.ledgerEntries, s3.expenses)
        .cashInDrawer
    ).toBe(beforeCash - 10000);

    // Party running statement & PDF
    const stmt = computePartyRunningStatement(party, s3.ledgerEntries, {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });
    expect(stmt.rows.length).toBeGreaterThan(0);
    const khataPdf = buildPartyLedgerPdfBytes({ customer: party, statement: stmt });
    expect(String.fromCharCode(...khataPdf.slice(0, 4))).toBe('%PDF');

    // P&L Statement across Day / Month / Year
    const plMonth = computeProfitAndLossStatement({
      invoices: s3.invoices,
      expenses: s3.expenses,
      ledgerEntries: s3.ledgerEntries,
      periodMode: 'month',
      periodValue: '2026-12',
    });
    expect(plMonth.revenue).toBeGreaterThan(0);

    // Return-goods unit amount cross-check blocks mismatched rate
    const invForReturn = s3.invoices[0];
    const lineForReturn = invForReturn.lines[0];
    const badReturn = useErpStore.getState().processInvoiceReturn({
      invoiceId: invForReturn.id,
      productId: lineForReturn.productId,
      godam: lineForReturn.godam,
      qty: 1,
      returnUnitAmount: lineForReturn.sellRate + 99999,
      reason: 'Wrong amount test',
      isLeak: true,
    });
    expect(badReturn.ok).toBe(false);
    if (!badReturn.ok) {
      expect(badReturn.error).toContain('Recheck amount');
    }

    const goodReturn = useErpStore.getState().processInvoiceReturn({
      invoiceId: invForReturn.id,
      productId: lineForReturn.productId,
      godam: lineForReturn.godam,
      qty: 1,
      returnUnitAmount: lineForReturn.sellRate,
      reason: 'Valid leak claim',
      isLeak: true,
    });
    expect(goodReturn.ok).toBe(true);
  });

  it('enforces voice-note gaps: today-only date lock, named walk-in EOD pending, standalone Return with Cash/Ledger refund & max-sold cap, Scrap routing, and K2625 search', () => {
    const store = useErpStore.getState();
    store.setOperatorRole('admin1');
    store.resetDemoData();
    const state = useErpStore.getState();
    const today = getKarachiTodayIso();

    // 1. 1-letter SKU shorthand K2625 matches King 26*25
    const king2625 = state.products.find(
      (p) => p.brand.toLowerCase() === 'king' && p.size.includes('26') && p.size.includes('25')
    );
    if (king2625) {
      expect(matchesProductQuery(king2625, 'K2625', state.warehouses)).toBe(true);
    }

    // 2. Non-admin_1 blocked from backdating invoice
    const party = state.customers.find((c) => !c.isWalking)!;
    const walkIn = state.customers.find((c) => c.isWalking)!;
    const sellProd = state.products.find((p) =>
      Object.values(p.stockByGodam).some((q) => q >= 3)
    )!;
    const availWh = Object.entries(sellProd.stockByGodam).find(([, q]) => q >= 3)![0];

    useErpStore.getState().setOperatorRole('accountant');
    const backdateBlocked = useErpStore.getState().createInvoice({
      customerId: party.id,
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: '2026-12-01',
      lines: [
        {
          productId: sellProd.id,
          godam: availWh,
          unitMode: 'pc',
          qty: 1,
          weightKg: sellProd.kgPerPc,
          sellRate: sellProd.sellPrice,
        },
      ],
    });
    expect(backdateBlocked.ok).toBe(false);
    if (!backdateBlocked.ok) expect(backdateBlocked.error).toContain('locked to today');

    // 3. Named Walk-In allowed to save End-of-Day Pending (Credit); anonymous Walk-In blocked
    const anonWalkInCredit = useErpStore.getState().createInvoice({
      customerId: walkIn.id,
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: today,
      lines: [
        {
          productId: sellProd.id,
          godam: availWh,
          unitMode: 'pc',
          qty: 1,
          weightKg: sellProd.kgPerPc,
          sellRate: sellProd.sellPrice,
        },
      ],
    });
    expect(anonWalkInCredit.ok).toBe(false);

    const namedWalkInEod = useErpStore.getState().createInvoice({
      customerId: walkIn.id,
      walkInName: 'Bismillah Radiator Neighbor',
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: today,
      lines: [
        {
          productId: sellProd.id,
          godam: availWh,
          unitMode: 'pc',
          qty: 1,
          weightKg: sellProd.kgPerPc,
          sellRate: sellProd.sellPrice,
        },
      ],
    });
    expect(namedWalkInEod.ok).toBe(true);

    // 4. Standalone Return (no invoiceId) with max-sold-price cap + Cash vs Ledger refund + Scrap + Profit deduction
    useErpStore.getState().setOperatorRole('admin1');
    const sBefore = useErpStore.getState();
    const cashBefore = computeCashDrawerSummary(
      sBefore.openingCash,
      sBefore.openingBank,
      sBefore.ledgerEntries,
      sBefore.expenses
    ).cashInDrawer;
    const summaryBefore = computeMonthlySummary({
      invoices: sBefore.invoices,
      products: sBefore.products,
      customers: sBefore.customers,
      ledgerEntries: sBefore.ledgerEntries,
      expenses: sBefore.expenses,
      openingPayable: sBefore.openingPayable,
    });
    const balBefore = computeCustomerBalance(party, sBefore.ledgerEntries).netReceivable;

    // Exceeding max sold price blocked (extra zero typo guard)
    const overMax = useErpStore.getState().processInvoiceReturn({
      customerId: party.id,
      productId: sellProd.id,
      godam: availWh,
      qty: 1,
      returnUnitAmount: sellProd.sellPrice * 10,
      refundMethod: 'Cash',
      reason: 'Typo extra zero',
      isLeak: true,
    });
    expect(overMax.ok).toBe(false);
    if (!overMax.ok) expect(overMax.error).toContain('Recheck amount');

    // Negotiated lower price <= max sold accepted with Cash refund -> deducts Cash Drawer & Profit, Khata unchanged, routes to Scrap
    const lowerRate = Math.max(100, sellProd.sellPrice - 500);
    const cashReturn = useErpStore.getState().processInvoiceReturn({
      customerId: party.id,
      productId: sellProd.id,
      godam: availWh,
      qty: 1,
      returnUnitAmount: lowerRate,
      refundMethod: 'Cash',
      reason: 'Defective core cash refund',
      isLeak: true,
    });
    expect(cashReturn.ok).toBe(true);

    const sAfterCashRet = useErpStore.getState();
    expect(
      computeCashDrawerSummary(
        sAfterCashRet.openingCash,
        sAfterCashRet.openingBank,
        sAfterCashRet.ledgerEntries,
        sAfterCashRet.expenses
      ).cashInDrawer
    ).toBe(cashBefore - lowerRate);
    expect(computeCustomerBalance(party, sAfterCashRet.ledgerEntries).netReceivable).toBe(balBefore);
    expect(
      computeMonthlySummary({
        invoices: sAfterCashRet.invoices,
        products: sAfterCashRet.products,
        customers: sAfterCashRet.customers,
        ledgerEntries: sAfterCashRet.ledgerEntries,
        expenses: sAfterCashRet.expenses,
        openingPayable: sAfterCashRet.openingPayable,
      }).netProfit
    ).toBe(summaryBefore.netProfit - lowerRate);
    expect(sAfterCashRet.products.some((p) => p.category === 'Scrap' && p.name.includes('Scrap'))).toBe(
      true
    );

    // Ledger refund reduces Khata without touching Cash Drawer
    const ledgerReturn = useErpStore.getState().processInvoiceReturn({
      customerId: party.id,
      productId: sellProd.id,
      godam: availWh,
      qty: 1,
      returnUnitAmount: lowerRate,
      refundMethod: 'Ledger',
      reason: 'Adjust in khata',
      isLeak: false,
    });
    expect(ledgerReturn.ok).toBe(true);
    const sAfterLedgerRet = useErpStore.getState();
    expect(computeCustomerBalance(party, sAfterLedgerRet.ledgerEntries).netReceivable).toBe(
      balBefore - lowerRate
    );
    expect(
      computeCashDrawerSummary(
        sAfterLedgerRet.openingCash,
        sAfterLedgerRet.openingBank,
        sAfterLedgerRet.ledgerEntries,
        sAfterLedgerRet.expenses
      ).cashInDrawer
    ).toBe(cashBefore - lowerRate);
  });

  it('guarantees 100% Neon sync endpoint coverage, schema parity, and safe cloud hydration', () => {
    // 1. Every OperatorRole maps to a canonical Better Auth email
    for (const role of OPERATOR_ROLES) {
      expect(PROFILE_CLOUD_EMAILS[role]).toMatch(/@umairautos\.pk$/);
    }

    // 2. Every mutation kind maps to an /api/erp/* endpoint
    expect(Object.keys(KIND_ENDPOINT_MAP).length).toBeGreaterThanOrEqual(30);
    for (const endpoint of Object.values(KIND_ENDPOINT_MAP)) {
      expect(endpoint.startsWith('/api/erp/')).toBe(true);
    }

    // 3. Schema parity for newly aligned sync payloads
    expect(
      UpdateProfilePermissionsSchema.safeParse({
        role: 'accountant',
        modules: { dashboard: true, invoices: true },
        viewProfitAndCost: false,
      }).success
    ).toBe(true);
    expect(
      SupplierPaymentSchema.safeParse({
        supplierId: 's1',
        amount: 25000,
        method: 'Cash',
        date: '2026-12-17',
        note: 'Counter payment',
      }).success
    ).toBe(true);
    expect(
      OpeningBalanceSchema.safeParse({
        openingCash: 100000,
        openingBank: 250000,
        openingPayable: 50000,
        startDate: '2026-12-01',
      }).success
    ).toBe(true);
    expect(
      OpeningStockUpdateSchema.safeParse({
        productId: 'p1',
        godam: '1FA',
        qty: 12,
        avgCost: 4500,
      }).success
    ).toBe(true);
    expect(
      ProcessReturnSchema.safeParse({
        customerId: 'c1',
        productId: 'p1',
        godam: '1FA',
        qty: 1,
        returnUnitAmount: 5000,
        refundMethod: 'Ledger',
        reason: 'Defective core',
        isLeak: true,
      }).success
    ).toBe(true);
    expect(DecideDeviceSchema.safeParse({ status: 'active' }).success).toBe(true);

    // 4. hydrateFromCloud respects pendingSyncCount > 0 and clears stale approvals when Neon returns []
    useErpStore.setState({
      pendingSyncCount: 2,
      openingCash: 999999,
    });
    useErpStore.getState().hydrateFromCloud({ openingCash: 185000 });
    expect(useErpStore.getState().openingCash).toBe(999999);

    useErpStore.setState({
      pendingSyncCount: 0,
      approvals: [
        {
          id: 'apr-stale',
          refCode: 'PRC-1',
          type: 'Price Change',
          title: 'Stale',
          numericAmount: 100,
          amountLabel: 'Rs 100',
          targetPartyOrGodam: 'Test',
          reason: 'Test',
          requestedBy: 'Test',
          requesterRole: 'accountant',
          requestedAtLabel: 'Just now',
          createdDate: '2026-12-17',
          status: 'pending',
        },
      ],
    });
    useErpStore.getState().hydrateFromCloud({ approvals: [], openingCash: 185000 });
    expect(useErpStore.getState().approvals).toEqual([]);
    expect(useErpStore.getState().openingCash).toBe(185000);
  });

  it('enforces Dec-18 brand initial codes, profit period reconciliation, cash drawer parity, device deletion, named walk-in returns, and recipientless WhatsApp URLs', async () => {
    // 1. Brand Initials & Exact Code Search
    const usedCodes = new Set<string>();
    const codeAw = getBrandInitialCode('Allwin', usedCodes);
    usedCodes.add(codeAw);
    const codeAc = getBrandInitialCode('Allwin Classic', usedCodes);
    usedCodes.add(codeAc);
    const codeAp = getBrandInitialCode('Allwin Pakistan', usedCodes);
    usedCodes.add(codeAp);
    expect(new Set([codeAw, codeAc, codeAp]).size).toBe(3);

    const brandConfigs: Record<string, BrandMeta> = {
      Allwin: { name: 'Allwin', code: codeAw, finTypes: ['Flat Fin'], minRows: 3, maxRows: 6, sizes: ['16x23'] },
      'Allwin Classic': { name: 'Allwin Classic', code: codeAc, finTypes: ['Flat Fin'], minRows: 3, maxRows: 6, sizes: ['26x25'] },
      'Allwin Pakistan': { name: 'Allwin Pakistan', code: codeAp, finTypes: ['Flat Fin'], minRows: 3, maxRows: 6, sizes: ['26x25'] },
    };
    const mkProd = (id: string, brand: string, sku: string, size: string): Product => ({
      id,
      sku,
      brand,
      name: `${brand} ${size} 5R`,
      category: 'Radiator',
      size,
      unitMode: 'pc',
      avgCost: 10000,
      sellPrice: 12000,
      kgPerPc: 10,
      reorderPoint: 2,
      stockByGodam: { '1FA': 5 },
      batches: [],
    });
    const pAw = mkProd('p-aw', 'Allwin', 'AW-1623', '16x23');
    const pAc = mkProd('p-ac', 'Allwin Classic', 'AC-2625', '26x25');
    const pAp = mkProd('p-ap', 'Allwin Pakistan', 'AP-2625', '26x25');

    expect(matchesProductQuery(pAc, codeAc, INITIAL_WAREHOUSES, brandConfigs)).toBe(true);
    expect(matchesProductQuery(pAp, codeAc, INITIAL_WAREHOUSES, brandConfigs)).toBe(false);
    expect(matchesProductQuery(pAw, codeAc, INITIAL_WAREHOUSES, brandConfigs)).toBe(false);

    const filteredSize = filterProducts([pAw, pAc, pAp], {
      search: '',
      brand: 'All',
      size: '26*25',
      godam: 'All',
      warehouses: INITIAL_WAREHOUSES,
      brandConfigs,
    });
    expect(filteredSize.map((p) => p.id)).toEqual(['p-ac', 'p-ap']);

    // 2. Period Profit Series Reconciliation (Daily / Weekly / Monthly / Yearly vs P&L vs Monthly Summary)
    const store = useErpStore.getState();
    store.resetDemoData();
    const s = useErpStore.getState();
    const daily = computePeriodProfitSeries({
      invoices: s.invoices,
      expenses: s.expenses,
      ledgerEntries: s.ledgerEntries,
      granularity: 'daily',
    });
    const weekly = computePeriodProfitSeries({
      invoices: s.invoices,
      expenses: s.expenses,
      ledgerEntries: s.ledgerEntries,
      granularity: 'weekly',
    });
    const monthly = computePeriodProfitSeries({
      invoices: s.invoices,
      expenses: s.expenses,
      ledgerEntries: s.ledgerEntries,
      granularity: 'monthly',
    });
    const yearly = computePeriodProfitSeries({
      invoices: s.invoices,
      expenses: s.expenses,
      ledgerEntries: s.ledgerEntries,
      granularity: 'yearly',
    });
    const plAll = computeProfitAndLossStatement({
      invoices: s.invoices,
      expenses: s.expenses,
      ledgerEntries: s.ledgerEntries,
      periodMode: 'all',
      periodValue: '',
    });
    const summaryAll = computeMonthlySummary({
      invoices: s.invoices,
      products: s.products,
      customers: s.customers,
      ledgerEntries: s.ledgerEntries,
      expenses: s.expenses,
      openingPayable: 0,
    });

    for (const series of [daily, weekly, monthly, yearly]) {
      expect(series.totals.grossProfit).toBe(plAll.grossProfit);
      expect(series.totals.expenses).toBe(plAll.totalExpenses);
      expect(series.totals.netProfit).toBe(plAll.netProfit);
      expect(series.totals.netProfit).toBe(summaryAll.netProfit);
    }
    if (weekly.rows.length > 0) {
      expect(weekly.rows[weekly.rows.length - 1].periodLabel.startsWith('Week 1 (')).toBe(true);
    }

    // 3. Cash Drawer & Cash Flow Parity
    const drawer = computeCashDrawerSummary(s.openingCash, s.openingBank, s.ledgerEntries, s.expenses);
    const cashTxns = computeCashFlowTransactions(
      s.openingCash,
      s.openingBank,
      s.ledgerEntries,
      s.expenses
    );
    const latestCashBal =
      cashTxns.length > 0 ? cashTxns[cashTxns.length - 1].runningCash : s.openingCash;
    const latestBankBal =
      cashTxns.length > 0 ? cashTxns[cashTxns.length - 1].runningBank : s.openingBank;
    expect(drawer.cashInDrawer).toBe(latestCashBal);
    expect(drawer.bankBalance).toBe(latestBankBal);

    // 4. Device Delete & Passwordless Admin Approval
    useErpStore.getState().setOperatorRole('admin1');
    const reqDev = useErpStore.getState().requestNewDeviceAccess({
      deviceName: 'Test Counter PC',
      requestedRole: 'counter',
      requestedBy: 'Saad',
    });
    expect(reqDev.ok).toBe(true);
    const createdDev = useErpStore
      .getState()
      .registeredDevices.find((d) => d.deviceName === 'Test Counter PC')!;
    expect(createdDev).toBeDefined();
    const appDev = await useErpStore.getState().decideDeviceAccess(createdDev.id, 'active');
    expect(appDev.ok).toBe(true);
    const currentDevId = useErpStore.getState().currentDeviceId;
    const blockSelf = useErpStore.getState().deleteDevice(currentDevId);
    expect(blockSelf.ok).toBe(false);
    const otherDev = useErpStore
      .getState()
      .registeredDevices.find((d) => d.id !== currentDevId)!;
    expect(otherDev).toBeDefined();
    const delDev = useErpStore.getState().deleteDevice(otherDev.id);
    expect(delDev.ok).toBe(true);
    expect(useErpStore.getState().registeredDevices.some((d) => d.id === otherDev.id)).toBe(false);

    // 5. Named Walk-In Return & Recipientless WhatsApp URL
    const walkInCust = useErpStore.getState().customers.find((c) => c.isWalking)!;
    expect(walkInCust).toBeDefined();
    const sellProd = useErpStore
      .getState()
      .products.find((p) => Object.values(p.stockByGodam).some((q) => q >= 1))!;
    const availWh = pickBestGodam(sellProd, useErpStore.getState().warehouses);
    const walkInRet = useErpStore.getState().processInvoiceReturn({
      customerId: walkInCust.id,
      walkInName: 'Bilal Radiator Works',
      productId: sellProd.id,
      godam: availWh,
      qty: 1,
      returnUnitAmount: Math.max(100, sellProd.sellPrice - 200),
      refundMethod: 'Cash',
      reason: 'Size exchange',
      isLeak: false,
    });
    expect(walkInRet.ok).toBe(true);
    const retEntry = useErpStore
      .getState()
      .ledgerEntries.find((l) => l.entryType === 'Return' && l.partyName.includes('Bilal Radiator Works'));
    expect(retEntry).toBeDefined();

    const waUrl = buildWhatsAppUrl('Hello Umair Autos');
    expect(waUrl.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    expect(waUrl).not.toContain('phone=');
  });

  it('enforces API no-store headers, Origin/CSRF guard, strict CORS allowlist, and scoped 7MB image bodyLimit', async () => {
    const healthRes = await erpApp.request('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('cache-control')).toContain('no-store');
    expect(healthRes.headers.get('pragma')).toBe('no-cache');

    // Verify Origin/CSRF guard logic directly (happy-dom Request strips forbidden Origin/Sec-Fetch-Site headers)
    expect(isTrustedRequestOrigin('POST', { origin: 'https://evil.example' }).ok).toBe(false);
    expect(isTrustedRequestOrigin('POST', { origin: 'https://maximerp.vercel.app' }).ok).toBe(false);
    expect(isTrustedRequestOrigin('POST', { secFetchSite: 'cross-site' }).ok).toBe(false);
    expect(isTrustedRequestOrigin('POST', { referer: 'https://evil.example/hack' }).ok).toBe(false);
    expect(isTrustedRequestOrigin('POST', { origin: 'https://umairautoserp.vercel.app' }).ok).toBe(true);
    expect(isTrustedRequestOrigin('GET', { origin: 'https://evil.example' }).ok).toBe(true);

    const oversizePadding = 'x'.repeat(1_150_000);
    const stdLimitRes = await erpApp.request('/api/erp/invoices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pad: oversizePadding }),
    });
    expect(stdLimitRes.status).toBe(413);

    const imgLimitRes = await erpApp.request('/api/erp/brands/extract-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: oversizePadding, mimeType: 'image/png' }),
    });
    expect(imgLimitRes.status).not.toBe(413);
    expect([401, 503]).toContain(imgLimitRes.status);
  });

  it('supports Supplier Khata lifecycle, direct invoiceId payment settlement, and finType auto-named SKUs', () => {
    const store = useErpStore.getState();
    store.resetDemoData();
    store.setOperatorRole('admin1');

    // 1. Add Supplier -> Receive Batch bills supplier -> Statement -> Supplier Payment reduces payable
    const supRes = store.addSupplier({
      vendorName: 'Karachi Brass Works',
      phone: '0300-1112233',
      city: 'Karachi',
      openingPayable: 10000,
    });
    expect(supRes.ok).toBe(true);
    const createdSup = useErpStore
      .getState()
      .suppliers.find((s) => s.vendorName === 'Karachi Brass Works')!;
    expect(createdSup).toBeDefined();

    const prod = useErpStore.getState().products[0];
    const batchRes = useErpStore.getState().receiveBatchInvoice({
      supplierId: createdSup.id,
      supplierName: createdSup.vendorName,
      godam: '1FA',
      date: '2026-12-20',
      referenceNo: 'DC-900',
      lines: [{ productId: prod.id, qty: 2, unitCost: 20000 }],
    });
    expect(batchRes.ok).toBe(true);

    const balAfterBill = computeSupplierBalance(createdSup, useErpStore.getState().ledgerEntries);
    expect(balAfterBill.totalBilled).toBe(50000);
    expect(balAfterBill.netPayable).toBe(50000);

    const stmt = computeSupplierRunningStatement(createdSup, useErpStore.getState().ledgerEntries);
    expect(stmt.rows.some((r) => r.entry.entryType === 'Bill' && r.entry.credit === 40000)).toBe(true);

    const paySupRes = useErpStore.getState().recordSupplierPayment({
      supplierId: createdSup.id,
      amount: 15000,
      method: 'Bank',
      date: '2026-12-20',
      note: 'IBFT partial settle',
    });
    expect(paySupRes.ok).toBe(true);
    const balAfterPay = computeSupplierBalance(createdSup, useErpStore.getState().ledgerEntries);
    expect(balAfterPay.netPayable).toBe(35000);

    // 2. Direct recordPayment with invoiceId settles credit customer (with opening balance) & named walk-in
    const custRes = useErpStore.getState().addCustomer('Al-Madina Motors', 'Karachi', 25000, '0321-0009999');
    expect(custRes.ok).toBe(true);
    const creditCust = useErpStore
      .getState()
      .customers.find((c) => c.name === 'Al-Madina Motors')!;
    const sellProd = useErpStore
      .getState()
      .products.find((p) => Object.values(p.stockByGodam).some((q) => q >= 2))!;
    const wh = pickBestGodam(sellProd, useErpStore.getState().warehouses);

    const creditInvRes = useErpStore.getState().createInvoice({
      customerId: creditCust.id,
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: '2026-12-20',
      dueDate: '2026-12-25',
      lines: [
        {
          productId: sellProd.id,
          godam: wh,
          unitMode: 'pc',
          qty: 1,
          weightKg: sellProd.kgPerPc,
          sellRate: 30000,
        },
      ],
    });
    expect(creditInvRes.ok).toBe(true);
    const creditInv = useErpStore.getState().invoices[0];
    const settleCredit = useErpStore.getState().recordPayment({
      customerId: creditCust.id,
      invoiceId: creditInv.id,
      amount: 30000,
      method: 'Cash',
      entryType: 'Payment',
      date: '2026-12-20',
      note: `Settled ${creditInv.id}`,
    });
    expect(settleCredit.ok).toBe(true);

    const walkInCust = useErpStore.getState().customers.find((c) => c.isWalking)!;
    const walkInInvRes = useErpStore.getState().createInvoice({
      customerId: walkInCust.id,
      walkInName: 'Tariq Auto Store',
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: '2026-12-20',
      dueDate: '2026-12-20',
      lines: [
        {
          productId: sellProd.id,
          godam: wh,
          unitMode: 'pc',
          qty: 1,
          weightKg: sellProd.kgPerPc,
          sellRate: 28000,
        },
      ],
    });
    expect(walkInInvRes.ok).toBe(true);
    const walkInInv = useErpStore.getState().invoices[0];
    const settleWalkIn = useErpStore.getState().recordPayment({
      customerId: walkInCust.id,
      invoiceId: walkInInv.id,
      amount: 28000,
      method: 'Cash',
      entryType: 'Payment',
      date: '2026-12-20',
      note: `Settled ${walkInInv.id}`,
    });
    expect(settleWalkIn.ok).toBe(true);

    const aging = computeInvoiceAgingSummary({
      invoices: useErpStore.getState().invoices,
      customers: useErpStore.getState().customers,
      ledgerEntries: useErpStore.getState().ledgerEntries,
      referenceDate: '2026-12-20',
    });
    expect(aging.invoiceStatuses[creditInv.id].balanceDue).toBe(0);
    expect(aging.invoiceStatuses[creditInv.id].status).toBe('paid');
    expect(aging.invoiceStatuses[walkInInv.id].balanceDue).toBe(0);
    expect(aging.invoiceStatuses[walkInInv.id].status).toBe('paid');

    // 3. addProduct with finType & omitted name auto-composes name and preserves finType
    const addProdRes = useErpStore.getState().addProduct({
      sku: 'KI-3125',
      brand: 'King',
      size: '31*25',
      rows: '5',
      finType: 'ZigZag',
      avgCost: 34000,
      sellPrice: 38000,
      initialGodam: '1FA',
      initialQty: 3,
    });
    expect(addProdRes.ok).toBe(true);
    const createdProd = useErpStore.getState().products.find((p) => p.sku === 'KI-3125')!;
    expect(createdProd).toBeDefined();
    expect(createdProd.finType).toBe('ZigZag');
    expect(createdProd.name).toContain('31*25');
  });

  it('verifies all P0 accounting bug fixes, draft->posted->void rollback, calendar-day avg sales, route RBAC, and format helpers', () => {
    // Format helpers
    expect(formatPkr(28111000)).toBe('Rs 28,111,000');
    expect(pluralize(1, 'bill')).toBe('1 bill');
    expect(pluralize(3, 'bill')).toBe('3 bills');
    expect(formatRowsLabel('3 RowR')).toBe('3 Row');
    expect(formatRowsLabel('5R')).toBe('5 Row');

    // Route RBAC & Counter hard privacy lock
    expect(isRouteAllowedForRole('counter', '/')).toBe(true);
    expect(isRouteAllowedForRole('counter', '/admin')).toBe(false);
    expect(isRouteAllowedForRole('counter', '/accountant/customers')).toBe(false);
    expect(isRouteAllowedForRole('accountant', '/accountant/expenses')).toBe(true);
    expect(isRouteAllowedForRole('accountant', '/admin1')).toBe(false);
    expect(defaultHomeForRole('counter')).toBe('/counter/bills');
    expect(defaultHomeForRole('accountant')).toBe('/accountant/ledger');
    expect(defaultHomeForRole('admin1')).toBe('/admin1');
    expect(defaultHomeForRole('admin2')).toBe('/admin2');
    expect(canSeeProfit('counter')).toBe(false);

    const store = useErpStore.getState();
    store.setOperatorRole('admin1');
    store.resetDemoData();
    const s0 = useErpStore.getState();

    // Bug #1: Aging total Receivables === sum of computeCustomerBalance().netReceivable
    const aging = computeInvoiceAgingSummary({
      invoices: s0.invoices,
      customers: s0.customers,
      ledgerEntries: s0.ledgerEntries,
      referenceDate: '2026-12-30',
    });
    const sumNetReceivable = s0.customers.reduce(
      (sum, c) => sum + computeCustomerBalance(c, s0.ledgerEntries).netReceivable,
      0
    );
    expect(aging.totalUnpaid).toBe(sumNetReceivable);

    // Bug #2: Overpayment strictly rejected on invoice, customer, and supplier settlements
    const party = s0.customers.find((c) => !c.isWalking)!;
    const sellProd = s0.products.find((p) => Object.values(p.stockByGodam).some((q) => q >= 2))!;
    const wh = pickBestGodam(sellProd, s0.warehouses);
    const startStock = sellProd.stockByGodam[wh] ?? 0;

    // Draft does NOT deduct stock
    const draftRes = store.createInvoice({
      customerId: party.id,
      status: 'draft',
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: '2026-12-30',
      lines: [{ productId: sellProd.id, godam: wh, unitMode: 'pc', qty: 1, weightKg: 0, sellRate: 27000 }],
    });
    expect(draftRes.ok && draftRes.invoice?.status === 'draft').toBe(true);
    expect(
      useErpStore.getState().products.find((p) => p.id === sellProd.id)?.stockByGodam[wh]
    ).toBe(startStock);

    // Posting draft deducts stock
    const draftId = draftRes.ok ? draftRes.invoice!.id : '';
    const postRes = useErpStore.getState().postDraftInvoice(draftId);
    expect(postRes.ok).toBe(true);
    expect(
      useErpStore.getState().products.find((p) => p.id === sellProd.id)?.stockByGodam[wh]
    ).toBe(startStock - 1);

    // Attempting overpayment on Rs 27,000 bill must reject
    const overpayRes = useErpStore.getState().recordPayment({
      customerId: party.id,
      invoiceId: draftId,
      amount: 96000,
      method: 'Cash',
      entryType: 'Payment',
      date: '2026-12-30',
      note: 'Attempt overpayment',
    });
    expect(overpayRes.ok).toBe(false);

    // Voiding posted bill restores stock & reverses ledger + cash
    const cashBeforeVoid = computeCashDrawerSummary(
      useErpStore.getState().openingCash,
      useErpStore.getState().openingBank,
      useErpStore.getState().ledgerEntries,
      useErpStore.getState().expenses
    ).cashInDrawer;
    const payPart = useErpStore.getState().recordPayment({
      customerId: party.id,
      invoiceId: draftId,
      amount: 5000,
      method: 'Cash',
      entryType: 'Payment',
      date: '2026-12-30',
      note: 'Partial cash payment',
    });
    expect(payPart.ok).toBe(true);
    const voidRes = useErpStore.getState().voidInvoice(draftId, 'Customer cancelled');
    expect(voidRes.ok).toBe(true);
    expect(
      useErpStore.getState().products.find((p) => p.id === sellProd.id)?.stockByGodam[wh]
    ).toBe(startStock);
    const drawerAfterVoid = computeCashDrawerSummary(
      useErpStore.getState().openingCash,
      useErpStore.getState().openingBank,
      useErpStore.getState().ledgerEntries,
      useErpStore.getState().expenses
    );
    expect(drawerAfterVoid.cashInDrawer).toBe(cashBeforeVoid);
    expect(drawerAfterVoid.cashReversals).toBeGreaterThanOrEqual(5000);
    const agingAfterVoid = computeInvoiceAgingSummary({
      invoices: useErpStore.getState().invoices,
      customers: useErpStore.getState().customers,
      ledgerEntries: useErpStore.getState().ledgerEntries,
      referenceDate: '2026-12-30',
    });
    const partyAgingAfter = agingAfterVoid.customerAgingRows.find((r) => r.customer.id === party.id)!;
    expect(partyAgingAfter.current).toBe(0);
    expect(partyAgingAfter.netReceivable).toBe(computeCustomerBalance(party, useErpStore.getState().ledgerEntries).netReceivable);

    // Bug #5: Supplier payable statement is never empty
    const sup = useErpStore.getState().suppliers[0];
    const supStmt = computeSupplierRunningStatement(sup, useErpStore.getState().ledgerEntries);
    expect(supStmt.rows.length).toBeGreaterThan(0);

    // Calendar-day Avg Sales / Day across 10-day range
    const series10 = computePeriodProfitSeries({
      invoices: [
        {
          id: 'INV-T1',
          date: '2026-12-01',
          customerId: party.id,
          customerName: party.name,
          isWalking: false,
          status: 'posted',
          paymentMethod: 'Cash',
          paidAmount: 100000,
          subtotal: 100000,
          totalProfit: 20000,
          lines: [],
        },
      ],
      expenses: [],
      ledgerEntries: [],
      granularity: 'daily',
      startDate: '2026-12-01',
      endDate: '2026-12-10',
    });
    expect(series10.averages.avgSales).toBe(10000);
  });

  it('maintains strict version parity across package.json, Tauri config, Cargo.toml, and public/version.json', () => {
    const root = path.resolve(process.cwd());
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string };
    const tauri = JSON.parse(
      fs.readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')
    ) as { version: string; bundle: { createUpdaterArtifacts: boolean }; plugins: { updater: { endpoints: string[]; pubkey: string } } };
    const cargo = fs.readFileSync(path.join(root, 'src-tauri', 'Cargo.toml'), 'utf8');
    const cargoVer = (cargo.split(/\n\[/)[0] || cargo).match(/^version\s*=\s*"([^"]+)"/m)?.[1];
    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, 'public', 'version.json'), 'utf8')
    ) as { version: string; minRequiredVersion: string; releaseNotes?: string };

    expect(pkg.version).toBe(CURRENT_APP_VERSION);
    expect(tauri.version).toBe(CURRENT_APP_VERSION);
    expect(cargoVer).toBe(CURRENT_APP_VERSION);
    expect(manifest.version).toBe(CURRENT_APP_VERSION);
    expect(tauri.bundle.createUpdaterArtifacts).toBe(true);
    expect(tauri.plugins.updater.endpoints.length).toBeGreaterThan(0);
    expect(tauri.plugins.updater.pubkey.length).toBeGreaterThan(40);
  });

  it('handles semantic version comparison, v-prefix normalization, and downgrade protection', () => {
    expect(compareVersions('v2.0.0', '2.0.0')).toBe(0);
    expect(compareVersions('2.0.0', '2.0.1')).toBe(-1);
    expect(compareVersions('2.1.0', '2.0.9')).toBe(1);
    expect(isVersionOutdated('2.0.0', '2.0.1')).toBe(true);
    expect(isVersionOutdated('2.0.1', '2.0.0')).toBe(false);
    expect(isVersionOutdated('2.0.0', '2.0.0')).toBe(false);
  });

  it('allows Tauri desktop origins on state-changing API calls while blocking untrusted cross-site origins', () => {
    expect(
      isTrustedRequestOrigin('POST', {
        origin: 'http://tauri.localhost',
        secFetchSite: 'cross-site',
      }).ok
    ).toBe(true);
    expect(
      isTrustedRequestOrigin('POST', {
        origin: 'tauri://localhost',
        secFetchSite: 'cross-site',
      }).ok
    ).toBe(true);
    expect(
      isTrustedRequestOrigin('POST', {
        origin: 'https://tauri.localhost',
        secFetchSite: 'cross-site',
      }).ok
    ).toBe(true);
    expect(
      isTrustedRequestOrigin('POST', {
        origin: 'https://evil.example.com',
        secFetchSite: 'cross-site',
      }).ok
    ).toBe(false);
    expect(
      isTrustedRequestOrigin('POST', {
        origin: 'https://evil.example.com',
      }).ok
    ).toBe(false);
  });

  it('enforces strict role-prefixed URL routing across /admin1, /admin2, /counter, and /accountant', () => {
    expect(resolveRoleRoute('/admin', 'admin1').canonicalPath).toBe('/admin1');
    expect(resolveRoleRoute('/admin1', 'admin1').canonicalPath).toBe('/admin1');
    expect(resolveRoleRoute('/admin/bills/new', 'admin1').allowed).toBe(true);
    expect(resolveRoleRoute('/admin/stock/receive', 'admin1').stockTab).toBe('intake');
    expect(resolveRoleRoute('/admin/ledger/suppliers', 'admin1').ledgerTab).toBe('payables');
    expect(resolveRoleRoute('/admin/approvals', 'admin1').nav).toBe('approvals');
    expect(resolveRoleRoute('/admin/setup', 'admin1').nav).toBe('setup');

    // Counter denied from admin, accountant, receive batch, and aging
    for (const denied of ['/admin', '/admin/setup', '/accountant/ledger', '/counter/stock/receive', '/counter/bills/aging']) {
      const r = resolveRoleRoute(denied, 'counter');
      expect(r.allowed).toBe(false);
      expect(r.canonicalPath).toBe('/counter/bills');
    }
    expect(resolveRoleRoute('/counter/cash', 'counter').allowed).toBe(true);
    expect(resolveRoleRoute('/counter/stock/godowns', 'counter').stockTab).toBe('godams');

    // Accountant denied from admin, counter bill builder, stock, and approvals
    for (const denied of ['/admin', '/counter/bills/new', '/accountant/stock', '/accountant/approvals']) {
      const r = resolveRoleRoute(denied, 'accountant');
      expect(r.allowed).toBe(false);
      expect(r.canonicalPath).toBe('/accountant/ledger');
    }
    expect(resolveRoleRoute('/accountant/ledger/suppliers', 'accountant').ledgerTab).toBe('payables');
    expect(resolveRoleRoute('/accountant/reports', 'accountant').allowed).toBe(true);
  });

  it('filters global / slash commands strictly by role and detects restricted attempts', () => {
    const adminCmds = getSlashCommandsForRole('admin1').map((c) => c.command);
    const counterCmds = getSlashCommandsForRole('counter').map((c) => c.command);
    const accountantCmds = getSlashCommandsForRole('accountant').map((c) => c.command);

    expect(adminCmds).toContain('/admin1');
    expect(adminCmds).toContain('/admin2');
    expect(adminCmds).toContain('/receive');
    expect(adminCmds).toContain('/approvals');
    expect(adminCmds).toContain('/setup');

    for (const forbidden of ['/admin1', '/admin2', '/approvals', '/setup', '/reports', '/ledger', '/receive', '/transfer', '/new-sku', '/add-brand', '/add-godown']) {
      expect(counterCmds).not.toContain(forbidden);
    }
    expect(findRestrictedSlashMatch('/admin', 'counter')).not.toBeNull();
    expect(findRestrictedSlashMatch('/setup', 'counter')).not.toBeNull();
    expect(findRestrictedSlashMatch('/cash', 'counter')).toBeNull();

    for (const forbidden of ['/admin', '/approvals', '/setup', '/stock', '/receive', '/transfer']) {
      expect(accountantCmds).not.toContain(forbidden);
    }
    expect(findRestrictedSlashMatch('/admin', 'accountant')).not.toBeNull();
    expect(findRestrictedSlashMatch('/receive', 'accountant')).not.toBeNull();
    expect(findRestrictedSlashMatch('/suppliers', 'accountant')).toBeNull();
  });

  it('validates private LAN printer IPs (SSRF protection) and builds leak-free 80mm receipt lines', () => {
    expect(isPrivateLanIpv4('192.168.1.100')).toBe(true);
    expect(isPrivateLanIpv4('127.0.0.1')).toBe(true);
    expect(isPrivateLanIpv4('10.0.0.5')).toBe(true);
    expect(isPrivateLanIpv4('172.16.0.10')).toBe(true);
    expect(isPrivateLanIpv4('8.8.8.8')).toBe(false);
    expect(isPrivateLanIpv4('169.254.169.254')).toBe(false);
    expect(saveLanPrinterConfig({ ip: '8.8.8.8', port: 9100 }).ok).toBe(false);
    expect(saveLanPrinterConfig({ ip: '192.168.1.50', port: 9100 }).ok).toBe(true);

    const sampleInvoice = useErpStore.getState().invoices[0];
    const shop = useErpStore.getState().shopSettings;
    const lines = buildEscPosReceiptLines(sampleInvoice, shop);
    const joined = lines.join('\n');
    expect(joined).toContain(shop.shopName.toUpperCase());
    expect(joined).toContain('Total Pieces');
    expect(joined).toContain('GRAND TOTAL');
    expect(joined.toLowerCase()).not.toContain('avg cost');
    expect(joined.toLowerCase()).not.toContain('profit');
  });

  it('formats readable amount-in-words with Lakh/Crore shorthand and warns on absurd typos', () => {
    expect(formatAmountInWordsReadable(0)).toBe('');
    expect(formatAmountInWordsReadable(-500)).toBe('');
    expect(formatAmountInWordsReadable(34000)).toBe('Thirty-Four Thousand Rupees');
    expect(formatAmountInWordsReadable(340000)).toContain('3.40 Lakh');
    expect(formatAmountInWordsReadable(15000000)).toContain('1.50 Crore');
    expect(formatAmountInWordsReadable(5_000_000_000_000)).toContain('recheck digits');
  });

  it('enforces Admin 1 RBAC and atomic stock transfer on removeWarehouse', () => {
    const store = useErpStore.getState();
    store.resetDemoData();
    useErpStore.setState({ operatorRole: 'admin1' });

    const added = useErpStore.getState().addWarehouse({ code: 'TST', name: 'Test Yard' });
    expect(added.ok).toBe(true);

    // Move 2 pcs of the first product into TST
    const firstProd = useErpStore.getState().products.find((p) => (p.stockByGodam['1FA'] || 0) >= 2)!;
    const orig1Fa = firstProd.stockByGodam['1FA'] || 0;
    const tr = useErpStore.getState().transferStock({
      productId: firstProd.id,
      fromGodam: '1FA',
      toGodam: 'TST',
      qty: 2,
    });
    expect(tr.ok).toBe(true);

    // Non-admin1 roles cannot remove warehouses
    for (const role of ['admin2', 'accountant', 'counter'] as const) {
      useErpStore.setState({ operatorRole: role });
      const denied = useErpStore.getState().removeWarehouse('TST', '1FA');
      expect(denied.ok).toBe(false);
    }

    // Admin 1 cannot delete a non-empty warehouse without destination
    useErpStore.setState({ operatorRole: 'admin1' });
    const blocked = useErpStore.getState().removeWarehouse('TST');
    expect(blocked.ok).toBe(false);

    // Admin 1 moves stock back and deletes TST cleanly
    const removed = useErpStore.getState().removeWarehouse('TST', '1FA');
    expect(removed.ok).toBe(true);
    expect(useErpStore.getState().warehouses.some((w) => w.id === 'TST')).toBe(false);
    const updatedProd = useErpStore.getState().products.find((p) => p.id === firstProd.id)!;
    expect(updatedProd.stockByGodam['1FA']).toBe(orig1Fa);
    expect(updatedProd.stockByGodam['TST']).toBeUndefined();
  });

  it('normalizes Cashier-stripped undefined cost/profit fields during hydrateFromCloud', () => {
    const store = useErpStore.getState();
    store.resetDemoData();
    useErpStore.setState({ pendingSyncCount: 0 });
    const s0 = useErpStore.getState();
    const sampleProd = s0.products[0];
    const sampleInv = s0.invoices[0];

    const strippedProd = { ...sampleProd, avgCost: undefined as unknown as number };
    const strippedInv = {
      ...sampleInv,
      totalProfit: undefined as unknown as number,
      lines: sampleInv.lines.map((l) => ({
        ...l,
        avgCostSnapshot: undefined as unknown as number,
        lineProfit: undefined as unknown as number,
      })),
    };

    useErpStore.getState().hydrateFromCloud({
      products: [strippedProd],
      invoices: [strippedInv],
    });

    const after = useErpStore.getState();
    expect(after.products[0].avgCost).toBe(0);
    expect(() => after.products[0].avgCost.toLocaleString()).not.toThrow();
    expect(Number.isFinite(getStockValuation(after.products).totalAmount)).toBe(true);
    expect(after.invoices[0].totalProfit).toBe(0);
    expect(() => after.invoices[0].totalProfit.toLocaleString()).not.toThrow();
    expect(after.invoices[0].lines[0].avgCostSnapshot).toBe(0);
    expect(after.invoices[0].lines[0].lineProfit).toBe(0);
  });

  it('reconciles aging totals with legacy paid invoices without ledger Bill rows and residual debits', () => {
    const customers = [
      {
        id: 'c-kor',
        name: 'Korangi Radiator Works',
        phone: '',
        city: 'Karachi',
        isWalking: false,
        openingReceivable: 68000,
      },
      {
        id: 'c-sher',
        name: 'Shershah Heavy Fleet',
        phone: '',
        city: 'Karachi',
        isWalking: false,
        openingReceivable: 0,
      },
    ];
    const invoices: Invoice[] = [
      {
        id: 'INV-1045',
        date: '2026-11-30',
        customerId: 'c-kor',
        customerName: 'Korangi Radiator Works',
        isWalking: false,
        status: 'posted',
        paymentMethod: 'Cash',
        paidAmount: 395000,
        subtotal: 395000,
        totalProfit: 50000,
        deviceName: 'Counter',
        lines: [],
      },
      {
        id: 'INV-1042',
        date: '2026-11-29',
        customerId: 'c-sher',
        customerName: 'Shershah Heavy Fleet',
        isWalking: false,
        status: 'posted',
        paymentMethod: 'Credit',
        paidAmount: 258000,
        subtotal: 265000,
        totalProfit: 20000,
        deviceName: 'Counter',
        lines: [],
      },
    ];
    const ledgerEntries: LedgerEntry[] = [
      {
        id: 'l-bill-1042',
        date: '2026-11-29',
        partyId: 'c-sher',
        partyName: 'Shershah Heavy Fleet',
        partyType: 'Customer',
        entryType: 'Bill',
        method: 'Ledger',
        debit: 265000,
        credit: 0,
        note: 'INV-1042',
      },
      {
        id: 'l-pay-1042',
        date: '2026-12-01',
        partyId: 'c-sher',
        partyName: 'Shershah Heavy Fleet',
        partyType: 'Customer',
        entryType: 'Payment',
        method: 'Bank',
        debit: 0,
        credit: 258000,
        note: 'Settlement against INV-1042',
      },
      {
        id: 'l-rev-sher',
        date: '2026-12-20',
        partyId: 'c-sher',
        partyName: 'Shershah Heavy Fleet',
        partyType: 'Customer',
        entryType: 'Cash Reversal',
        method: 'Cash',
        debit: 5000,
        credit: 0,
        note: 'Cash reversal',
      },
    ];

    const aging = computeInvoiceAgingSummary({
      invoices,
      customers,
      ledgerEntries,
      referenceDate: '2027-01-01',
    });

    // Legacy INV-1045 without a ledger Bill entry respects paidAmount -> paid (0 due)
    expect(aging.invoiceStatuses['INV-1045'].status).toBe('paid');
    expect(aging.invoiceStatuses['INV-1045'].balanceDue).toBe(0);
    // Shershah: 7,000 from INV-1042 + 5,000 Cash Reversal (12 days old -> overdue)
    // Korangi: 68,000 opening receivable -> overdue
    expect(aging.totalUnpaid).toBe(80000);
    expect(aging.overdueAmount + aging.currentDueAmount).toBe(aging.totalUnpaid);
    expect(aging.currentDueAmount).toBe(0);
    expect(aging.currentDueCount).toBe(0);
    expect(aging.overdueAmount).toBe(80000);
    expect(aging.overdueCount).toBe(3);
  });

  it('syncs POST_DRAFT_INVOICE, APPROVAL_UNDO, ALERT_READ, ALERTS_READ_ALL and resets bootstrap ETag cache cleanly', async () => {
    // 1. KIND_ENDPOINT_MAP covers all new v2.2.6 live sync endpoints
    expect(KIND_ENDPOINT_MAP.POST_DRAFT_INVOICE).toBe('/api/erp/invoices/post');
    expect(KIND_ENDPOINT_MAP.APPROVAL_UNDO).toBe('/api/erp/approvals/undo');
    expect(KIND_ENDPOINT_MAP.ALERT_READ).toBe('/api/erp/alerts/read');
    expect(KIND_ENDPOINT_MAP.ALERTS_READ_ALL).toBe('/api/erp/alerts/read-all');

    await clearSyncQueue();
    const store = useErpStore.getState();
    store.resetDemoData();
    useErpStore.setState({ operatorRole: 'admin1', pendingSyncCount: 0 });

    // 2. postDraftInvoice enqueues POST_DRAFT_INVOICE instead of duplicate INVOICE
    const s0 = useErpStore.getState();
    const cust = s0.customers.find((c) => !c.isWalking)!;
    const prod = s0.products.find((p) => Object.values(p.stockByGodam).some((q) => q >= 2))!;
    const wh = pickBestGodam(prod, s0.warehouses);
    const draftRes = store.createInvoice({
      customerId: cust.id,
      status: 'draft',
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: getKarachiTodayIso(),
      lines: [{ productId: prod.id, godam: wh, unitMode: 'pc', qty: 1, weightKg: 0, sellRate: 25000 }],
    });
    expect(draftRes.ok).toBe(true);
    const draftId = draftRes.ok ? draftRes.invoice!.id : '';
    expect(draftId).toBeTruthy();
    await clearSyncQueue();

    const postRes = useErpStore.getState().postDraftInvoice(draftId);
    expect(postRes.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 30));
    const qAfterPost = await getPendingSyncQueue();
    expect(qAfterPost.some((m) => m.kind === 'POST_DRAFT_INVOICE')).toBe(true);
    expect(qAfterPost.some((m) => m.kind === 'INVOICE')).toBe(false);

    // 3. undoApprovalDecision enqueues APPROVAL_UNDO
    await clearSyncQueue();
    const reqRes = useErpStore.getState().createApprovalRequest({
      type: 'Price Change',
      title: `Rate test ${prod.sku}`,
      numericAmount: 29000,
      amountLabel: 'Rs 25,000 → Rs 29,000',
      targetPartyOrGodam: prod.sku,
      reason: 'Sync undo verification',
      requestedBy: 'Cashier',
      requesterRole: 'counter',
      productId: prod.id,
      previousCost: prod.avgCost,
      previousSellPrice: prod.sellPrice,
      requestedCost: prod.avgCost,
      requestedSellPrice: 29000,
    });
    expect(reqRes.ok).toBe(true);
    const aprId = useErpStore.getState().approvals[0].id;
    useErpStore.getState().decideApproval(aprId, 'approved');
    await clearSyncQueue();
    const undoRes = useErpStore.getState().undoApprovalDecision(aprId);
    expect(undoRes.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 30));
    const qAfterUndo = await getPendingSyncQueue();
    expect(qAfterUndo.some((m) => m.kind === 'APPROVAL_UNDO')).toBe(true);

    // 4. markAlertRead & markAllAlertsRead enqueue cloud sync mutations
    await clearSyncQueue();
    useErpStore.getState().markAlertRead('alr-test-1');
    useErpStore.getState().markAllAlertsRead();
    await new Promise((r) => setTimeout(r, 30));
    const qAfterAlerts = await getPendingSyncQueue();
    expect(qAfterAlerts.some((m) => m.kind === 'ALERT_READ')).toBe(true);
    expect(qAfterAlerts.some((m) => m.kind === 'ALERTS_READ_ALL')).toBe(true);

    // 5. resetBootstrapEtagCache is safe and callable
    expect(() => resetBootstrapEtagCache()).not.toThrow();
    await clearSyncQueue();
  });

  it('guards against any unguarded .toLocaleString() calls across src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const offenders: string[] = [];
    const scan = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scan(full);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(entry.name)) continue;
        if (entry.name.includes('.test.')) continue;
        if (full.endsWith(path.join('utils', 'format.ts'))) continue;
        const content = fs.readFileSync(full, 'utf8');
        if (/\.toLocaleString\s*\(/.test(content)) {
          offenders.push(path.relative(process.cwd(), full));
        }
      }
    };
    scan(srcRoot);
    expect(offenders).toEqual([]);
  });

  it('formats undefined, null, NaN, and valid numbers safely via fmtNum and formatPkr', () => {
    expect(fmtNum(undefined)).toBe('0');
    expect(fmtNum(null)).toBe('0');
    expect(fmtNum(Number.NaN)).toBe('0');
    expect(fmtNum(15000)).toBe('15,000');
    expect(formatPkr(undefined)).toBe('Rs 0');
    expect(formatPkr(null)).toBe('Rs 0');
    expect(formatPkr(Number.NaN)).toBe('Rs 0');
    expect(formatPkr(-2500)).toBe('-Rs 2,500');
  });

  it('normalizes undefined numeric fields across all collections during hydrateFromCloud', () => {
    useErpStore.setState({ pendingSyncCount: 0 });
    const s = useErpStore.getState();
    const baseProd = s.products[0];
    const baseCust = s.customers[0];
    const baseSup = s.suppliers[0];
    const baseBank = s.bankAccounts[0];
    useErpStore.getState().hydrateFromCloud({
      products: [
        {
          ...baseProd,
          avgCost: undefined as unknown as number,
          sellPrice: undefined as unknown as number,
          stockByGodam: { '1FA': undefined as unknown as number },
        },
      ],
      customers: [{ ...baseCust, openingReceivable: undefined as unknown as number }],
      suppliers: [
        {
          ...baseSup,
          totalBilled: undefined as unknown as number,
          totalPaid: undefined as unknown as number,
        },
      ],
      ledgerEntries: [
        {
          id: 'LED-NULL-TEST',
          date: '2027-01-01',
          partyId: baseCust.id,
          partyName: baseCust.name,
          partyType: 'Customer',
          entryType: 'Bill',
          method: 'Ledger',
          debit: undefined as unknown as number,
          credit: undefined as unknown as number,
          note: 'null check',
        },
      ],
      expenses: [
        {
          id: 'EX-NULL-TEST',
          date: '2027-01-01',
          title: 'Tea',
          category: 'Rent & Overhead',
          amount: undefined as unknown as number,
          method: 'Cash',
        },
      ],
      shifts: [
        {
          id: 'SH-NULL-TEST',
          date: '2027-01-01',
          operatorName: 'Cashier',
          expectedCash: undefined as unknown as number,
          countedCash: undefined as unknown as number,
          variance: undefined as unknown as number,
          bankTotal: undefined as unknown as number,
          note: '',
        },
      ],
      receivingBatches: [
        {
          id: 'RCV-NULL-TEST',
          date: '2027-01-01',
          supplierName: 'Test Supplier',
          godam: '1FA',
          totalQty: undefined as unknown as number,
          totalCost: undefined as unknown as number,
          lines: [
            {
              productId: baseProd.id,
              sku: baseProd.sku,
              brand: baseProd.brand,
              productName: baseProd.name,
              size: baseProd.size,
              qty: undefined as unknown as number,
              unitCost: undefined as unknown as number,
              lineTotal: undefined as unknown as number,
            },
          ],
        },
      ],
      bankAccounts: [{ ...baseBank, openingBalance: undefined as unknown as number }],
      openingCash: Number.NaN,
      openingBank: Number.NaN,
      openingPayable: Number.NaN,
    });
    const after = useErpStore.getState();
    expect(after.products[0].avgCost).toBe(0);
    expect(after.products[0].sellPrice).toBe(0);
    expect(after.products[0].stockByGodam['1FA']).toBe(0);
    expect(after.customers[0].openingReceivable).toBe(0);
    expect(after.suppliers[0].totalBilled).toBe(0);
    expect(after.suppliers[0].totalPaid).toBe(0);
    expect(after.ledgerEntries[0].debit).toBe(0);
    expect(after.ledgerEntries[0].credit).toBe(0);
    expect(after.expenses[0].amount).toBe(0);
    expect(after.shifts[0].countedCash).toBe(0);
    expect(after.receivingBatches[0].totalCost).toBe(0);
    expect(after.receivingBatches[0].lines[0].unitCost).toBe(0);
    expect(after.bankAccounts[0].openingBalance).toBe(0);
    expect(after.openingCash).toBe(0);
    expect(after.openingBank).toBe(0);
    expect(after.openingPayable).toBe(0);
  });

  it('hard-locks accountant and counter module scopes and compresses UUID vouchers', () => {
    const poisoned = {
      accountant: {
        modules: {
          dashboard: true,
          invoices: true,
          stock: true,
          ledgers: true,
          cash: true,
          reporting: true,
          setup: true,
        },
        viewProfitAndCost: true,
      },
      counter: {
        modules: {
          dashboard: true,
          invoices: true,
          stock: true,
          ledgers: true,
          cash: true,
          reporting: true,
          setup: true,
        },
        viewProfitAndCost: true,
      },
    };
    expect(canSeeModule('accountant', 'dashboard', poisoned)).toBe(false);
    expect(canSeeModule('accountant', 'invoices', poisoned)).toBe(false);
    expect(canSeeModule('accountant', 'stock', poisoned)).toBe(false);
    expect(canSeeModule('accountant', 'setup', poisoned)).toBe(false);
    expect(canSeeModule('accountant', 'ledgers', poisoned)).toBe(true);
    expect(canSeeModule('accountant', 'cash', poisoned)).toBe(true);
    expect(canSeeModule('accountant', 'reporting', poisoned)).toBe(true);

    expect(canSeeModule('counter', 'dashboard', poisoned)).toBe(false);
    expect(canSeeModule('counter', 'ledgers', poisoned)).toBe(false);
    expect(canSeeModule('counter', 'reporting', poisoned)).toBe(false);
    expect(canSeeModule('counter', 'setup', poisoned)).toBe(false);
    expect(canSeeModule('counter', 'invoices', poisoned)).toBe(true);
    expect(canSeeModule('counter', 'stock', poisoned)).toBe(true);
    expect(canSeeModule('counter', 'cash', poisoned)).toBe(true);

    expect(formatVoucherId('LG-P-5152A8D1-D6DC-4054-9044-498FFB99D29E')).toBe('LG-5152A8');
    expect(formatVoucherId('EX-SYNC-C99EA09F-1122-3344-5566-778899AABBCC')).toBe('EX-C99EA0');
    expect(formatVoucherId('INV-1050')).toBe('INV-1050');
  });
});
