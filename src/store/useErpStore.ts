import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { zustandIdbStorage } from '../utils/idbStorage';
import {
  ApprovalItem,
  CreateApprovalSchema,
  CreateInvoiceSchema,
  CreateProductSchema,
  CreateScheduleEventSchema,
  CreateWarehouseSchema,
  Customer,
  ExpenseEntrySchema,
  ExpenseRecord,
  GODAM_IDS,
  GodamId,
  InboundOrder,
  Invoice,
  InvoiceLine,
  LedgerEntry,
  OpeningBalanceSchema,
  OpeningStockUpdateSchema,
  OperatorRole,
  OwnerAlert,
  PaymentEntrySchema,
  Product,
  ScheduleEvent,
  ShiftClosing,
  ShiftClosingSchema,
  StockIntakeSchema,
  SupplierPayable,
  SupplierPaymentSchema,
  TransferStockSchema,
  UpdateProductPricingSchema,
  Warehouse,
} from '../schemas/erpSchemas';
import {
  INITIAL_APPROVALS,
  INITIAL_CUSTOMERS,
  INITIAL_EXPENSES,
  INITIAL_INBOUND_ORDERS,
  INITIAL_INVOICES,
  INITIAL_LEDGER_ENTRIES,
  INITIAL_PRODUCTS,
  INITIAL_SCHEDULE_EVENTS,
  INITIAL_SHIFTS,
  INITIAL_SUPPLIERS,
  INITIAL_WAREHOUSES,
} from '../data/seedData';
import { computeLineAmounts, computeWeightedAverageCost } from '../engine/costing';
import {
  checkGodamStockAvailability,
  getStockValuation,
  getTotalStock,
} from '../engine/inventory';
import { computeCashDrawerSummary } from '../engine/ledger';
import { getRegisteredDeviceName, setRegisteredDeviceName } from '../lib/apiClient';
import { broadcastSecurityEvent } from '../utils/authSecurity';
import { enqueueSyncMutation, flushSyncQueue, getPendingSyncQueue } from '../utils/safeSync';
import { FullErpBackupPayload, recordRollingSnapshot } from '../utils/autoBackup';
import { getKarachiTodayIso } from '../utils/date';
import {
  applyApprovalMutation,
  createAlertEntry,
  makeUniqueId,
  nextSequentialId,
  revertApprovalMutation,
} from './storeHelpers';

export type ActionResult =
  | { ok: true; message: string; invoice?: Invoice }
  | { ok: false; error: string };

interface ErpState {
  warehouses: Warehouse[];
  products: Product[];
  customers: Customer[];
  suppliers: SupplierPayable[];
  inboundOrders: InboundOrder[];
  shifts: ShiftClosing[];
  invoices: Invoice[];
  ledgerEntries: LedgerEntry[];
  expenses: ExpenseRecord[];
  approvals: ApprovalItem[];
  scheduleEvents: ScheduleEvent[];
  openingCash: number;
  openingBank: number;
  openingPayable: number;
  startDate: string;
  operatorRole: OperatorRole;
  deviceName: string;
  ownerAlerts: OwnerAlert[];
  pendingSyncCount: number;
  lastBackupAt: string | null;

  setOperatorRole: (role: OperatorRole) => void;
  setDeviceName: (name: string) => void;
  markAlertRead: (id: string) => void;
  markAllAlertsRead: () => void;
  refreshSyncCount: () => Promise<void>;
  runSyncFlush: () => Promise<{ flushed: number; remaining: number; status: string }>;

  addWarehouse: (input: {
    code: string;
    name: string;
    subtitle?: string;
    capacityBins?: number;
    accentColor?: string;
  }) => ActionResult;

  updateProductPricing: (input: {
    productId: string;
    avgCost: number;
    sellPrice: number;
  }) => ActionResult;

  addProduct: (input: {
    sku: string;
    brand: string;
    name: string;
    category: Product['category'];
    size: string;
    rows?: string;
    unitMode: Product['unitMode'];
    avgCost: number;
    sellPrice: number;
    kgPerPc: number;
    reorderPoint: number;
    initialGodam: GodamId;
    initialQty: number;
  }) => ActionResult;

  addStockIntake: (input: {
    productId: string;
    godam: GodamId;
    qty: number;
    unitCost: number;
    date: string;
  }) => ActionResult;

  transferStock: (input: {
    productId: string;
    fromGodam: GodamId;
    toGodam: GodamId;
    qty: number;
  }) => ActionResult;

  receiveInboundOrder: (inboundId: string) => ActionResult;

  createInvoice: (input: {
    customerId: string;
    paymentMethod: 'Cash' | 'Bank' | 'Credit';
    paidAmount: number;
    date: string;
    dueDate?: string;
    lines: {
      productId: string;
      godam: GodamId;
      unitMode: 'pc' | 'kg';
      qty: number;
      weightKg: number;
      sellRate: number;
    }[];
  }) => ActionResult;

  recordPayment: (input: {
    customerId: string;
    amount: number;
    method: 'Cash' | 'Bank';
    entryType: 'Payment' | 'Advance';
    date: string;
    note: string;
  }) => ActionResult;

  recordSupplierPayment: (input: {
    supplierId: string;
    amount: number;
    method: 'Cash' | 'Bank';
    date: string;
    note: string;
  }) => ActionResult;

  recordExpense: (input: {
    title: string;
    category: ExpenseRecord['category'];
    amount: number;
    method: 'Cash' | 'Bank';
    date: string;
  }) => ActionResult;

  recordShiftClosing: (input: {
    operatorName: string;
    countedCash: number;
    date: string;
    note: string;
  }) => ActionResult;

  updateOpeningBalances: (input: {
    openingCash: number;
    openingBank: number;
    openingPayable: number;
    startDate: string;
  }) => ActionResult;

  setOpeningStockForSku: (input: {
    productId: string;
    godam: GodamId;
    qty: number;
    avgCost: number;
  }) => ActionResult;

  addCustomer: (name: string, city: string, openingReceivable: number, phone?: string) => ActionResult;
  createApprovalRequest: (input: {
    type: ApprovalItem['type'];
    title: string;
    numericAmount: number;
    amountLabel: string;
    targetPartyOrGodam: string;
    reason: string;
    requestedBy: string;
    requesterRole: string;
    productId?: string;
    godam?: GodamId;
    toGodam?: GodamId;
    qty?: number;
    expenseCategory?: ExpenseRecord['category'];
  }) => ActionResult;
  decideApproval: (id: string, decision: 'approved' | 'rejected') => ActionResult;
  undoApprovalDecision: (id: string) => ActionResult;
  addScheduleEvent: (input: {
    date: string;
    title: string;
    category: ScheduleEvent['category'];
    partyOrGodam: string;
    amount: number;
  }) => ActionResult;
  toggleScheduleEventDone: (id: string) => void;
  bumpCalendarReminder: (id: string) => void;
  restoreFromBackup: (payload: FullErpBackupPayload) => ActionResult;
  hydrateFromCloud: (snapshot: Partial<FullErpBackupPayload> & {
    warehouses?: Warehouse[];
    approvals?: ApprovalItem[];
    inboundOrders?: InboundOrder[];
    scheduleEvents?: ScheduleEvent[];
    ownerAlerts?: OwnerAlert[];
  }) => void;
  resetDemoData: () => void;
}

const WAREHOUSE_ACCENT_PALETTE = ['#0f2a4d', '#0d7a4e', '#b45309', '#6d28d9', '#be123c', '#0369a1'];

export const useErpStore = create<ErpState>()(
  persist(
    (set, get) => ({
      warehouses: INITIAL_WAREHOUSES,
      products: INITIAL_PRODUCTS,
      customers: INITIAL_CUSTOMERS,
      suppliers: INITIAL_SUPPLIERS,
      inboundOrders: INITIAL_INBOUND_ORDERS,
      shifts: INITIAL_SHIFTS,
      invoices: INITIAL_INVOICES,
      ledgerEntries: INITIAL_LEDGER_ENTRIES,
      expenses: INITIAL_EXPENSES,
      approvals: INITIAL_APPROVALS,
      scheduleEvents: INITIAL_SCHEDULE_EVENTS,
      openingCash: 185000,
      openingBank: 420000,
      openingPayable: 115000,
      startDate: '2026-11-01',
      operatorRole: 'owner',
      deviceName: getRegisteredDeviceName(),
      ownerAlerts: [],
      pendingSyncCount: 0,
      lastBackupAt: null,

      setOperatorRole: (role) => {
        set({ operatorRole: role });
        broadcastSecurityEvent({
          type: 'ROLE_CHANGED',
          role,
          deviceName: get().deviceName,
          ts: Date.now(),
        });
      },

      setDeviceName: (name) => {
        const clean = setRegisteredDeviceName(name);
        set({ deviceName: clean });
      },

      markAlertRead: (id) =>
        set((s) => ({
          ownerAlerts: s.ownerAlerts.map((a) => (a.id === id ? { ...a, read: true } : a)),
        })),

      markAllAlertsRead: () =>
        set((s) => ({
          ownerAlerts: s.ownerAlerts.map((a) => ({ ...a, read: true })),
        })),

      refreshSyncCount: async () => {
        const q = await getPendingSyncQueue();
        set({ pendingSyncCount: q.length });
      },

      runSyncFlush: async () => {
        const res = await flushSyncQueue();
        set({ pendingSyncCount: res.remaining });
        return res;
      },

      addWarehouse: (raw) => {
        const parsed = CreateWarehouseSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid warehouse details' };
        }
        const d = parsed.data;
        const code = d.code.toUpperCase();
        const existing = get().warehouses;
        if (existing.some((w) => w.id.toUpperCase() === code || w.code.toUpperCase() === code)) {
          return { ok: false, error: `Warehouse code ${code} already exists` };
        }
        if (existing.some((w) => w.name.toLowerCase() === d.name.toLowerCase())) {
          return { ok: false, error: `Warehouse "${d.name}" already exists` };
        }
        const newWh: Warehouse = {
          id: code,
          code,
          name: d.name,
          subtitle: d.subtitle || `Karachi Warehouse · ${d.name}`,
          accentColor:
            d.accentColor || WAREHOUSE_ACCENT_PALETTE[existing.length % WAREHOUSE_ACCENT_PALETTE.length],
          capacityBins: d.capacityBins,
          cols: d.capacityBins >= 200 ? 20 : 15,
        };
        const state = get();
        set({
          warehouses: [...state.warehouses, newWh],
          products: state.products.map((p) => ({
            ...p,
            stockByGodam: { ...p.stockByGodam, [code]: p.stockByGodam[code] ?? 0 },
          })),
          ownerAlerts: [
            createAlertEntry({
              deviceName: state.deviceName,
              actorRole: state.operatorRole,
              title: `New warehouse added · ${newWh.code}`,
              detail: `${newWh.name} (${newWh.capacityBins} bays)`,
              refId: newWh.id,
            }),
            ...state.ownerAlerts,
          ].slice(0, 60),
        });
        void enqueueSyncMutation('ADD_WAREHOUSE', `Added ${newWh.code} · ${newWh.name}`, {
          code: newWh.code,
          name: newWh.name,
          subtitle: newWh.subtitle,
          capacityBins: newWh.capacityBins,
          accentColor: newWh.accentColor,
        }).then((count) => set({ pendingSyncCount: count }));

        return { ok: true, message: `Added warehouse ${newWh.code} · ${newWh.name}` };
      },

      updateProductPricing: (raw) => {
        const parsed = UpdateProductPricingSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid price details' };
        }
        const { productId, avgCost, sellPrice } = parsed.data;
        const target = get().products.find((p) => p.id === productId);
        if (!target) return { ok: false, error: 'Product not found' };

        set((s) => ({
          products: s.products.map((p) =>
            p.id === productId ? { ...p, avgCost, sellPrice } : p
          ),
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              title: `Rate updated · ${target.brand} ${target.name}`,
              detail: `Cost Rs ${avgCost.toLocaleString()} · Sell Rs ${sellPrice.toLocaleString()}`,
              refId: target.id,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        }));
        return {
          ok: true,
          message: `Updated ${target.brand} ${target.name} rates (Cost Rs ${avgCost.toLocaleString()} · Sell Rs ${sellPrice.toLocaleString()})`,
        };
      },

      addProduct: (raw) => {
        const parsed = CreateProductSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid product details' };
        }
        const d = parsed.data;
        if (get().products.some((p) => p.sku.toLowerCase() === d.sku.toLowerCase())) {
          return { ok: false, error: `SKU ${d.sku} already exists` };
        }
        const stockByGodam: Record<GodamId, number> = Object.fromEntries(
          get().warehouses.map((w) => [w.id, 0])
        );
        stockByGodam[d.initialGodam] = d.initialQty;
        const newProd: Product = {
          id: makeUniqueId('p'),
          sku: d.sku.toUpperCase(),
          brand: d.brand,
          name: d.name,
          category: d.category,
          size: d.size,
          rows: d.rows || undefined,
          unitMode: d.unitMode,
          avgCost: d.avgCost,
          sellPrice: d.sellPrice,
          kgPerPc: d.kgPerPc,
          reorderPoint: d.reorderPoint,
          stockByGodam,
          batches:
            d.initialQty > 0
              ? [
                  {
                    id: makeUniqueId('b'),
                    date: getKarachiTodayIso(),
                    godam: d.initialGodam,
                    qty: d.initialQty,
                    unitCost: d.avgCost,
                  },
                ]
              : [],
        };
        set((s) => ({ products: [newProd, ...s.products] }));
        return { ok: true, message: `Added ${newProd.brand} ${newProd.name} (${newProd.sku})` };
      },

      addStockIntake: (raw) => {
        const parsed = StockIntakeSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid stock intake' };
        }
        const { productId, godam, qty, unitCost, date } = parsed.data;
        const products = get().products;
        const target = products.find((p) => p.id === productId);
        if (!target) return { ok: false, error: 'Product not found' };

        const existingQty = getTotalStock(target);
        const newAvg = computeWeightedAverageCost(existingQty, target.avgCost, qty, unitCost);

        const state = get();
        set({
          products: products.map((p) =>
            p.id === productId
              ? {
                  ...p,
                  avgCost: newAvg,
                  stockByGodam: {
                    ...p.stockByGodam,
                    [godam]: (p.stockByGodam[godam] || 0) + qty,
                  },
                  batches: [
                    ...p.batches,
                    { id: makeUniqueId('b'), date, godam, qty, unitCost },
                  ],
                }
              : p
          ),
          ownerAlerts: [
            createAlertEntry({
              deviceName: state.deviceName,
              actorRole: state.operatorRole,
              title: `Stock intake +${qty} pcs -> ${godam}`,
              detail: `${target.brand} ${target.name} · New Avg Rs ${newAvg.toLocaleString()}`,
              refId: target.id,
            }),
            ...state.ownerAlerts,
          ].slice(0, 60),
        });

        void enqueueSyncMutation(
          'STOCK_INTAKE',
          `${target.sku} +${qty} into ${godam} @ Rs ${unitCost.toLocaleString()}`,
          { productId, godam, qty, unitCost, date }
        ).then((count) => set({ pendingSyncCount: count }));

        return {
          ok: true,
          message: `Added ${qty} pcs to ${godam}. New weighted avg cost: Rs ${newAvg.toLocaleString()}`,
        };
      },

      transferStock: (raw) => {
        const parsed = TransferStockSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid transfer' };
        }
        const { productId, fromGodam, toGodam, qty } = parsed.data;
        const products = get().products;
        const target = products.find((p) => p.id === productId);
        if (!target) return { ok: false, error: 'Product not found' };

        const available = target.stockByGodam[fromGodam] || 0;
        if (available < qty) {
          return {
            ok: false,
            error: `Insufficient stock in ${fromGodam}: ${available} available, ${qty} requested.`,
          };
        }

        const state = get();
        set({
          products: products.map((p) =>
            p.id === productId
              ? {
                  ...p,
                  stockByGodam: {
                    ...p.stockByGodam,
                    [fromGodam]: available - qty,
                    [toGodam]: (p.stockByGodam[toGodam] || 0) + qty,
                  },
                }
              : p
          ),
          ownerAlerts: [
            createAlertEntry({
              deviceName: state.deviceName,
              actorRole: state.operatorRole,
              title: `Godam Transfer ${qty} pcs (${fromGodam} -> ${toGodam})`,
              detail: `${target.brand} ${target.name} (${target.sku})`,
              refId: target.id,
            }),
            ...state.ownerAlerts,
          ].slice(0, 60),
        });

        void enqueueSyncMutation(
          'TRANSFER_GODAM',
          `${target.sku}: ${qty} pcs (${fromGodam} → ${toGodam})`,
          { productId, fromGodam, toGodam, qty }
        ).then((count) => set({ pendingSyncCount: count }));

        return {
          ok: true,
          message: `Transferred ${qty} pcs of ${target.brand} ${target.name} (${fromGodam} → ${toGodam})`,
        };
      },

      receiveInboundOrder: (inboundId) => {
        const order = get().inboundOrders.find((o) => o.id === inboundId);
        if (!order || order.status === 'Received') {
          return { ok: false, error: 'Inbound shipment already received or missing' };
        }
        const intakeRes = get().addStockIntake({
          productId: order.productId,
          godam: order.targetGodam,
          qty: order.qty,
          unitCost: order.unitCost,
          date: order.etaDate,
        });
        if (!intakeRes.ok) return intakeRes;

        set((s) => ({
          inboundOrders: s.inboundOrders.map((o) =>
            o.id === inboundId ? { ...o, status: 'Received' } : o
          ),
        }));
        return {
          ok: true,
          message: `Received ${order.id}: +${order.qty} into ${order.targetGodam}`,
        };
      },

      createInvoice: (raw) => {
        const parsed = CreateInvoiceSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid invoice data' };
        }
        const { customerId, paymentMethod, paidAmount, date, dueDate, lines } = parsed.data;
        const state = get();
        const customer = state.customers.find((c) => c.id === customerId);
        if (!customer) return { ok: false, error: 'Customer not found' };

        const workingStock = new Map<string, Record<GodamId, number>>();
        for (const p of state.products) {
          workingStock.set(p.id, { ...p.stockByGodam });
        }

        const builtLines: InvoiceLine[] = [];
        for (const line of lines) {
          const prod = state.products.find((p) => p.id === line.productId);
          if (!prod) return { ok: false, error: 'Selected product not found' };
          if (line.unitMode === 'kg' && line.weightKg <= 0) {
            return { ok: false, error: `Enter valid weight (kg) for ${prod.name}` };
          }

          const currentStock = workingStock.get(prod.id)!;
          const virtualProduct: Product = { ...prod, stockByGodam: currentStock };
          const check = checkGodamStockAvailability(
            virtualProduct,
            line.godam,
            line.qty,
            state.warehouses.map((w) => w.id)
          );
          if (!check.canFulfillFromSelected) {
            const altText =
              check.alternateGodams.length > 0
                ? ` Available in: ${check.alternateGodams
                    .map((a) => `${a.godam} (${a.available} pcs)`)
                    .join(', ')}.`
                : ' No alternate godam holds stock.';
            return {
              ok: false,
              error: `Insufficient stock in ${line.godam} for ${prod.brand} ${prod.name}: ${check.availableInSelected} available, ${line.qty} requested.${altText}`,
            };
          }

          currentStock[line.godam] = Math.max(0, (currentStock[line.godam] || 0) - line.qty);
          const amounts = computeLineAmounts({
            unitMode: line.unitMode,
            qty: line.qty,
            weightKg: line.unitMode === 'kg' ? Number(line.weightKg.toFixed(2)) : 0,
            sellRate: line.sellRate,
            avgCost: prod.avgCost,
          });
          builtLines.push({
            productId: prod.id,
            productName: prod.name,
            brand: prod.brand,
            size: prod.size,
            godam: line.godam,
            unitMode: line.unitMode,
            qty: line.qty,
            weightKg: line.unitMode === 'kg' ? Number(line.weightKg.toFixed(2)) : 0,
            sellRate: line.sellRate,
            avgCostSnapshot: prod.avgCost,
            lineTotal: amounts.lineTotal,
            lineProfit: amounts.lineProfit,
          });
        }

        const subtotal = builtLines.reduce((s, l) => s + l.lineTotal, 0);
        const totalProfit = builtLines.reduce((s, l) => s + l.lineProfit, 0);
        const effectivePaid =
          customer.isWalking || paymentMethod !== 'Credit'
            ? paymentMethod === 'Credit'
              ? 0
              : Math.min(subtotal, paidAmount > 0 ? paidAmount : subtotal)
            : Math.min(subtotal, paidAmount);

        if (customer.isWalking && effectivePaid < subtotal) {
          return {
            ok: false,
            error: 'Walking Customer bills require full Cash or Bank payment.',
          };
        }

        const invoiceId = nextSequentialId(
          state.invoices.map((inv) => inv.id),
          'INV',
          1044
        );
        const newInvoice: Invoice = {
          id: invoiceId,
          date,
          dueDate: paymentMethod === 'Credit' && dueDate ? dueDate : undefined,
          customerId: customer.id,
          customerName: customer.name,
          isWalking: customer.isWalking,
          paymentMethod,
          paidAmount: effectivePaid,
          subtotal,
          totalProfit,
          deviceName: state.deviceName,
          lines: builtLines,
        };

        const newLedgerEntries: LedgerEntry[] = [
          {
            id: makeUniqueId('lg-b'),
            date,
            partyId: customer.id,
            partyName: customer.name,
            partyType: customer.isWalking ? 'Walking' : 'Customer',
            entryType: 'Bill',
            method: customer.isWalking ? (paymentMethod === 'Bank' ? 'Bank' : 'Cash') : 'Ledger',
            debit: subtotal,
            credit: 0,
            note: `${invoiceId} · ${builtLines.map((l) => `${l.brand} (${l.godam})`).join(', ')}`,
          },
        ];

        if (effectivePaid > 0) {
          newLedgerEntries.push({
            id: makeUniqueId('lg-p'),
            date,
            partyId: customer.id,
            partyName: customer.name,
            partyType: customer.isWalking ? 'Walking' : 'Customer',
            entryType: 'Payment',
            method: paymentMethod === 'Bank' ? 'Bank' : 'Cash',
            debit: 0,
            credit: effectivePaid,
            note: `${invoiceId} · Immediate receipt`,
          });
        }

        set({
          products: state.products.map((p) => ({
            ...p,
            stockByGodam: workingStock.get(p.id) ?? p.stockByGodam,
          })),
          invoices: [newInvoice, ...state.invoices],
          ledgerEntries: [...newLedgerEntries, ...state.ledgerEntries],
          ownerAlerts: [
            createAlertEntry({
              deviceName: state.deviceName,
              actorRole: state.operatorRole,
              title: `${invoiceId} billed`,
              detail: `${customer.name} · Rs ${subtotal.toLocaleString()} (${paymentMethod})${
                newInvoice.dueDate ? ` · Due ${newInvoice.dueDate}` : ''
              }`,
              refId: invoiceId,
            }),
            ...state.ownerAlerts,
          ].slice(0, 60),
        });

        void enqueueSyncMutation(
          'INVOICE',
          `${invoiceId} · ${customer.name} · Rs ${subtotal.toLocaleString()}`,
          {
            customerId,
            paymentMethod,
            paidAmount: effectivePaid,
            date,
            dueDate: newInvoice.dueDate,
            lines: builtLines.map((l) => ({
              productId: l.productId,
              godam: l.godam,
              unitMode: l.unitMode,
              qty: l.qty,
              weightKg: l.weightKg,
              sellRate: l.sellRate,
            })),
          }
        ).then((count) => set({ pendingSyncCount: count }));

        const updatedState = get();
        void recordRollingSnapshot({
          reason: `Invoice ${invoiceId}`,
          invoiceCount: updatedState.invoices.length,
          ledgerCount: updatedState.ledgerEntries.length,
          productCount: updatedState.products.length,
          totalValuation: getStockValuation(
            updatedState.products,
            updatedState.warehouses.map((w) => w.id)
          ).totalAmount,
          latestInvoice: newInvoice,
        }).then((snap) => set({ lastBackupAt: snap.createdAt }));

        return {
          ok: true,
          message: `Created ${invoiceId} for ${customer.name} (Rs ${subtotal.toLocaleString()} · Profit Rs ${totalProfit.toLocaleString()})`,
          invoice: newInvoice,
        };
      },

      recordPayment: (raw) => {
        const parsed = PaymentEntrySchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid payment' };
        }
        const { customerId, amount, method, entryType, date, note } = parsed.data;
        const customer = get().customers.find((c) => c.id === customerId);
        if (!customer) return { ok: false, error: 'Customer not found' };

        const entry: LedgerEntry = {
          id: makeUniqueId('lg-pay'),
          date,
          partyId: customer.id,
          partyName: customer.name,
          partyType: customer.isWalking ? 'Walking' : 'Customer',
          entryType,
          method,
          debit: 0,
          credit: amount,
          note: note || `${entryType} via ${method}`,
        };

        set((s) => ({
          ledgerEntries: [entry, ...s.ledgerEntries],
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              title: `${entryType} recorded · ${customer.name}`,
              detail: `Rs ${amount.toLocaleString()} via ${method}`,
              refId: entry.id,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        }));
        void enqueueSyncMutation(
          'PAYMENT',
          `${customer.name} ${entryType} Rs ${amount.toLocaleString()}`,
          { customerId, amount, method, entryType, date, note }
        ).then((count) => set({ pendingSyncCount: count }));

        return {
          ok: true,
          message: `Recorded ${entryType} of Rs ${amount.toLocaleString()} from ${customer.name}`,
        };
      },

      recordSupplierPayment: (raw) => {
        const parsed = SupplierPaymentSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid supplier payment' };
        }
        const { supplierId, amount, method, date, note } = parsed.data;
        const supplier = get().suppliers.find((sup) => sup.id === supplierId);
        if (!supplier) return { ok: false, error: 'Supplier not found' };

        // Double-entry: paying a supplier reduces Accounts Payable (debit) and reduces Cash/Bank (handled in ledger summary)
        const entry: LedgerEntry = {
          id: makeUniqueId('lg-sup'),
          date,
          partyId: supplier.id,
          partyName: supplier.vendorName,
          partyType: 'Supplier',
          entryType: 'Payable',
          method,
          debit: amount,
          credit: 0,
          note: note || `Vendor settlement via ${method}`,
        };

        set((s) => ({
          suppliers: s.suppliers.map((sup) =>
            sup.id === supplierId ? { ...sup, totalPaid: sup.totalPaid + amount } : sup
          ),
          ledgerEntries: [entry, ...s.ledgerEntries],
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              title: `Supplier paid · ${supplier.vendorName}`,
              detail: `Rs ${amount.toLocaleString()} via ${method}`,
              refId: entry.id,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        }));
        return {
          ok: true,
          message: `Paid Rs ${amount.toLocaleString()} to ${supplier.vendorName} (${method})`,
        };
      },

      recordExpense: (raw) => {
        const parsed = ExpenseEntrySchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid expense' };
        }
        const exp: ExpenseRecord = {
          id: makeUniqueId('ex'),
          ...parsed.data,
        };
        set((s) => ({
          expenses: [exp, ...s.expenses],
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              title: `Expense logged · ${exp.title}`,
              detail: `Rs ${exp.amount.toLocaleString()} (${exp.category})`,
              refId: exp.id,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        }));
        void enqueueSyncMutation('EXPENSE', `${exp.title} · Rs ${exp.amount.toLocaleString()}`, {
          title: exp.title,
          category: exp.category,
          amount: exp.amount,
          method: exp.method,
          date: exp.date,
        }).then((count) => set({ pendingSyncCount: count }));

        return {
          ok: true,
          message: `Logged expense "${exp.title}" (Rs ${exp.amount.toLocaleString()})`,
        };
      },

      recordShiftClosing: (raw) => {
        const parsed = ShiftClosingSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid shift close entry' };
        }
        const s = get();
        const drawer = computeCashDrawerSummary(
          s.openingCash,
          s.openingBank,
          s.ledgerEntries,
          s.expenses
        );
        const variance = parsed.data.countedCash - drawer.cashInDrawer;
        const closing: ShiftClosing = {
          id: nextSequentialId(
            s.shifts.map((sh) => sh.id),
            'SHF',
            900
          ),
          date: parsed.data.date,
          operatorName: parsed.data.operatorName,
          expectedCash: drawer.cashInDrawer,
          countedCash: parsed.data.countedCash,
          variance,
          bankTotal: drawer.bankBalance,
          note: parsed.data.note || (variance === 0 ? 'Balanced drawer close' : 'Drawer variance logged'),
        };
        set({
          shifts: [closing, ...s.shifts],
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              title: `${closing.id} closed by ${closing.operatorName}`,
              detail: `Counted Rs ${closing.countedCash.toLocaleString()} · Variance Rs ${variance.toLocaleString()}`,
              refId: closing.id,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        });
        void enqueueSyncMutation(
          'SHIFT_CLOSE',
          `${closing.id} · ${closing.operatorName} · Counted Rs ${closing.countedCash.toLocaleString()}`,
          {
            id: closing.id,
            date: closing.date,
            operatorName: closing.operatorName,
            expectedCash: closing.expectedCash,
            countedCash: closing.countedCash,
            variance: closing.variance,
            bankTotal: closing.bankTotal,
            note: closing.note,
          }
        ).then((count) => set({ pendingSyncCount: count }));
        return {
          ok: true,
          message: `Shift ${closing.id} closed (Variance: Rs ${variance.toLocaleString()})`,
        };
      },

      updateOpeningBalances: (raw) => {
        const parsed = OpeningBalanceSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid opening balances' };
        }
        set((s) => ({
          ...parsed.data,
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              title: `Opening balances updated`,
              detail: `Cash Rs ${parsed.data.openingCash.toLocaleString()} · Bank Rs ${parsed.data.openingBank.toLocaleString()}`,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        }));
        return { ok: true, message: 'Opening Cash, Bank & Payable balances updated.' };
      },

      setOpeningStockForSku: (raw) => {
        const parsed = OpeningStockUpdateSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid opening stock entry' };
        }
        const { productId, godam, qty, avgCost } = parsed.data;
        const target = get().products.find((p) => p.id === productId);
        if (!target) return { ok: false, error: 'SKU not found' };

        set((s) => ({
          products: s.products.map((p) =>
            p.id === productId
              ? {
                  ...p,
                  avgCost,
                  stockByGodam: {
                    ...p.stockByGodam,
                    [godam]: qty,
                  },
                }
              : p
          ),
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              title: `Opening stock set (${godam})`,
              detail: `${target.brand} ${target.name}: ${qty} pcs @ Rs ${avgCost.toLocaleString()}`,
              refId: target.id,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        }));
        return {
          ok: true,
          message: `Set opening stock for ${target.brand} ${target.name} (${godam}): ${qty} pcs @ Rs ${avgCost.toLocaleString()}`,
        };
      },

      addCustomer: (name, city, openingReceivable, phone) => {
        const cleanName = name.trim();
        const cleanCity = city.trim() || 'Local';
        if (cleanName.length < 2) {
          return { ok: false, error: 'Customer name must be at least 2 characters.' };
        }
        const safeOpening = Math.max(0, Number.isFinite(openingReceivable) ? openingReceivable : 0);
        const newCust: Customer = {
          id: makeUniqueId('c'),
          name: cleanName,
          city: cleanCity,
          phone: phone?.trim() || undefined,
          isWalking: false,
          openingReceivable: safeOpening,
        };
        set((s) => ({ customers: [...s.customers, newCust] }));
        return { ok: true, message: `Added ledger customer ${cleanName}` };
      },

      createApprovalRequest: (raw) => {
        const parsed = CreateApprovalSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid approval request' };
        }
        const d = parsed.data;
        const prefixMap: Record<ApprovalItem['type'], string> = {
          Discount: 'DSC',
          Expense: 'EXP',
          'Write-off': 'WRF',
          Transfer: 'TRF',
        };
        const count = get().approvals.length + 1;
        const item: ApprovalItem = {
          id: makeUniqueId('apr'),
          refCode: `${prefixMap[d.type]}-${210 + count}`,
          type: d.type,
          title: d.title,
          numericAmount: d.numericAmount,
          amountLabel: d.amountLabel,
          targetPartyOrGodam: d.targetPartyOrGodam,
          reason: d.reason,
          requestedBy: d.requestedBy,
          requesterRole: d.requesterRole,
          requestedAtLabel: 'Just now',
          createdDate: getKarachiTodayIso(),
          status: 'pending',
          productId: d.productId,
          godam: d.godam,
          toGodam: d.toGodam,
          qty: d.qty,
          expenseCategory: d.expenseCategory,
        };
        set((s) => ({ approvals: [item, ...s.approvals] }));
        return { ok: true, message: `Queued ${item.refCode} for owner sign-off` };
      },

      decideApproval: (id, decision) => {
        const s = get();
        const item = s.approvals.find((a) => a.id === id);
        if (!item) return { ok: false, error: 'Approval item not found' };
        if (item.status !== 'pending') {
          return { ok: false, error: `${item.refCode} has already been ${item.status}` };
        }

        const today = getKarachiTodayIso();
        let nextProducts = s.products;
        let nextExpenses = s.expenses;
        let nextLedger = s.ledgerEntries;

        if (decision === 'approved') {
          const applied = applyApprovalMutation(s, item, today);
          if (!applied.ok) return applied;
          nextProducts = applied.products;
          nextExpenses = applied.expenses;
          nextLedger = applied.ledgerEntries;
        }

        set({
          products: nextProducts,
          expenses: nextExpenses,
          ledgerEntries: nextLedger,
          approvals: s.approvals.map((a) =>
            a.id === id ? { ...a, status: decision, decidedAt: today } : a
          ),
        });

        const nextState = get();
        void recordRollingSnapshot({
          reason: `${decision.toUpperCase()} ${item.refCode}`,
          invoiceCount: nextState.invoices.length,
          ledgerCount: nextState.ledgerEntries.length,
          productCount: nextState.products.length,
          totalValuation: getStockValuation(
            nextState.products,
            nextState.warehouses.map((w) => w.id)
          ).totalAmount,
        }).then((snap) => set({ lastBackupAt: snap.createdAt }));

        return {
          ok: true,
          message:
            decision === 'approved'
              ? `Approved ${item.type.toLowerCase()} ${item.refCode} · ${item.amountLabel}`
              : `Rejected ${item.type.toLowerCase()} ${item.refCode} · ${item.title}`,
        };
      },

      undoApprovalDecision: (id) => {
        const s = get();
        const item = s.approvals.find((a) => a.id === id);
        if (!item || item.status === 'pending') {
          return { ok: false, error: 'Nothing to undo for this request' };
        }

        const reverted = revertApprovalMutation(s, item);
        set({
          products: reverted.products,
          expenses: reverted.expenses,
          ledgerEntries: reverted.ledgerEntries,
          approvals: s.approvals.map((a) =>
            a.id === id ? { ...a, status: 'pending', decidedAt: undefined } : a
          ),
        });

        return { ok: true, message: `Restored ${item.refCode} back to pending queue` };
      },

      addScheduleEvent: (raw) => {
        const parsed = CreateScheduleEventSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid schedule event' };
        }
        const evt: ScheduleEvent = {
          id: makeUniqueId('evt'),
          ...parsed.data,
          status: 'open',
          reminderCount: 0,
        };
        set((s) => ({ scheduleEvents: [evt, ...s.scheduleEvents] }));
        return { ok: true, message: `Scheduled "${evt.title}" for ${evt.date}` };
      },

      toggleScheduleEventDone: (id) => {
        set((s) => ({
          scheduleEvents: s.scheduleEvents.map((e) =>
            e.id === id ? { ...e, status: e.status === 'done' ? 'open' : 'done' } : e
          ),
        }));
      },

      bumpCalendarReminder: (id) => {
        set((s) => ({
          scheduleEvents: s.scheduleEvents.map((e) =>
            e.id === id ? { ...e, reminderCount: e.reminderCount + 1 } : e
          ),
        }));
      },

      restoreFromBackup: (payload) => {
        set((s) => ({
          warehouses:
            payload.warehouses && payload.warehouses.length > 0 ? payload.warehouses : s.warehouses,
          products: payload.products,
          customers: payload.customers,
          suppliers: payload.suppliers.length > 0 ? payload.suppliers : s.suppliers,
          invoices: payload.invoices,
          ledgerEntries: payload.ledgerEntries,
          expenses: payload.expenses,
          shifts: payload.shifts,
          openingCash: payload.openingCash ?? s.openingCash,
          openingBank: payload.openingBank ?? s.openingBank,
          openingPayable: payload.openingPayable ?? s.openingPayable,
          startDate: payload.startDate ?? s.startDate,
        }));
        return {
          ok: true,
          message: `Restored ${payload.invoices.length} invoices and ${payload.products.length} SKUs from backup`,
        };
      },

      hydrateFromCloud: (snapshot) =>
        set((s) => ({
          warehouses:
            snapshot.warehouses && snapshot.warehouses.length > 0
              ? snapshot.warehouses
              : s.warehouses,
          products: snapshot.products && snapshot.products.length > 0 ? snapshot.products : s.products,
          customers: snapshot.customers && snapshot.customers.length > 0 ? snapshot.customers : s.customers,
          suppliers: snapshot.suppliers && snapshot.suppliers.length > 0 ? snapshot.suppliers : s.suppliers,
          invoices: snapshot.invoices && snapshot.invoices.length > 0 ? snapshot.invoices : s.invoices,
          ledgerEntries:
            snapshot.ledgerEntries && snapshot.ledgerEntries.length > 0
              ? snapshot.ledgerEntries
              : s.ledgerEntries,
          expenses: snapshot.expenses && snapshot.expenses.length > 0 ? snapshot.expenses : s.expenses,
          shifts: snapshot.shifts && snapshot.shifts.length > 0 ? snapshot.shifts : s.shifts,
          approvals: snapshot.approvals && snapshot.approvals.length > 0 ? snapshot.approvals : s.approvals,
          inboundOrders:
            snapshot.inboundOrders && snapshot.inboundOrders.length > 0
              ? snapshot.inboundOrders
              : s.inboundOrders,
          scheduleEvents:
            snapshot.scheduleEvents && snapshot.scheduleEvents.length > 0
              ? snapshot.scheduleEvents
              : s.scheduleEvents,
          ownerAlerts:
            snapshot.ownerAlerts && snapshot.ownerAlerts.length > 0
              ? snapshot.ownerAlerts
              : s.ownerAlerts,
          openingCash: snapshot.openingCash ?? s.openingCash,
          openingBank: snapshot.openingBank ?? s.openingBank,
          openingPayable: snapshot.openingPayable ?? s.openingPayable,
          startDate: snapshot.startDate ?? s.startDate,
        })),

      resetDemoData: () => {
        set({
          warehouses: INITIAL_WAREHOUSES,
          products: INITIAL_PRODUCTS,
          customers: INITIAL_CUSTOMERS,
          suppliers: INITIAL_SUPPLIERS,
          inboundOrders: INITIAL_INBOUND_ORDERS,
          shifts: INITIAL_SHIFTS,
          invoices: INITIAL_INVOICES,
          ledgerEntries: INITIAL_LEDGER_ENTRIES,
          expenses: INITIAL_EXPENSES,
          approvals: INITIAL_APPROVALS,
          scheduleEvents: INITIAL_SCHEDULE_EVENTS,
          openingCash: 185000,
          openingBank: 420000,
          openingPayable: 115000,
          startDate: '2026-11-01',
          ownerAlerts: [],
        });
      },
    }),
    {
      name: 'umair_autos_karachi_erp_v4',
      version: 4,
      storage: createJSONStorage(() => zustandIdbStorage),
    }
  )
);

export { GODAM_IDS };
