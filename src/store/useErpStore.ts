import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { ERP_VAULT_STORAGE_KEY, zustandIdbStorage } from '../utils/idbStorage';
import {
  ApprovalItem,
  AuditLogEntry,
  BankAccount,
  BankAccountSchema,
  BrandMeta,
  BulkUpdatePricingSchema,
  canApproveDevices,
  canTransferStock,
  canVoidDocuments,
  CreateApprovalSchema,
  CreateBrandSchema,
  CreateInvoiceSchema,
  CreateProductSchema,
  CreateReceivingBatchSchema,
  CreateSupplierSchema,
  CreateWarehouseSchema,
  Customer,
  DecideDeviceSchema,
  DEFAULT_PROFILE_VISIBILITY,
  ExpenseEntrySchema,
  ExpenseRecord,
  GODAM_IDS,
  GodamId,
  Invoice,
  InvoiceLine,
  isAnyAdmin,
  isMainAdmin,
  LedgerAdjustmentSchema,
  LedgerEntry,
  normalizeOperatorRole,
  OpeningBalanceSchema,
  OpeningStockUpdateSchema,
  OperatorRole,
  OwnerAlert,
  PaymentEntrySchema,
  ProcessReturnSchema,
  Product,
  ProfileVisibilityConfig,
  ReceivingBatch,
  ReceivingBatchLine,
  RegisteredDevice,
  RequestDeviceAccessSchema,
  ROLE_LABELS,
  sanitizeProfileVisibility,
  ShiftClosing,
  ShiftClosingSchema,
  ShopSettings,
  ShopSettingsSchema,
  StockIntakeSchema,
  StockTransferRecord,
  SupplierPayable,
  SupplierPaymentSchema,
  TransferStockSchema,
  UpdateProductPricingSchema,
  UpdateSupplierSchema,
  Warehouse,
} from '../schemas/erpSchemas';
import {
  generateSmartSku,
  getBrandInitialCode,
  INITIAL_BRAND_CONFIGS,
} from '../data/inventoryCatalog';
import {
  INITIAL_APPROVALS,
  INITIAL_AUDIT_LOGS,
  INITIAL_BANK_ACCOUNTS,
  INITIAL_BRANDS,
  INITIAL_CUSTOMERS,
  INITIAL_DEVICES,
  INITIAL_EXPENSES,
  INITIAL_INVOICES,
  INITIAL_LEDGER_ENTRIES,
  INITIAL_PRODUCTS,
  INITIAL_RECEIVING_BATCHES,
  INITIAL_SHIFTS,
  INITIAL_SHOP_SETTINGS,
  INITIAL_STOCK_TRANSFERS,
  INITIAL_SUPPLIERS,
  INITIAL_WAREHOUSES,
} from '../data/seedData';
import { computeLineAmounts, computeWeightedAverageCost } from '../engine/costing';
import { formatLockedPeriodError, isDateLocked } from '../engine/doubleEntry';
import {
  checkGodamStockAvailability,
  getProductMaxSellingPrice,
  getStockValuation,
  getTotalStock,
} from '../engine/inventory';
import {
  computeCashDrawerSummary,
  computeCustomerBalance,
  computeSupplierBalance,
} from '../engine/ledger';
import {
  fetchApiHealth,
  getRegisteredDeviceName,
  postErpMutation,
  setRegisteredDeviceName,
} from '../lib/apiClient';
import {
  broadcastSecurityEvent,
  getOrCreateDeviceFingerprint,
  hashProfilePassword,
} from '../utils/authSecurity';
import { enqueueSyncMutation, flushSyncQueue, getPendingSyncQueue } from '../utils/safeSync';
import { FullErpBackupPayload, recordRollingSnapshot } from '../utils/autoBackup';
import { getKarachiTodayIso } from '../utils/date';
import { formatPkr, isCashMethod, normalizeBaseMethod } from '../utils/format';
import {
  applyApprovalMutation,
  createAlertEntry,
  createAuditLogEntry,
  makeUniqueId,
  nextSequentialId,
  revertApprovalMutation,
} from './storeHelpers';

export type ActionResult =
  | {
      ok: true;
      message: string;
      invoice?: Invoice;
      customer?: Customer;
      supplier?: SupplierPayable;
      batch?: ReceivingBatch;
      transfer?: StockTransferRecord;
    }
  | { ok: false; error: string };

const ADMIN_ONLY_ERR = 'Only Admin 1 (Owner) has permission for this action.';
const OPS_ADMIN_ONLY_ERR = 'Only Admin 1 or Admin 2 has permission for this action.';

const DEFAULT_PROFILE_PASSWORDS: Record<OperatorRole, string> = {
  admin1: 'umair123',
  admin2: 'umair123',
  accountant: 'umair123',
  counter: 'umair123',
};

const currentFp = getOrCreateDeviceFingerprint();
const WAREHOUSE_ACCENT_PALETTE = ['#0f2a4d', '#0d7a4e', '#b45309', '#6d28d9', '#be123c', '#0369a1'];

interface ErpState {
  warehouses: Warehouse[];
  brands: string[];
  brandConfigs: Record<string, BrandMeta>;
  products: Product[];
  customers: Customer[];
  suppliers: SupplierPayable[];
  receivingBatches: ReceivingBatch[];
  stockTransfers: StockTransferRecord[];
  bankAccounts: BankAccount[];
  shopSettings: ShopSettings;
  auditLogs: AuditLogEntry[];
  shifts: ShiftClosing[];
  invoices: Invoice[];
  ledgerEntries: LedgerEntry[];
  expenses: ExpenseRecord[];
  approvals: ApprovalItem[];
  registeredDevices: RegisteredDevice[];
  currentDeviceId: string;
  profileVisibility: Record<'accountant' | 'counter', ProfileVisibilityConfig>;
  localProfilePassHashes: Record<OperatorRole, string>;
  authenticatedLocally: boolean;
  counterPrivacyHidden: boolean;
  openingCash: number;
  openingBank: number;
  openingPayable: number;
  startDate: string;
  booksLockedUntil: string | null;
  operatorRole: OperatorRole;
  operatorName: string;
  deviceName: string;
  ownerAlerts: OwnerAlert[];
  pendingSyncCount: number;
  lastBackupAt: string | null;

  setOperatorRole: (role: OperatorRole) => void;
  setDeviceName: (name: string) => void;
  setCounterPrivacyHidden: (hidden: boolean) => void;
  authenticateLocalProfile: (role: OperatorRole, password: string, actorName?: string) => Promise<ActionResult>;
  signOutLocalProfile: () => void;
  verifyAdminPassword: (password: string) => Promise<boolean>;
  changeProfilePassword: (
    targetRole: OperatorRole,
    adminPassword: string,
    newPassword: string
  ) => Promise<ActionResult>;
  updateProfileVisibility: (
    targetRole: 'accountant' | 'counter',
    config: ProfileVisibilityConfig
  ) => ActionResult;
  updateShopSettings: (input: ShopSettings) => ActionResult;
  upsertBankAccount: (input: Omit<BankAccount, 'id'> & { id?: string }) => ActionResult;
  deleteBankAccount: (id: string) => ActionResult;
  ensureCurrentDeviceRegistered: () => void;
  requestNewDeviceAccess: (input: {
    deviceName: string;
    requestedRole: OperatorRole;
    requestedBy: string;
  }) => ActionResult;
  decideDeviceAccess: (
    deviceId: string,
    status: 'active' | 'revoked',
    adminPassword?: string
  ) => Promise<ActionResult>;
  deleteDevice: (deviceId: string) => ActionResult;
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

  removeWarehouse: (id: GodamId, transferToId?: GodamId) => ActionResult;

  addBrand: (
    input:
      | string
      | {
          name: string;
          code?: string;
          finTypes?: BrandMeta['finTypes'];
          minRows?: number;
          maxRows?: number;
          finRowConfig?: BrandMeta['finRowConfig'];
          sizes?: string[];
        }
  ) => ActionResult;

  updateProductPricing: (input: {
    productId: string;
    avgCost: number;
    sellPrice: number;
  }) => ActionResult;

  updateProductDetails: (input: {
    productId: string;
    name: string;
    size: string;
    rows?: string;
    reorderPoint: number;
    avgCost: number;
    sellPrice: number;
  }) => ActionResult;

  archiveProduct: (productId: string, archived: boolean) => ActionResult;

  bulkUpdateProductPricing: (
    updates: { productId: string; avgCost: number; sellPrice: number }[],
    reason?: string
  ) => ActionResult;

  requestPriceChangeApproval: (input: {
    productId: string;
    requestedCost?: number;
    requestedSellPrice: number;
    reason: string;
    requestedBy?: string;
  }) => ActionResult;

  addProduct: (input: {
    sku?: string;
    brand: string;
    name?: string;
    category?: Product['category'];
    size: string;
    rows?: string;
    finType?: Product['finType'];
    unitMode?: Product['unitMode'];
    avgCost: number;
    sellPrice?: number;
    kgPerPc?: number;
    reorderPoint?: number;
    initialGodam?: GodamId;
    initialQty?: number;
  }) => ActionResult;

  addSupplier: (input: {
    vendorName: string;
    city?: string;
    phone?: string;
    openingPayable?: number;
    note?: string;
  }) => ActionResult;

  updateSupplier: (input: {
    id: string;
    vendorName: string;
    city?: string;
    phone?: string;
    note?: string;
  }) => ActionResult;

  deleteSupplier: (id: string) => ActionResult;

  addStockIntake: (input: {
    productId: string;
    godam: GodamId;
    qty: number;
    unitCost: number;
    date: string;
  }) => ActionResult;

  receiveBatchInvoice: (input: {
    supplierId?: string;
    supplierName: string;
    godam: GodamId;
    date: string;
    referenceNo?: string;
    note?: string;
    lines: { productId: string; qty: number; unitCost: number }[];
  }) => ActionResult;

  transferStock: (input: {
    productId: string;
    fromGodam: GodamId;
    toGodam: GodamId;
    qty: number;
  }) => ActionResult;

  voidTransfer: (transferId: string, reason: string) => ActionResult;

  processInvoiceReturn: (input: {
    invoiceId?: string;
    customerId?: string;
    walkInName?: string;
    productId: string;
    godam: GodamId;
    qty: number;
    returnUnitAmount: number;
    refundMethod?: 'Ledger' | 'Cash' | 'Bank';
    date?: string;
    reason: string;
    isLeak: boolean;
  }) => ActionResult;

  createInvoice: (input: {
    draftId?: string;
    customerId: string;
    walkInName?: string;
    comment?: string;
    status?: 'draft' | 'posted';
    paymentMethod: 'Cash' | 'Bank' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa' | 'Credit';
    bankAccountId?: string;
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

  postDraftInvoice: (invoiceId: string) => ActionResult;
  voidInvoice: (invoiceId: string, reason: string) => ActionResult;

  recordPayment: (input: {
    customerId: string;
    invoiceId?: string;
    amount: number;
    method: 'Cash' | 'Bank' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa';
    bankAccountId?: string;
    entryType: 'Payment' | 'Advance';
    date: string;
    note: string;
  }) => ActionResult;

  recordLedgerAdjustment: (input: {
    customerId: string;
    entryType: 'Loan' | 'Cash Reversal';
    amount: number;
    method: 'Cash' | 'Bank' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa';
    bankAccountId?: string;
    date: string;
    note: string;
  }) => ActionResult;

  recordSupplierPayment: (input: {
    supplierId: string;
    amount: number;
    method: 'Cash' | 'Bank' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa';
    bankAccountId?: string;
    date: string;
    note: string;
  }) => ActionResult;

  recordExpense: (input: {
    title: string;
    category: ExpenseRecord['category'];
    amount: number;
    method: 'Cash' | 'Bank' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa';
    bankAccountId?: string;
    date: string;
  }) => ActionResult;

  voidExpense: (expenseId: string, reason: string) => ActionResult;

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
    booksLockedUntil?: string | null;
  }) => ActionResult;
  setBooksLockedUntil: (date: string | null) => ActionResult;

  setOpeningStockForSku: (input: {
    productId: string;
    godam: GodamId;
    qty: number;
    avgCost: number;
  }) => ActionResult;

  addCustomer: (
    name: string,
    city: string,
    openingReceivable: number,
    phone?: string
  ) => ActionResult;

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
    previousCost?: number;
    previousSellPrice?: number;
    requestedCost?: number;
    requestedSellPrice?: number;
    expenseCategory?: ExpenseRecord['category'];
  }) => ActionResult;

  decideApproval: (id: string, decision: 'approved' | 'rejected') => ActionResult;
  undoApprovalDecision: (id: string) => ActionResult;
  restoreFromBackup: (payload: FullErpBackupPayload) => ActionResult;
  hydrateFromCloud: (
    snapshot: Partial<FullErpBackupPayload> & {
      warehouses?: Warehouse[];
      brands?: string[];
      brandConfigs?: Record<string, BrandMeta>;
      approvals?: ApprovalItem[];
      registeredDevices?: RegisteredDevice[];
      profileVisibility?: Record<'accountant' | 'counter', ProfileVisibilityConfig>;
      receivingBatches?: ReceivingBatch[];
      stockTransfers?: StockTransferRecord[];
      bankAccounts?: BankAccount[];
      shopSettings?: ShopSettings;
      auditLogs?: AuditLogEntry[];
      ownerAlerts?: OwnerAlert[];
      booksLockedUntil?: string | null;
    }
  ) => void;
  resetDemoData: () => void;
}

function toSafeNum(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function normalizeStockMap(raw: unknown): Record<GodamId, number> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<GodamId, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    out[k] = toSafeNum(v);
  }
  return out;
}

function normalizeHydratedProducts(products: Product[]): Product[] {
  return products.map((p) => ({
    ...p,
    avgCost: toSafeNum(p.avgCost),
    sellPrice: toSafeNum(p.sellPrice),
    kgPerPc: toSafeNum(p.kgPerPc),
    reorderPoint: toSafeNum(p.reorderPoint),
    stockByGodam: normalizeStockMap(p.stockByGodam),
    batches: Array.isArray(p.batches)
      ? p.batches.map((b) => ({
          ...b,
          qty: toSafeNum(b.qty),
          unitCost: toSafeNum(b.unitCost),
        }))
      : [],
  }));
}

function normalizeHydratedInvoices(invoices: Invoice[]): Invoice[] {
  return invoices.map((inv) => ({
    ...inv,
    subtotal: toSafeNum(inv.subtotal),
    paidAmount: toSafeNum(inv.paidAmount),
    totalProfit: toSafeNum(inv.totalProfit),
    lines: Array.isArray(inv.lines)
      ? inv.lines.map((l) => ({
          ...l,
          qty: toSafeNum(l.qty),
          weightKg: toSafeNum(l.weightKg),
          sellRate: toSafeNum(l.sellRate),
          lineTotal: toSafeNum(l.lineTotal),
          avgCostSnapshot: toSafeNum(l.avgCostSnapshot),
          lineProfit: toSafeNum(l.lineProfit),
        }))
      : [],
  }));
}

function normalizeHydratedCustomers(customers: Customer[]): Customer[] {
  return customers.map((c) => ({
    ...c,
    openingReceivable: toSafeNum(c.openingReceivable),
  }));
}

function normalizeHydratedSuppliers(suppliers: SupplierPayable[]): SupplierPayable[] {
  return suppliers.map((sup) => ({
    ...sup,
    totalBilled: toSafeNum(sup.totalBilled),
    totalPaid: toSafeNum(sup.totalPaid),
  }));
}

function normalizeHydratedLedger(entries: LedgerEntry[]): LedgerEntry[] {
  return entries.map((entry) => ({
    ...entry,
    debit: toSafeNum(entry.debit),
    credit: toSafeNum(entry.credit),
  }));
}

function normalizeHydratedExpenses(expenses: ExpenseRecord[]): ExpenseRecord[] {
  return expenses.map((ex) => ({
    ...ex,
    amount: toSafeNum(ex.amount),
  }));
}

function normalizeHydratedShifts(shifts: ShiftClosing[]): ShiftClosing[] {
  return shifts.map((sh) => ({
    ...sh,
    expectedCash: toSafeNum(sh.expectedCash),
    countedCash: toSafeNum(sh.countedCash),
    variance: toSafeNum(sh.variance),
    bankTotal: toSafeNum(sh.bankTotal),
  }));
}

function normalizeHydratedReceivingBatches(batches: ReceivingBatch[]): ReceivingBatch[] {
  return batches.map((b) => ({
    ...b,
    totalQty: toSafeNum(b.totalQty),
    totalCost: toSafeNum(b.totalCost),
    lines: Array.isArray(b.lines)
      ? b.lines.map((l) => ({
          ...l,
          qty: toSafeNum(l.qty),
          unitCost: toSafeNum(l.unitCost),
          lineTotal: toSafeNum(l.lineTotal),
        }))
      : [],
  }));
}

function normalizeHydratedBankAccounts(accounts: BankAccount[]): BankAccount[] {
  return accounts.map((acc) => ({
    ...acc,
    openingBalance: toSafeNum(acc.openingBalance),
  }));
}

function normalizeHydratedApprovals(items: ApprovalItem[]): ApprovalItem[] {
  return items.map((a) => ({
    ...a,
    numericAmount: toSafeNum(a.numericAmount),
    qty: a.qty !== undefined ? toSafeNum(a.qty) : undefined,
    previousCost: a.previousCost !== undefined ? toSafeNum(a.previousCost) : undefined,
    previousSellPrice:
      a.previousSellPrice !== undefined ? toSafeNum(a.previousSellPrice) : undefined,
    requestedCost: a.requestedCost !== undefined ? toSafeNum(a.requestedCost) : undefined,
    requestedSellPrice:
      a.requestedSellPrice !== undefined ? toSafeNum(a.requestedSellPrice) : undefined,
  }));
}

function normalizeHydratedTransfers(transfers: StockTransferRecord[]): StockTransferRecord[] {
  return transfers.map((t) => ({
    ...t,
    qty: toSafeNum(t.qty),
  }));
}

export const useErpStore = create<ErpState>()(
  persist(
    (set, get) => {
      const appendAudit = (
        action: AuditLogEntry['action'],
        entityType: AuditLogEntry['entityType'],
        entityId: string,
        summary: string
      ): AuditLogEntry[] => {
        const s = get();
        const entry = createAuditLogEntry({
          existingIds: s.auditLogs.map((a) => a.id),
          actorName: s.operatorName || ROLE_LABELS[s.operatorRole],
          actorRole: s.operatorRole,
          deviceName: s.deviceName,
          action,
          entityType,
          entityId,
          summary,
        });
        return [entry, ...s.auditLogs].slice(0, 500);
      };

      const resolvePaymentLabel = (
        method: 'Cash' | 'Bank' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa'
      ): ExpenseRecord['paymentLabel'] => {
        if (method === 'Cash') return 'Cash';
        if (method === 'JazzCash') return 'JazzCash';
        if (method === 'Easypaisa') return 'Easypaisa';
        return 'Bank Transfer';
      };

      return {
        warehouses: INITIAL_WAREHOUSES,
        brands: INITIAL_BRANDS,
        brandConfigs: INITIAL_BRAND_CONFIGS,
        products: INITIAL_PRODUCTS,
        customers: INITIAL_CUSTOMERS,
        suppliers: INITIAL_SUPPLIERS,
        receivingBatches: INITIAL_RECEIVING_BATCHES,
        stockTransfers: INITIAL_STOCK_TRANSFERS,
        bankAccounts: INITIAL_BANK_ACCOUNTS,
        shopSettings: INITIAL_SHOP_SETTINGS,
        auditLogs: INITIAL_AUDIT_LOGS,
        shifts: INITIAL_SHIFTS,
        invoices: INITIAL_INVOICES,
        ledgerEntries: INITIAL_LEDGER_ENTRIES,
        expenses: INITIAL_EXPENSES,
        approvals: INITIAL_APPROVALS,
        registeredDevices: INITIAL_DEVICES,
        currentDeviceId: INITIAL_DEVICES[0].id,
        profileVisibility: DEFAULT_PROFILE_VISIBILITY,
        localProfilePassHashes: { admin1: '', admin2: '', accountant: '', counter: '' },
        authenticatedLocally: false,
        counterPrivacyHidden: true,
        openingCash: 185000,
        openingBank: 420000,
        openingPayable: 115000,
        startDate: '2026-11-01',
        booksLockedUntil: null,
        operatorRole: 'counter',
        operatorName: 'Shop Operator',
        deviceName: getRegisteredDeviceName(),
        ownerAlerts: [],
        pendingSyncCount: 0,
        lastBackupAt: null,

        setOperatorRole: (role) => {
          const normalized = normalizeOperatorRole(role);
          set({ operatorRole: normalized, operatorName: ROLE_LABELS[normalized] });
          broadcastSecurityEvent({
            type: 'ROLE_CHANGED',
            role: normalized,
            deviceName: get().deviceName,
            ts: Date.now(),
          });
        },

        setDeviceName: (name) => {
          const clean = setRegisteredDeviceName(name);
          const s = get();
          set({
            deviceName: clean,
            registeredDevices: s.registeredDevices.map((d) =>
              d.id === s.currentDeviceId ? { ...d, deviceName: clean } : d
            ),
          });
          const cur = s.registeredDevices.find((d) => d.id === s.currentDeviceId);
          if (cur) {
            void enqueueSyncMutation('DEVICE_REQUEST', `Rename device ${clean}`, {
              id: cur.id,
              deviceName: clean,
              requestedRole: cur.requestedRole,
              requestedBy: cur.requestedBy || s.operatorName,
              fingerprint: cur.fingerprint,
              browserInfo: cur.browserInfo,
            }).then((count) => set({ pendingSyncCount: count }));
          }
        },

        setCounterPrivacyHidden: (hidden) => set({ counterPrivacyHidden: hidden }),

        verifyAdminPassword: async (password) => {
          const storedHash = get().localProfilePassHashes.admin1;
          if (!storedHash) return password === DEFAULT_PROFILE_PASSWORDS.admin1;
          return (await hashProfilePassword(password)) === storedHash;
        },

        authenticateLocalProfile: async (role, password, actorName) => {
          const normalized = normalizeOperatorRole(role);
          const storedHash = get().localProfilePassHashes[normalized];
          const ok = storedHash
            ? (await hashProfilePassword(password)) === storedHash
            : password === DEFAULT_PROFILE_PASSWORDS[normalized];
          if (!ok) return { ok: false, error: 'Incorrect username/email or password.' };
          set({
            operatorRole: normalized,
            operatorName: actorName?.trim() || ROLE_LABELS[normalized],
            authenticatedLocally: true,
          });
          broadcastSecurityEvent({
            type: 'ROLE_CHANGED',
            role: normalized,
            deviceName: get().deviceName,
            ts: Date.now(),
          });
          return { ok: true, message: `Signed in as ${ROLE_LABELS[normalized]}` };
        },

        signOutLocalProfile: () => {
          set({ authenticatedLocally: false });
          broadcastSecurityEvent({
            type: 'SESSION_REVOKED',
            reason: 'Operator signed out',
            ts: Date.now(),
          });
        },

        changeProfilePassword: async (targetRole, adminPassword, newPassword) => {
          if (!isMainAdmin(get().operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          if (newPassword.trim().length < 6) {
            return { ok: false, error: 'New password must be at least 6 characters.' };
          }
          const health = await fetchApiHealth();
          if (health.mode === 'neon-postgres') {
            try {
              const res = await postErpMutation('/api/erp/users/password', {
                targetRole,
                currentAdminPassword: adminPassword,
                newPassword: newPassword.trim(),
              });
              if (!res.ok) {
                return { ok: false, error: res.error || 'Could not update password on server.' };
              }
              return {
                ok: true,
                message: `Updated cloud password for ${ROLE_LABELS[targetRole]}.`,
              };
            } catch {
              return { ok: false, error: 'Network error updating password. Please try again.' };
            }
          }
          const valid = await get().verifyAdminPassword(adminPassword);
          if (!valid) return { ok: false, error: 'Current Owner password is incorrect.' };
          const hashed = await hashProfilePassword(newPassword.trim());
          set((s) => ({
            localProfilePassHashes: { ...s.localProfilePassHashes, [targetRole]: hashed },
            auditLogs: appendAudit(
              'settings',
              'settings',
              targetRole,
              `Changed password for ${ROLE_LABELS[targetRole]}`
            ),
          }));
          return { ok: true, message: `Updated password for ${ROLE_LABELS[targetRole]}` };
        },

        updateProfileVisibility: (targetRole, config) => {
          if (!isMainAdmin(get().operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          const safeConfig: ProfileVisibilityConfig =
            targetRole === 'counter' ? { ...config, viewProfitAndCost: false } : config;
          set((s) => ({
            profileVisibility: { ...s.profileVisibility, [targetRole]: safeConfig },
            auditLogs: appendAudit(
              'settings',
              'settings',
              targetRole,
              `Updated permissions for ${ROLE_LABELS[targetRole]}`
            ),
          }));
          void enqueueSyncMutation('PROFILE_PERMISSIONS', `Update ${targetRole} visibility`, {
            role: targetRole,
            ...safeConfig,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Saved permissions for ${ROLE_LABELS[targetRole]}` };
        },

        updateShopSettings: (raw) => {
          if (!isMainAdmin(get().operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          const parsed = ShopSettingsSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid shop settings' };
          }
          set({
            shopSettings: parsed.data,
            auditLogs: appendAudit(
              'settings',
              'settings',
              'default',
              `Updated shop profile & receipt format (${parsed.data.receiptFormat})`
            ),
          });
          void enqueueSyncMutation('SAVE_SETTINGS', 'Save shop settings', parsed.data).then(
            (count) => set({ pendingSyncCount: count })
          );
          return { ok: true, message: 'Shop settings saved.' };
        },

        upsertBankAccount: (raw) => {
          if (!isMainAdmin(get().operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          const parsed = BankAccountSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid bank account' };
          }
          const d = parsed.data;
          const id = d.id || makeUniqueId('ba');
          const account: BankAccount = { ...d, id };
          set((s) => {
            const exists = s.bankAccounts.some((b) => b.id === id);
            const nextAccounts = exists
              ? s.bankAccounts.map((b) => (b.id === id ? account : b))
              : [...s.bankAccounts, account];
            const nextOpeningBank = nextAccounts
              .filter((b) => b.isActive)
              .reduce((sum, b) => sum + b.openingBalance, 0);
            return {
              bankAccounts: nextAccounts,
              openingBank: nextOpeningBank,
              auditLogs: appendAudit(
                exists ? 'edit' : 'create',
                'settings',
                id,
                `${exists ? 'Updated' : 'Added'} account ${account.name} (${account.type})`
              ),
            };
          });
          void enqueueSyncMutation('UPSERT_BANK_ACCOUNT', `Save bank account ${account.name}`, {
            ...account,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Saved account "${account.name}".` };
        },

        deleteBankAccount: (id) => {
          if (!isMainAdmin(get().operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          const s = get();
          if (s.bankAccounts.length <= 1) {
            return { ok: false, error: 'At least one active bank account must remain.' };
          }
          const target = s.bankAccounts.find((b) => b.id === id);
          if (!target) return { ok: false, error: 'Bank account not found.' };
          const used =
            s.expenses.some((e) => e.bankAccountId === id && e.status !== 'void') ||
            s.ledgerEntries.some((l) => l.bankAccountId === id);
          if (used) {
            return {
              ok: false,
              error: 'Cannot delete an account with posted transactions. Deactivate it instead.',
            };
          }
          const nextAccounts = s.bankAccounts.filter((b) => b.id !== id);
          set({
            bankAccounts: nextAccounts,
            openingBank: nextAccounts
              .filter((b) => b.isActive)
              .reduce((sum, b) => sum + b.openingBalance, 0),
            auditLogs: appendAudit(
              'delete',
              'settings',
              id,
              `Deleted bank account ${target.name}`
            ),
          });
          void enqueueSyncMutation('DELETE_BANK_ACCOUNT', `Delete account ${target.name}`, {
            id,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Removed "${target.name}".` };
        },

        ensureCurrentDeviceRegistered: () => {
          const s = get();
          const nowIso = new Date().toISOString();
          const existing = s.registeredDevices.find(
            (d) =>
              d.id === s.currentDeviceId ||
              d.fingerprint === currentFp.fingerprint ||
              d.deviceName.toLowerCase() === s.deviceName.toLowerCase()
          );
          if (existing) {
            set({
              currentDeviceId: existing.id,
              registeredDevices: s.registeredDevices.map((d) =>
                d.id === existing.id ? { ...d, lastSeenAt: nowIso } : d
              ),
            });
            return;
          }
          const isAdminTerminal = isMainAdmin(s.operatorRole);
          const newDevice: RegisteredDevice = {
            id: currentFp.id,
            deviceName: s.deviceName,
            fingerprint: currentFp.fingerprint,
            browserInfo: currentFp.browserInfo,
            requestedRole: s.operatorRole,
            requestedBy: ROLE_LABELS[s.operatorRole],
            requestedAt: nowIso,
            lastSeenAt: nowIso,
            status: isAdminTerminal ? 'active' : 'pending',
          };
          set({
            currentDeviceId: newDevice.id,
            registeredDevices: [newDevice, ...s.registeredDevices],
          });
          if (!isAdminTerminal) {
            void enqueueSyncMutation('DEVICE_REQUEST', `Device request ${newDevice.deviceName}`, {
              ...newDevice,
            }).then((count) => set({ pendingSyncCount: count }));
          }
        },

        requestNewDeviceAccess: (raw) => {
          const parsed = RequestDeviceAccessSchema.safeParse({
            ...raw,
            fingerprint: currentFp.fingerprint,
            browserInfo: currentFp.browserInfo,
          });
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid device details' };
          }
          const nowIso = new Date().toISOString();
          const newDev: RegisteredDevice = {
            id: `dev-${Date.now().toString(36)}`,
            deviceName: parsed.data.deviceName,
            fingerprint: parsed.data.fingerprint,
            browserInfo: parsed.data.browserInfo,
            requestedRole: parsed.data.requestedRole,
            requestedBy: parsed.data.requestedBy,
            requestedAt: nowIso,
            lastSeenAt: nowIso,
            status: 'pending',
          };
          set((s) => ({
            currentDeviceId: newDev.id,
            deviceName: parsed.data.deviceName,
            registeredDevices: [newDev, ...s.registeredDevices],
            ownerAlerts: [
              createAlertEntry({
                deviceName: parsed.data.deviceName,
                actorRole: parsed.data.requestedRole,
                severity: 'warning',
                category: 'approval',
                title: 'New device awaiting Owner approval',
                detail: `${parsed.data.deviceName} (${parsed.data.requestedBy})`,
                refId: newDev.id,
              }),
              ...s.ownerAlerts,
            ].slice(0, 60),
          }));
          void enqueueSyncMutation('DEVICE_REQUEST', `Device request ${parsed.data.deviceName}`, {
            ...newDev,
          }).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `Device "${parsed.data.deviceName}" submitted for approval`,
          };
        },

        decideDeviceAccess: async (deviceId, status, adminPassword) => {
          if (!canApproveDevices(get().operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          const parsed = DecideDeviceSchema.safeParse({
            status,
            ...(adminPassword ? { adminPassword } : {}),
          });
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid approval input' };
          }
          if (adminPassword) {
            const valid = await get().verifyAdminPassword(adminPassword);
            if (!valid) return { ok: false, error: 'Incorrect Owner password.' };
          }
          const target = get().registeredDevices.find((d) => d.id === deviceId);
          if (!target) return { ok: false, error: 'Device not found' };
          const today = getKarachiTodayIso();
          set((s) => ({
            registeredDevices: s.registeredDevices.map((d) =>
              d.id === deviceId
                ? { ...d, status, approvedBy: s.operatorName || 'Owner / Admin', approvedAt: today }
                : d
            ),
            auditLogs: appendAudit(
              status === 'active' ? 'approve' : 'reject',
              'device',
              deviceId,
              `${status === 'active' ? 'Approved' : 'Revoked'} device ${target.deviceName}`
            ),
          }));
          void enqueueSyncMutation('DEVICE_DECIDE', `Device ${status} · ${target.deviceName}`, {
            deviceId,
            status,
          }).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message:
              status === 'active'
                ? `Approved device "${target.deviceName}"`
                : `Revoked access for "${target.deviceName}"`,
          };
        },

        deleteDevice: (deviceId) => {
          if (!canApproveDevices(get().operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          const s = get();
          if (deviceId === s.currentDeviceId) {
            return { ok: false, error: 'Cannot delete the active terminal.' };
          }
          const target = s.registeredDevices.find((d) => d.id === deviceId);
          if (!target) return { ok: false, error: 'Device not found' };
          set((cur) => ({
            registeredDevices: cur.registeredDevices.filter((d) => d.id !== deviceId),
            auditLogs: appendAudit(
              'delete',
              'device',
              deviceId,
              `Deleted device ${target.deviceName}`
            ),
          }));
          void enqueueSyncMutation('DELETE_DEVICE', `Delete device ${target.deviceName}`, {
            deviceId,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Deleted device "${target.deviceName}"` };
        },

        markAlertRead: (id) => {
          set((s) => ({
            ownerAlerts: s.ownerAlerts.map((a) => (a.id === id ? { ...a, read: true } : a)),
          }));
          void enqueueSyncMutation('ALERT_READ', `Mark alert read`, { id }).then((count) =>
            set({ pendingSyncCount: count })
          );
        },

        markAllAlertsRead: () => {
          set((s) => ({ ownerAlerts: s.ownerAlerts.map((a) => ({ ...a, read: true })) }));
          void enqueueSyncMutation('ALERTS_READ_ALL', 'Mark all alerts read', {}).then((count) =>
            set({ pendingSyncCount: count })
          );
        },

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
          if (!isAnyAdmin(get().operatorRole)) return { ok: false, error: OPS_ADMIN_ONLY_ERR };
          const parsed = CreateWarehouseSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid warehouse' };
          }
          const d = parsed.data;
          const code = d.code.toUpperCase();
          const existing = get().warehouses;
          if (existing.some((w) => w.id.toUpperCase() === code || w.code.toUpperCase() === code)) {
            return { ok: false, error: `Warehouse code ${code} already exists` };
          }
          const newWh: Warehouse = {
            id: code,
            code,
            name: d.name,
            subtitle: d.subtitle || `Karachi Warehouse · ${d.name}`,
            accentColor:
              d.accentColor ||
              WAREHOUSE_ACCENT_PALETTE[existing.length % WAREHOUSE_ACCENT_PALETTE.length],
            capacityBins: d.capacityBins,
            cols: d.capacityBins >= 200 ? 20 : 15,
          };
          set((s) => ({
            warehouses: [...s.warehouses, newWh],
            products: s.products.map((p) => ({
              ...p,
              stockByGodam: { ...p.stockByGodam, [code]: p.stockByGodam[code] ?? 0 },
            })),
            auditLogs: appendAudit('create', 'settings', code, `Added warehouse ${code} · ${d.name}`),
          }));
          void enqueueSyncMutation('ADD_WAREHOUSE', `Added ${newWh.code}`, {
            code: newWh.code,
            name: newWh.name,
            subtitle: newWh.subtitle,
            capacityBins: newWh.capacityBins,
            accentColor: newWh.accentColor,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Added warehouse ${newWh.code} · ${newWh.name}` };
        },

        removeWarehouse: (rawId, rawTransferToId) => {
          if (!isMainAdmin(get().operatorRole)) {
            return { ok: false, error: 'Only Admin 1 (Owner) can remove a godown.' };
          }
          const cleanId = rawId.trim().toUpperCase();
          const allWh = get().warehouses;
          const target = allWh.find((w) => w.id.toUpperCase() === cleanId);
          if (!target) {
            return { ok: false, error: `Godown ${cleanId} not found.` };
          }
          if (allWh.length <= 1) {
            return { ok: false, error: 'Cannot remove the last remaining godown.' };
          }

          const totalUnits = get().products.reduce(
            (sum, p) => sum + (p.stockByGodam[target.id] || 0),
            0
          );
          let destWh: Warehouse | undefined;
          if (totalUnits > 0) {
            const cleanDest = (rawTransferToId ?? '').trim().toUpperCase();
            destWh = allWh.find(
              (w) => w.id.toUpperCase() === cleanDest && w.id.toUpperCase() !== target.id.toUpperCase()
            );
            if (!destWh) {
              return {
                ok: false,
                error: `${target.name} holds ${totalUnits} pcs. Select a destination godown to move stock before removing.`,
              };
            }
          }

          set((s) => ({
            warehouses: s.warehouses.filter((w) => w.id !== target.id),
            products: s.products.map((p) => {
              const qty = p.stockByGodam[target.id] || 0;
              const nextStock = { ...p.stockByGodam };
              delete nextStock[target.id];
              if (destWh && qty > 0) {
                nextStock[destWh.id] = (nextStock[destWh.id] || 0) + qty;
              }
              return { ...p, stockByGodam: nextStock };
            }),
            auditLogs: appendAudit(
              'void',
              'settings',
              target.code,
              destWh && totalUnits > 0
                ? `Removed godown ${target.code} (${target.name}) · moved ${totalUnits} pcs to ${destWh.code}`
                : `Removed empty godown ${target.code} (${target.name})`
            ),
          }));

          void enqueueSyncMutation('REMOVE_WAREHOUSE', `Removed godown ${target.code}`, {
            id: target.id,
            ...(destWh ? { transferToId: destWh.id } : {}),
          }).then((count) => set({ pendingSyncCount: count }));

          return {
            ok: true,
            message:
              destWh && totalUnits > 0
                ? `Removed ${target.code} · moved ${totalUnits} pcs to ${destWh.code}`
                : `Removed empty godown ${target.code}`,
          };
        },

        addBrand: (rawInput) => {
          const payload = typeof rawInput === 'string' ? { name: rawInput } : rawInput;
          const parsed = CreateBrandSchema.safeParse(payload);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid brand details' };
          }
          const clean = parsed.data.name;
          if (get().brands.some((b) => b.toLowerCase() === clean.toLowerCase())) {
            return { ok: false, error: `Brand "${clean}" already exists` };
          }
          const usedCodes = new Set(
            Object.values(get().brandConfigs)
              .map((c) => c.code?.toUpperCase())
              .filter((c): c is string => Boolean(c))
          );
          const code =
            parsed.data.code?.trim().toUpperCase() || getBrandInitialCode(clean, usedCodes);
          const brandMeta: BrandMeta = {
            name: clean,
            code,
            finTypes: parsed.data.finTypes,
            minRows: Math.min(parsed.data.minRows, parsed.data.maxRows),
            maxRows: Math.max(parsed.data.minRows, parsed.data.maxRows),
            finRowConfig: parsed.data.finRowConfig,
            sizes: parsed.data.sizes,
          };
          set((s) => ({
            brands: [...s.brands, clean].sort(),
            brandConfigs: { ...s.brandConfigs, [clean]: brandMeta },
            auditLogs: appendAudit('create', 'product', code, `Added brand ${clean} (${code})`),
          }));
          void enqueueSyncMutation('ADD_BRAND', `Add brand ${clean}`, { ...brandMeta }).then(
            (count) => set({ pendingSyncCount: count })
          );
          return { ok: true, message: `Added brand "${clean}" (${code})` };
        },

        updateProductPricing: (raw) => {
          if (!isAnyAdmin(get().operatorRole)) return { ok: false, error: OPS_ADMIN_ONLY_ERR };
          const parsed = UpdateProductPricingSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid price details' };
          }
          const { productId, avgCost, sellPrice } = parsed.data;
          const target = get().products.find((p) => p.id === productId);
          if (!target) return { ok: false, error: 'Product not found' };
          const cInt = Math.round(avgCost);
          const sInt = Math.round(sellPrice);
          set((s) => ({
            products: s.products.map((p) =>
              p.id === productId ? { ...p, avgCost: cInt, sellPrice: sInt } : p
            ),
            auditLogs: appendAudit(
              'edit',
              'product',
              target.sku,
              `Updated ${target.sku} rates: Cost ${formatPkr(cInt)} · Sell ${formatPkr(sInt)}`
            ),
          }));
          void enqueueSyncMutation('UPDATE_PRICING', `Update pricing · ${target.sku}`, [
            { productId, avgCost: cInt, sellPrice: sInt },
          ]).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Updated ${target.sku} pricing.` };
        },

        updateProductDetails: (input) => {
          if (!isAnyAdmin(get().operatorRole)) return { ok: false, error: OPS_ADMIN_ONLY_ERR };
          const target = get().products.find((p) => p.id === input.productId);
          if (!target) return { ok: false, error: 'Product not found' };
          const name = input.name.trim();
          const size = input.size.trim();
          if (name.length < 2 || !size) {
            return { ok: false, error: 'Name and size are required.' };
          }
          const avgCost = Math.max(0, Math.round(input.avgCost));
          const sellPrice = Math.max(0, Math.round(input.sellPrice));
          const reorderPoint = Math.max(0, Math.round(input.reorderPoint));
          set((s) => ({
            products: s.products.map((p) =>
              p.id === input.productId
                ? {
                    ...p,
                    name,
                    size,
                    rows: input.rows?.trim() || undefined,
                    reorderPoint,
                    avgCost,
                    sellPrice,
                  }
                : p
            ),
            auditLogs: appendAudit(
              'edit',
              'product',
              target.sku,
              `Edited SKU ${target.sku}: ${name} (reorder ${reorderPoint}, sell ${formatPkr(sellPrice)})`
            ),
          }));
          void enqueueSyncMutation('UPDATE_PRODUCT', `Edit SKU ${target.sku}`, {
            ...input,
            name,
            size,
            avgCost,
            sellPrice,
            reorderPoint,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Updated ${target.sku}.` };
        },

        archiveProduct: (productId, archived) => {
          if (!isAnyAdmin(get().operatorRole)) return { ok: false, error: OPS_ADMIN_ONLY_ERR };
          const target = get().products.find((p) => p.id === productId);
          if (!target) return { ok: false, error: 'Product not found' };
          const archivedAt = archived ? new Date().toISOString() : undefined;
          set((s) => ({
            products: s.products.map((p) =>
              p.id === productId ? { ...p, archivedAt } : p
            ),
            auditLogs: appendAudit(
              archived ? 'delete' : 'edit',
              'product',
              target.sku,
              `${archived ? 'Archived' : 'Restored'} SKU ${target.sku}`
            ),
          }));
          void enqueueSyncMutation('ARCHIVE_PRODUCT', `${archived ? 'Archive' : 'Restore'} ${target.sku}`, {
            productId,
            archived,
          }).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `${archived ? 'Archived' : 'Restored'} ${target.sku}.`,
          };
        },

        bulkUpdateProductPricing: (rawUpdates) => {
          if (!isAnyAdmin(get().operatorRole)) return { ok: false, error: OPS_ADMIN_ONLY_ERR };
          const parsed = BulkUpdatePricingSchema.safeParse(rawUpdates);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid bulk update' };
          }
          const byId = new Map(
            parsed.data.map((u) => [
              u.productId,
              { productId: u.productId, avgCost: Math.round(u.avgCost), sellPrice: Math.round(u.sellPrice) },
            ])
          );
          let updatedCount = 0;
          set((s) => ({
            products: s.products.map((p) => {
              const u = byId.get(p.id);
              if (!u) return p;
              updatedCount += 1;
              return { ...p, avgCost: u.avgCost, sellPrice: u.sellPrice };
            }),
            auditLogs: appendAudit(
              'edit',
              'product',
              'bulk',
              `Bulk updated pricing for ${updatedCount} SKUs`
            ),
          }));
          void enqueueSyncMutation(
            'UPDATE_PRICING',
            `Bulk rate update (${updatedCount} SKUs)`,
            [...byId.values()]
          ).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Saved rates for ${updatedCount} SKU(s).` };
        },

        requestPriceChangeApproval: (input) => {
          const target = get().products.find((p) => p.id === input.productId);
          if (!target) return { ok: false, error: 'Product not found' };
          const cleanSell = Math.round(Number(input.requestedSellPrice) || 0);
          if (cleanSell <= 0) return { ok: false, error: 'Sell rate must be positive' };
          const state = get();
          const includeCost = state.operatorRole !== 'counter' && input.requestedCost !== undefined;
          const cleanCost = includeCost
            ? Math.max(0, Math.round(Number(input.requestedCost) || 0))
            : undefined;
          return get().createApprovalRequest({
            type: 'Price Change',
            title: `Sell Rate update — ${target.brand} ${target.name}`,
            numericAmount: cleanSell,
            amountLabel: `${formatPkr(target.sellPrice)} → ${formatPkr(cleanSell)}`,
            targetPartyOrGodam: `${target.brand} ${target.name} (${target.sku})`,
            reason: input.reason.trim() || 'Counter price update request',
            requestedBy: input.requestedBy?.trim() || state.operatorName || state.deviceName,
            requesterRole: state.operatorRole,
            productId: target.id,
            ...(includeCost ? { previousCost: target.avgCost, requestedCost: cleanCost } : {}),
            previousSellPrice: target.sellPrice,
            requestedSellPrice: cleanSell,
          });
        },

        addProduct: (raw) => {
          if (!isAnyAdmin(get().operatorRole)) return { ok: false, error: OPS_ADMIN_ONLY_ERR };
          const parsed = CreateProductSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid product details' };
          }
          const d = parsed.data;
          const usedSkus = new Set(get().products.map((p) => p.sku.toUpperCase()));
          const resolvedName =
            d.name?.trim() || [d.size, d.rows, d.finType].filter(Boolean).join(' ') || d.size;
          const finalSku = d.sku
            ? d.sku.toUpperCase()
            : generateSmartSku(d.brand, resolvedName, usedSkus);
          if (d.sku && usedSkus.has(finalSku)) {
            return { ok: false, error: `SKU ${finalSku} already exists` };
          }
          const stockByGodam: Record<GodamId, number> = Object.fromEntries(
            get().warehouses.map((w) => [w.id, 0])
          );
          stockByGodam[d.initialGodam] = d.initialQty;
          const newProd: Product = {
            id: makeUniqueId('p'),
            sku: finalSku,
            brand: d.brand,
            name: resolvedName,
            category: d.category,
            size: d.size,
            rows: d.rows || undefined,
            finType: d.finType,
            unitMode: d.unitMode,
            avgCost: Math.round(d.avgCost),
            sellPrice: Math.round(d.sellPrice),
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
                      unitCost: Math.round(d.avgCost),
                    },
                  ]
                : [],
          };
          set((s) => ({
            products: [newProd, ...s.products],
            brands: s.brands.some((b) => b.toLowerCase() === newProd.brand.toLowerCase())
              ? s.brands
              : [...s.brands, newProd.brand].sort(),
            auditLogs: appendAudit(
              'create',
              'product',
              finalSku,
              `Created SKU ${finalSku} (${newProd.brand} ${newProd.name})`
            ),
          }));
          void enqueueSyncMutation('ADD_PRODUCT', `Add SKU ${newProd.sku}`, {
            ...d,
            id: newProd.id,
            sku: finalSku,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Added ${newProd.brand} ${newProd.name} (${newProd.sku})` };
        },

        addStockIntake: (raw) => {
          if (!isAnyAdmin(get().operatorRole)) return { ok: false, error: OPS_ADMIN_ONLY_ERR };
          const parsed = StockIntakeSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid stock intake' };
          }
          const { productId, godam, qty, unitCost, date } = parsed.data;
          const products = get().products;
          const target = products.find((p) => p.id === productId);
          if (!target) return { ok: false, error: 'Product not found' };
          const cleanCost = Math.round(unitCost);
          const newAvg = computeWeightedAverageCost(
            getTotalStock(target),
            target.avgCost,
            qty,
            cleanCost
          );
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
                      { id: makeUniqueId('b'), date, godam, qty, unitCost: cleanCost },
                    ],
                  }
                : p
            ),
            auditLogs: appendAudit(
              'create',
              'batch',
              target.sku,
              `Added +${qty} pcs of ${target.sku} into ${godam} @ ${formatPkr(cleanCost)}`
            ),
          });
          void enqueueSyncMutation(
            'STOCK_INTAKE',
            `${target.sku} +${qty} into ${godam}`,
            { productId, godam, qty, unitCost: cleanCost, date }
          ).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `Added ${qty} pcs to ${godam}. New Avg Cost: ${formatPkr(newAvg)}`,
          };
        },

        receiveBatchInvoice: (raw) => {
          if (!isAnyAdmin(get().operatorRole)) return { ok: false, error: OPS_ADMIN_ONLY_ERR };
          const parsed = CreateReceivingBatchSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid receiving batch' };
          }
          const { supplierId, supplierName, godam, date, referenceNo, note, lines } = parsed.data;
          const state = get();
          const builtLines: ReceivingBatchLine[] = [];
          const workingProducts = state.products.map((p) => ({
            ...p,
            stockByGodam: { ...p.stockByGodam },
            batches: [...p.batches],
          }));
          for (const l of lines) {
            const idx = workingProducts.findIndex((p) => p.id === l.productId);
            if (idx === -1) return { ok: false, error: 'Selected SKU not found' };
            const target = workingProducts[idx];
            const cleanCost = Math.round(l.unitCost);
            const newAvg = computeWeightedAverageCost(
              getTotalStock(target),
              target.avgCost,
              l.qty,
              cleanCost
            );
            target.avgCost = newAvg;
            target.stockByGodam[godam] = (target.stockByGodam[godam] || 0) + l.qty;
            target.batches.push({
              id: makeUniqueId('b'),
              date,
              godam,
              qty: l.qty,
              unitCost: cleanCost,
            });
            builtLines.push({
              productId: target.id,
              sku: target.sku,
              brand: target.brand,
              productName: target.name,
              size: target.size,
              qty: l.qty,
              unitCost: cleanCost,
              lineTotal: Math.round(l.qty * cleanCost),
            });
          }
          const totalQty = builtLines.reduce((s, l) => s + l.qty, 0);
          const totalCost = builtLines.reduce((s, l) => s + l.lineTotal, 0);
          const batchId = nextSequentialId(
            state.receivingBatches.map((b) => b.id),
            'RCV',
            1000
          );
          const newBatch: ReceivingBatch = {
            id: batchId,
            date,
            supplierId: supplierId || undefined,
            supplierName,
            godam,
            referenceNo: referenceNo || undefined,
            note: note || undefined,
            totalQty,
            totalCost,
            lines: builtLines,
          };
          const nextSuppliers = supplierId
            ? state.suppliers.map((sup) =>
                sup.id === supplierId
                  ? { ...sup, totalBilled: sup.totalBilled + totalCost }
                  : sup
              )
            : state.suppliers;
          const supBillEntry: LedgerEntry | null = supplierId
            ? {
                id: nextSequentialId(
                  state.ledgerEntries.map((l) => l.id),
                  'LGR',
                  0,
                  4
                ),
                date,
                partyId: supplierId,
                partyName: supplierName,
                partyType: 'Supplier',
                entryType: 'Bill',
                method: 'Ledger',
                debit: 0,
                credit: totalCost,
                note: `${batchId}${referenceNo ? ` (${referenceNo})` : ''} · ${totalQty} pcs → ${godam}`,
              }
            : null;
          set({
            products: workingProducts,
            suppliers: nextSuppliers,
            receivingBatches: [newBatch, ...state.receivingBatches],
            ledgerEntries: supBillEntry ? [supBillEntry, ...state.ledgerEntries] : state.ledgerEntries,
            auditLogs: appendAudit(
              'create',
              'batch',
              batchId,
              `Received ${batchId} (${totalQty} pcs into ${godam} · ${formatPkr(totalCost)})`
            ),
          });
          void enqueueSyncMutation(
            'RECEIVE_BATCH',
            `${batchId} · ${totalQty} pcs into ${godam}`,
            parsed.data as unknown as Record<string, unknown>
          ).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `Saved ${batchId}: +${totalQty} pcs into ${godam} (${formatPkr(totalCost)})`,
            batch: newBatch,
          };
        },

        transferStock: (raw) => {
          if (!canTransferStock(get().operatorRole)) {
            return { ok: false, error: OPS_ADMIN_ONLY_ERR };
          }
          const parsed = TransferStockSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid transfer' };
          }
          const { productId, fromGodam, toGodam, qty } = parsed.data;
          const state = get();
          const target = state.products.find((p) => p.id === productId);
          if (!target) return { ok: false, error: 'Product not found' };
          const available = target.stockByGodam[fromGodam] || 0;
          if (available < qty) {
            return {
              ok: false,
              error: `Insufficient stock in ${fromGodam}: ${available} available, ${qty} requested.`,
            };
          }
          const transferId = nextSequentialId(
            state.stockTransfers.map((t) => t.id),
            'TRF',
            0,
            4
          );
          const record: StockTransferRecord = {
            id: transferId,
            date: getKarachiTodayIso(),
            createdAt: new Date().toISOString(),
            productId: target.id,
            sku: target.sku,
            productName: `${target.brand} ${target.name}`,
            fromGodam,
            toGodam,
            qty,
            status: 'posted',
            actorName: state.operatorName || ROLE_LABELS[state.operatorRole],
          };
          set({
            products: state.products.map((p) =>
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
            stockTransfers: [record, ...state.stockTransfers],
            auditLogs: appendAudit(
              'transfer',
              'transfer',
              transferId,
              `Transferred ${qty} pcs of ${target.sku} (${fromGodam} → ${toGodam})`
            ),
          });
          void enqueueSyncMutation(
            'TRANSFER_GODAM',
            `${transferId}: ${target.sku} (${fromGodam} → ${toGodam})`,
            { productId, fromGodam, toGodam, qty, id: transferId }
          ).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `${transferId}: Moved ${qty} pcs of ${target.sku} (${fromGodam} → ${toGodam})`,
            transfer: record,
          };
        },

        voidTransfer: (transferId, reason) => {
          if (!isMainAdmin(get().operatorRole)) {
            return { ok: false, error: ADMIN_ONLY_ERR };
          }
          const cleanReason = reason.trim();
          if (cleanReason.length < 3) {
            return { ok: false, error: 'Enter a short reason for reversing this transfer.' };
          }
          const s = get();
          const tr = s.stockTransfers.find((t) => t.id === transferId);
          if (!tr) return { ok: false, error: 'Transfer not found.' };
          if (tr.status === 'void') return { ok: false, error: 'Transfer is already voided.' };
          const prod = s.products.find((p) => p.id === tr.productId);
          if (!prod) return { ok: false, error: 'Product not found.' };
          const inDest = prod.stockByGodam[tr.toGodam] || 0;
          if (inDest < tr.qty) {
            return {
              ok: false,
              error: `Cannot reverse ${transferId}: ${tr.toGodam} only has ${inDest} pcs left.`,
            };
          }
          set({
            products: s.products.map((p) =>
              p.id === tr.productId
                ? {
                    ...p,
                    stockByGodam: {
                      ...p.stockByGodam,
                      [tr.toGodam]: inDest - tr.qty,
                      [tr.fromGodam]: (p.stockByGodam[tr.fromGodam] || 0) + tr.qty,
                    },
                  }
                : p
            ),
            stockTransfers: s.stockTransfers.map((t) =>
              t.id === transferId
                ? { ...t, status: 'void', voidReason: cleanReason, voidedAt: new Date().toISOString() }
                : t
            ),
            auditLogs: appendAudit(
              'void',
              'transfer',
              transferId,
              `Voided ${transferId} (${tr.qty} pcs ${tr.toGodam} → ${tr.fromGodam}): ${cleanReason}`
            ),
          });
          void enqueueSyncMutation('VOID_TRANSFER', `Void ${transferId}`, {
            transferId,
            reason: cleanReason,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Reversed ${transferId} and restored stock.` };
        },

        processInvoiceReturn: (raw) => {
          if (!canVoidDocuments(get().operatorRole)) {
            return { ok: false, error: ADMIN_ONLY_ERR };
          }
          const parsed = ProcessReturnSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid return request' };
          }
          const {
            invoiceId,
            customerId,
            walkInName,
            productId,
            godam,
            qty,
            returnUnitAmount,
            refundMethod,
            date: returnDateRaw,
            reason,
            isLeak,
          } = parsed.data;
          const state = get();
          const inv = invoiceId ? state.invoices.find((i) => i.id === invoiceId) : undefined;
          if (invoiceId && (!inv || inv.status === 'void')) {
            return { ok: false, error: 'Invoice not found or already voided' };
          }
          const origLine = inv ? inv.lines.find((l) => l.productId === productId) : undefined;
          if (inv && !origLine) return { ok: false, error: 'Product line not found on invoice' };
          if (origLine && qty > origLine.qty) {
            return { ok: false, error: `Cannot return ${qty} pcs; only ${origLine.qty} pcs billed.` };
          }
          const resolvedCustomer = inv
            ? state.customers.find((c) => c.id === inv.customerId)
            : state.customers.find((c) => c.id === customerId);
          if (!resolvedCustomer) return { ok: false, error: 'Customer party not found' };

          const origProd = state.products.find((p) => p.id === productId);
          const maxSoldPrice = origProd
            ? Math.max(origLine?.sellRate ?? 0, getProductMaxSellingPrice(state.invoices, origProd))
            : (origLine?.sellRate ?? 0);
          if (maxSoldPrice > 0 && returnUnitAmount > maxSoldPrice) {
            return {
              ok: false,
              error: `Recheck amount: Return rate ${formatPkr(returnUnitAmount)} exceeds max sold price (${formatPkr(maxSoldPrice)}).`,
            };
          }

          const refundAmount = Math.round(returnUnitAmount * qty);
          let nextProducts = state.products;
          const returnDate = returnDateRaw ?? getKarachiTodayIso();
          if (isLeak && origProd && !/\b(scrap|leak)\b/i.test(origProd.name)) {
            const scrapName = `${origProd.name} Scrap / Leak`;
            const existingScrap = state.products.find(
              (p) =>
                p.brand.toLowerCase() === origProd.brand.toLowerCase() &&
                p.name.toLowerCase() === scrapName.toLowerCase()
            );
            if (existingScrap) {
              nextProducts = state.products.map((p) =>
                p.id === existingScrap.id
                  ? {
                      ...p,
                      stockByGodam: {
                        ...p.stockByGodam,
                        [godam]: (p.stockByGodam[godam] || 0) + qty,
                      },
                    }
                  : p
              );
            } else {
              const usedSkus = new Set(state.products.map((p) => p.sku.toUpperCase()));
              const stockByGodam: Record<GodamId, number> = Object.fromEntries(
                state.warehouses.map((w) => [w.id, 0])
              );
              stockByGodam[godam] = qty;
              nextProducts = [
                {
                  id: makeUniqueId('p'),
                  sku: generateSmartSku(origProd.brand, scrapName, usedSkus),
                  brand: origProd.brand,
                  name: scrapName,
                  category: 'Scrap',
                  size: origProd.size,
                  rows: origProd.rows,
                  unitMode: origProd.unitMode,
                  avgCost: 0,
                  sellPrice: 0,
                  kgPerPc: origProd.kgPerPc,
                  reorderPoint: 0,
                  stockByGodam,
                  batches: [{ id: makeUniqueId('b'), date: returnDate, godam, qty, unitCost: 0 }],
                },
                ...state.products,
              ];
            }
          } else {
            nextProducts = state.products.map((p) =>
              p.id === productId
                ? {
                    ...p,
                    stockByGodam: {
                      ...p.stockByGodam,
                      [godam]: (p.stockByGodam[godam] || 0) + qty,
                    },
                  }
                : p
            );
          }

          const itemLabel = origLine
            ? `${origLine.brand} ${origLine.productName}`
            : origProd
              ? `${origProd.brand} ${origProd.name}`
              : productId;
          const resolvedPartyName =
            inv?.customerName ??
            (resolvedCustomer.isWalking && walkInName?.trim()
              ? `${resolvedCustomer.name} — ${walkInName.trim()}`
              : resolvedCustomer.name);
          const retId = nextSequentialId(
            state.ledgerEntries.map((l) => l.id),
            'RET',
            0,
            4
          );
          const creditEntry: LedgerEntry = {
            id: retId,
            date: returnDate,
            partyId: resolvedCustomer.id,
            partyName: resolvedPartyName,
            partyType: resolvedCustomer.isWalking ? 'Walking' : 'Customer',
            entryType: 'Return',
            method: refundMethod,
            debit: 0,
            credit: refundAmount,
            note: `Return (${isLeak ? 'Leak / Scrap' : 'Fresh'}) ${inv ? inv.id : 'Direct'} · ${itemLabel} (${qty} pcs @ ${formatPkr(returnUnitAmount)}): ${reason}`,
          };
          set({
            products: nextProducts,
            ledgerEntries: [creditEntry, ...state.ledgerEntries],
            auditLogs: appendAudit(
              'return',
              'invoice',
              inv?.id ?? retId,
              `Return ${qty} pcs (${isLeak ? 'Leak' : 'Fresh'}) · ${formatPkr(refundAmount)} (${refundMethod})`
            ),
          });
          void enqueueSyncMutation('INVOICE_RETURN', `Return ${retId}`, parsed.data).then((count) =>
            set({ pendingSyncCount: count })
          );
          return {
            ok: true,
            message: `Processed ${retId}: ${qty} pc return (${formatPkr(refundAmount)} via ${refundMethod}).`,
          };
        },

        createInvoice: (raw) => {
          const parsed = CreateInvoiceSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid invoice data' };
          }
          const {
            draftId,
            customerId,
            walkInName,
            comment,
            status,
            paymentMethod,
            bankAccountId,
            paidAmount,
            date,
            dueDate,
            lines,
          } = parsed.data;
          const state = get();
          if (status !== 'draft' && isDateLocked(date, state.booksLockedUntil)) {
            return { ok: false, error: formatLockedPeriodError(state.booksLockedUntil!) };
          }
          const todayIso = getKarachiTodayIso();
          if (!isMainAdmin(state.operatorRole) && date !== todayIso) {
            return { ok: false, error: 'Invoice date is locked to today. Only Admin 1 can change invoice date.' };
          }
          const customer = state.customers.find((c) => c.id === customerId);
          if (!customer) return { ok: false, error: 'Customer not found' };

          const isCredit = paymentMethod === 'Credit';
          const baseMethod: 'Cash' | 'Bank' | 'Credit' = isCredit
            ? 'Credit'
            : normalizeBaseMethod(paymentMethod);
          const resolvedBankId =
            baseMethod === 'Bank'
              ? bankAccountId || state.bankAccounts.find((b) => b.isActive)?.id
              : undefined;

          if (baseMethod === 'Bank' && !resolvedBankId) {
            return { ok: false, error: 'Select a bank or mobile wallet account.' };
          }

          const workingStock = new Map<string, Record<GodamId, number>>();
          for (const p of state.products) workingStock.set(p.id, { ...p.stockByGodam });

          const builtLines: InvoiceLine[] = [];
          for (const line of lines) {
            const prod = state.products.find((p) => p.id === line.productId && !p.archivedAt);
            if (!prod) return { ok: false, error: 'Selected product not found or archived' };
            if (line.unitMode === 'kg' && line.weightKg <= 0) {
              return { ok: false, error: `Enter valid weight (kg) for ${prod.name}` };
            }
            const currentStock = workingStock.get(prod.id)!;
            if (status === 'posted') {
              const check = checkGodamStockAvailability(
                { ...prod, stockByGodam: currentStock },
                line.godam,
                line.qty,
                state.warehouses.map((w) => w.id)
              );
              if (!check.canFulfillFromSelected) {
                const alt =
                  check.alternateGodams.length > 0
                    ? ` Available in: ${check.alternateGodams
                        .map((a) => `${a.godam} (${a.available})`)
                        .join(', ')}.`
                    : '';
                return {
                  ok: false,
                  error: `Insufficient stock in ${line.godam} for ${prod.sku}: ${check.availableInSelected} available, ${line.qty} requested.${alt}`,
                };
              }
              currentStock[line.godam] = Math.max(0, (currentStock[line.godam] || 0) - line.qty);
            }
            const amounts = computeLineAmounts({
              unitMode: line.unitMode,
              qty: line.qty,
              weightKg: line.unitMode === 'kg' ? Number(line.weightKg.toFixed(2)) : 0,
              sellRate: Math.round(line.sellRate),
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
              sellRate: Math.round(line.sellRate),
              avgCostSnapshot: prod.avgCost,
              lineTotal: amounts.lineTotal,
              lineProfit: amounts.lineProfit,
            });
          }

          const subtotal = builtLines.reduce((s, l) => s + l.lineTotal, 0);
          const totalProfit = builtLines.reduce((s, l) => s + l.lineProfit, 0);
          const hasNamedWalkIn = customer.isWalking && Boolean(walkInName?.trim());
          const effectivePaid = isCredit
            ? Math.min(subtotal, Math.max(0, Math.round(paidAmount)))
            : Math.min(subtotal, paidAmount > 0 ? Math.round(paidAmount) : subtotal);

          if (status === 'posted' && customer.isWalking && !hasNamedWalkIn && effectivePaid < subtotal) {
            return {
              ok: false,
              error: 'Walking Customer (Cash) requires full payment. Pick a party for credit billing.',
            };
          }

          const prefix = state.shopSettings.invoicePrefix || 'INV';
          const existingDraft = draftId
            ? state.invoices.find((i) => i.id === draftId && i.status === 'draft')
            : undefined;
          const invoiceId = existingDraft
            ? existingDraft.id
            : nextSequentialId(
                state.invoices.map((inv) => inv.id),
                prefix,
                1045
              );
          const cleanWalkIn = customer.isWalking && walkInName?.trim() ? walkInName.trim() : undefined;
          const resolvedCustomerName = cleanWalkIn ?? customer.name;
          const newInvoice: Invoice = {
            id: invoiceId,
            date,
            dueDate: isCredit ? dueDate || date : undefined,
            customerId: customer.id,
            customerName: resolvedCustomerName,
            walkInName: cleanWalkIn,
            comment: comment?.trim() || undefined,
            isWalking: customer.isWalking,
            status,
            paymentMethod: baseMethod,
            bankAccountId: resolvedBankId,
            paidAmount: status === 'posted' ? effectivePaid : effectivePaid,
            subtotal,
            totalProfit,
            version: (existingDraft?.version ?? 0) + 1,
            deviceName: state.deviceName,
            lines: builtLines,
          };

          const remainingInvoices = state.invoices.filter((i) => i.id !== invoiceId);
          if (status === 'draft') {
            set({
              invoices: [newInvoice, ...remainingInvoices],
              auditLogs: appendAudit(
                existingDraft ? 'edit' : 'create',
                'invoice',
                invoiceId,
                `Saved draft ${invoiceId} for ${resolvedCustomerName} (${formatPkr(subtotal)})`
              ),
            });
            return {
              ok: true,
              message: `Saved draft ${invoiceId} (${formatPkr(subtotal)}). Post when ready.`,
              invoice: newInvoice,
            };
          }

          const newLedgerEntries: LedgerEntry[] = [
            {
              id: nextSequentialId(
                state.ledgerEntries.map((l) => l.id),
                'LGB',
                0,
                4
              ),
              date,
              partyId: customer.id,
              partyName: resolvedCustomerName,
              partyType: customer.isWalking ? 'Walking' : 'Customer',
              entryType: 'Bill',
              method: customer.isWalking && !isCredit ? (baseMethod === 'Bank' ? 'Bank' : 'Cash') : 'Ledger',
              bankAccountId: customer.isWalking && baseMethod === 'Bank' ? resolvedBankId : undefined,
              debit: subtotal,
              credit: 0,
              note: `${invoiceId} · ${builtLines.map((l) => `${l.brand} (${l.godam})`).join(', ')}`,
            },
          ];

          if (effectivePaid > 0) {
            newLedgerEntries.push({
              id: nextSequentialId(
                state.ledgerEntries.map((l) => l.id),
                'PAY',
                0,
                4
              ),
              date,
              partyId: customer.id,
              partyName: resolvedCustomerName,
              partyType: customer.isWalking ? 'Walking' : 'Customer',
              entryType: 'Payment',
              method: baseMethod === 'Bank' ? 'Bank' : 'Cash',
              bankAccountId: baseMethod === 'Bank' ? resolvedBankId : undefined,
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
            invoices: [newInvoice, ...remainingInvoices],
            ledgerEntries: [...newLedgerEntries, ...state.ledgerEntries],
            auditLogs: appendAudit(
              'post',
              'invoice',
              invoiceId,
              `Posted ${invoiceId} for ${resolvedCustomerName} (${formatPkr(subtotal)} · ${paymentMethod})`
            ),
            ownerAlerts: [
              createAlertEntry({
                deviceName: state.deviceName,
                actorRole: state.operatorRole,
                title: `${invoiceId} posted`,
                detail: `${resolvedCustomerName} · ${formatPkr(subtotal)} (${paymentMethod})`,
                refId: invoiceId,
              }),
              ...state.ownerAlerts,
            ].slice(0, 60),
          });

          if (draftId) {
            void enqueueSyncMutation(
              'POST_DRAFT_INVOICE',
              `${invoiceId} · Post draft`,
              { invoiceId: draftId }
            ).then((count) => set({ pendingSyncCount: count }));
          } else {
            void enqueueSyncMutation(
              'INVOICE',
              `${invoiceId} · ${resolvedCustomerName} · ${formatPkr(subtotal)}`,
              {
                customerId,
                walkInName: cleanWalkIn,
                comment: newInvoice.comment,
                status: 'posted',
                paymentMethod,
                bankAccountId: resolvedBankId,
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
          }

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
            message: `Posted ${invoiceId} for ${resolvedCustomerName} (${formatPkr(subtotal)})`,
            invoice: newInvoice,
          };
        },

        postDraftInvoice: (invoiceId) => {
          const s = get();
          const draft = s.invoices.find((i) => i.id === invoiceId);
          if (!draft) return { ok: false, error: 'Draft bill not found.' };
          if (draft.status !== 'draft') return { ok: false, error: 'Only drafts can be posted.' };
          return get().createInvoice({
            draftId: draft.id,
            customerId: draft.customerId,
            walkInName: draft.walkInName,
            comment: draft.comment,
            status: 'posted',
            paymentMethod: draft.paymentMethod,
            bankAccountId: draft.bankAccountId,
            paidAmount: draft.paidAmount,
            date: draft.date,
            dueDate: draft.dueDate,
            lines: draft.lines.map((l) => ({
              productId: l.productId,
              godam: l.godam,
              unitMode: l.unitMode,
              qty: l.qty,
              weightKg: l.weightKg,
              sellRate: l.sellRate,
            })),
          });
        },

        voidInvoice: (invoiceId, reason) => {
          const cleanReason = reason.trim();
          if (cleanReason.length < 3) {
            return { ok: false, error: 'Enter a clear reason before voiding this bill.' };
          }
          const s = get();
          const inv = s.invoices.find((i) => i.id === invoiceId);
          if (!canVoidDocuments(s.operatorRole)) {
            return { ok: false, error: ADMIN_ONLY_ERR };
          }
          if (!inv) return { ok: false, error: 'Bill not found.' };
          if (inv.status === 'void') return { ok: false, error: 'Bill is already voided.' };
          if (inv.status !== 'draft' && isDateLocked(inv.date, s.booksLockedUntil)) {
            return { ok: false, error: formatLockedPeriodError(s.booksLockedUntil!) };
          }

          if (inv.status === 'draft') {
            set({
              invoices: s.invoices.map((i) =>
                i.id === invoiceId
                  ? {
                      ...i,
                      status: 'void',
                      voidReason: cleanReason,
                      voidedAt: new Date().toISOString(),
                      voidedBy: s.operatorName || ROLE_LABELS[s.operatorRole],
                    }
                  : i
              ),
              auditLogs: appendAudit('void', 'invoice', invoiceId, `Discarded draft ${invoiceId}: ${cleanReason}`),
            });
            return { ok: true, message: `Draft ${invoiceId} voided.` };
          }

          // Restore stock for every line on the posted bill
          const restoredStock = new Map<string, Record<GodamId, number>>();
          for (const p of s.products) restoredStock.set(p.id, { ...p.stockByGodam });
          for (const l of inv.lines) {
            const cur = restoredStock.get(l.productId);
            if (cur) cur[l.godam] = (cur[l.godam] || 0) + l.qty;
          }

          // Exact double-entry reversal:
          // 1) Credit entry reverses original Bill debit (wipes receivable/sale)
          // 2) Debit entry on matching Cash/Bank reverses any Cash/Bank payment collected (refunds drawer/bank)
          const invEntries = s.ledgerEntries.filter(
            (e) =>
              e.partyId === inv.customerId &&
              e.note.includes(inv.id) &&
              (e.entryType === 'Bill' || e.entryType === 'Payment')
          );
          const totalCollectedFromEntries = invEntries
            .filter((e) => e.entryType === 'Payment')
            .reduce((sum, e) => sum + e.credit, 0);
          const collectedToReverse = Math.max(inv.paidAmount, totalCollectedFromEntries);

          const today = getKarachiTodayIso();
          const revEntries: LedgerEntry[] = [];
          const existingIds = s.ledgerEntries.map((e) => e.id);

          revEntries.push({
            id: nextSequentialId(existingIds, 'REV', 0, 4),
            date: today,
            partyId: inv.customerId,
            partyName: inv.customerName,
            partyType: inv.isWalking ? 'Walking' : 'Customer',
            entryType: 'Reversal',
            method: 'Ledger',
            debit: 0,
            credit: inv.subtotal,
            note: `Void ${inv.id} bill reversal · ${cleanReason}`,
          });

          const paymentRows = invEntries.filter((e) => e.entryType === 'Payment');
          if (paymentRows.length > 0) {
            let offset = 1;
            for (const pay of paymentRows) {
              revEntries.push({
                id: nextSequentialId([...existingIds, ...revEntries.map((r) => r.id)], 'REV', 0, 4),
                date: today,
                partyId: inv.customerId,
                partyName: inv.customerName,
                partyType: inv.isWalking ? 'Walking' : 'Customer',
                entryType: 'Reversal',
                method: pay.method === 'Bank' ? 'Bank' : 'Cash',
                bankAccountId: pay.bankAccountId,
                debit: pay.credit,
                credit: 0,
                note: `Void ${inv.id} payment reversal (${pay.id.toUpperCase()}) · ${cleanReason}`,
              });
              offset += 1;
            }
            void offset;
          } else if (collectedToReverse > 0) {
            revEntries.push({
              id: nextSequentialId([...existingIds, ...revEntries.map((r) => r.id)], 'REV', 0, 4),
              date: today,
              partyId: inv.customerId,
              partyName: inv.customerName,
              partyType: inv.isWalking ? 'Walking' : 'Customer',
              entryType: 'Reversal',
              method: inv.paymentMethod === 'Bank' ? 'Bank' : 'Cash',
              bankAccountId: inv.bankAccountId,
              debit: collectedToReverse,
              credit: 0,
              note: `Void ${inv.id} payment reversal · ${cleanReason}`,
            });
          }

          set({
            products: s.products.map((p) => ({
              ...p,
              stockByGodam: restoredStock.get(p.id) ?? p.stockByGodam,
            })),
            invoices: s.invoices.map((i) =>
              i.id === invoiceId
                ? {
                    ...i,
                    status: 'void',
                    voidReason: cleanReason,
                    voidedAt: new Date().toISOString(),
                    voidedBy: s.operatorName || ROLE_LABELS[s.operatorRole],
                  }
                : i
            ),
            ledgerEntries: [...revEntries, ...s.ledgerEntries],
            auditLogs: appendAudit(
              'void',
              'invoice',
              invoiceId,
              `Voided ${invoiceId}: restored stock & reversed ${formatPkr(inv.subtotal)} (${cleanReason})`
            ),
          });

          void enqueueSyncMutation('VOID_INVOICE', `Void ${invoiceId}`, {
            invoiceId,
            reason: cleanReason,
          }).then((count) => set({ pendingSyncCount: count }));

          return {
            ok: true,
            message: `${invoiceId} voided — stock restored & khata/cash reversed.`,
          };
        },

        recordPayment: (raw) => {
          const parsed = PaymentEntrySchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid payment' };
          }
          const { customerId, invoiceId, amount, method, bankAccountId, entryType, date, note } =
            parsed.data;
          const s = get();
          const customer = s.customers.find((c) => c.id === customerId);
          if (!customer) return { ok: false, error: 'Customer not found' };

          // P0 BUG #2 FIX: Strict overpayment cap against invoice due / customer balance
          if (invoiceId) {
            const targetInv = s.invoices.find((i) => i.id === invoiceId);
            if (!targetInv || targetInv.status === 'void' || targetInv.status === 'draft') {
              return { ok: false, error: 'Select a valid posted bill to settle.' };
            }
            const remaining = Math.max(0, targetInv.subtotal - targetInv.paidAmount);
            if (remaining <= 0) {
              return { ok: false, error: `${invoiceId} is already paid in full (Balance Due: Rs 0).` };
            }
            if (amount > remaining) {
              return {
                ok: false,
                error: `Overpayment blocked: ${formatPkr(amount)} exceeds remaining due ${formatPkr(remaining)} on ${invoiceId}.`,
              };
            }
          } else if (entryType === 'Payment') {
            const bal = computeCustomerBalance(customer, s.ledgerEntries);
            if (bal.netReceivable <= 0) {
              return {
                ok: false,
                error: `${customer.name} has Rs 0 due. Choose "Advance" to record extra credit.`,
              };
            }
            if (amount > bal.netReceivable) {
              return {
                ok: false,
                error: `Overpayment blocked: ${formatPkr(amount)} exceeds balance due ${formatPkr(bal.netReceivable)}.`,
              };
            }
          }

          const baseMethod = normalizeBaseMethod(method);
          const resolvedBankId =
            baseMethod === 'Bank'
              ? bankAccountId || s.bankAccounts.find((b) => b.isActive)?.id
              : undefined;
          const payId = nextSequentialId(
            s.ledgerEntries.map((l) => l.id),
            'PAY',
            0,
            4
          );
          const entry: LedgerEntry = {
            id: payId,
            date,
            partyId: customer.id,
            partyName: customer.name,
            partyType: customer.isWalking ? 'Walking' : 'Customer',
            entryType,
            method: baseMethod,
            bankAccountId: resolvedBankId,
            debit: 0,
            credit: Math.round(amount),
            note: note?.trim()
              ? invoiceId && !note.includes(invoiceId)
                ? `${invoiceId} · ${note.trim()}`
                : note.trim()
              : invoiceId
                ? `${invoiceId} · Settlement via ${method}`
                : `${entryType} via ${method}`,
          };
          set({
            invoices: invoiceId
              ? s.invoices.map((inv) =>
                  inv.id === invoiceId
                    ? { ...inv, paidAmount: Math.min(inv.subtotal, inv.paidAmount + Math.round(amount)) }
                    : inv
                )
              : s.invoices,
            ledgerEntries: [entry, ...s.ledgerEntries],
            auditLogs: appendAudit(
              'payment',
              'payment',
              payId,
              `${entryType} ${formatPkr(amount)} from ${customer.name} (${method})`
            ),
          });
          void enqueueSyncMutation(
            'PAYMENT',
            `${customer.name} ${entryType} ${formatPkr(amount)}`,
            {
              customerId,
              ...(invoiceId ? { invoiceId } : {}),
              amount: Math.round(amount),
              method: baseMethod,
              bankAccountId: resolvedBankId,
              entryType,
              date,
              note: entry.note,
            }
          ).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `Recorded ${payId}: ${formatPkr(amount)} from ${customer.name}.`,
          };
        },

        recordLedgerAdjustment: (raw) => {
          const parsed = LedgerAdjustmentSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid adjustment' };
          }
          const { customerId, entryType, amount, method, bankAccountId, date, note } = parsed.data;
          const s = get();
          const customer = s.customers.find((c) => c.id === customerId);
          if (!customer) return { ok: false, error: 'Customer not found' };
          const baseMethod = normalizeBaseMethod(method);
          const resolvedBankId =
            baseMethod === 'Bank'
              ? bankAccountId || s.bankAccounts.find((b) => b.isActive)?.id
              : undefined;
          const adjId = nextSequentialId(
            s.ledgerEntries.map((l) => l.id),
            entryType === 'Loan' ? 'LON' : 'REV',
            0,
            4
          );
          const entry: LedgerEntry = {
            id: adjId,
            date,
            partyId: customer.id,
            partyName: customer.name,
            partyType: customer.isWalking ? 'Walking' : 'Customer',
            entryType,
            method: baseMethod,
            bankAccountId: resolvedBankId,
            debit: Math.round(amount),
            credit: 0,
            note: note || `${entryType} via ${method}`,
          };
          set({
            ledgerEntries: [entry, ...s.ledgerEntries],
            auditLogs: appendAudit(
              'create',
              'payment',
              adjId,
              `${entryType} ${formatPkr(amount)} (${method}) · ${customer.name}`
            ),
          });
          void enqueueSyncMutation(
            'LEDGER_ADJUSTMENT',
            `${customer.name} ${entryType} ${formatPkr(amount)}`,
            { customerId, entryType, amount: Math.round(amount), method: baseMethod, bankAccountId: resolvedBankId, date, note }
          ).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `Recorded ${adjId}: ${entryType} ${formatPkr(amount)} (${method}).`,
          };
        },

        addSupplier: (raw) => {
          const parsed = CreateSupplierSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid supplier' };
          }
          const d = parsed.data;
          const s = get();
          if (
            s.suppliers.some(
              (sup) => !sup.deletedAt && sup.vendorName.toLowerCase() === d.vendorName.toLowerCase()
            )
          ) {
            return { ok: false, error: `Supplier "${d.vendorName}" already exists` };
          }
          const sup: SupplierPayable = {
            id: makeUniqueId('sup'),
            vendorName: d.vendorName,
            city: d.city || 'Karachi',
            phone: d.phone || undefined,
            totalBilled: Math.round(d.openingPayable),
            totalPaid: 0,
            note: d.note || '',
          };
          const openingEntry: LedgerEntry | null =
            d.openingPayable > 0
              ? {
                  id: nextSequentialId(
                    s.ledgerEntries.map((l) => l.id),
                    'OPN',
                    0,
                    4
                  ),
                  date: getKarachiTodayIso(),
                  partyId: sup.id,
                  partyName: sup.vendorName,
                  partyType: 'Supplier',
                  entryType: 'Opening',
                  method: 'Ledger',
                  debit: 0,
                  credit: Math.round(d.openingPayable),
                  note: d.note || 'Opening supplier payable balance',
                }
              : null;
          set({
            suppliers: [sup, ...s.suppliers],
            ledgerEntries: openingEntry ? [openingEntry, ...s.ledgerEntries] : s.ledgerEntries,
            auditLogs: appendAudit(
              'create',
              'supplier',
              sup.id,
              `Added supplier ${sup.vendorName}`
            ),
          });
          void enqueueSyncMutation('ADD_SUPPLIER', `Add supplier ${sup.vendorName}`, {
            id: sup.id,
            vendorName: sup.vendorName,
            city: sup.city,
            phone: sup.phone,
            openingPayable: Math.round(d.openingPayable),
            note: sup.note,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Added supplier "${sup.vendorName}"`, supplier: sup };
        },

        updateSupplier: (raw) => {
          const parsed = UpdateSupplierSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid supplier' };
          }
          const d = parsed.data;
          const target = get().suppliers.find((sup) => sup.id === d.id && !sup.deletedAt);
          if (!target) return { ok: false, error: 'Supplier not found' };
          set((s) => ({
            suppliers: s.suppliers.map((sup) =>
              sup.id === d.id
                ? {
                    ...sup,
                    vendorName: d.vendorName,
                    city: d.city || 'Karachi',
                    phone: d.phone || undefined,
                    note: d.note || '',
                  }
                : sup
            ),
            auditLogs: appendAudit('edit', 'supplier', d.id, `Updated supplier ${d.vendorName}`),
          }));
          void enqueueSyncMutation('UPDATE_SUPPLIER', `Update supplier ${d.vendorName}`, d).then(
            (count) => set({ pendingSyncCount: count })
          );
          return { ok: true, message: `Updated "${d.vendorName}".` };
        },

        deleteSupplier: (id) => {
          const s = get();
          const target = s.suppliers.find((sup) => sup.id === id && !sup.deletedAt);
          if (!target) return { ok: false, error: 'Supplier not found' };
          const bal = computeSupplierBalance(target, s.ledgerEntries);
          if (bal.netPayable > 0 && !isAnyAdmin(s.operatorRole)) {
            return {
              ok: false,
              error: `Cannot delete ${target.vendorName} while balance payable is ${formatPkr(bal.netPayable)}.`,
            };
          }
          set({
            suppliers: s.suppliers.map((sup) =>
              sup.id === id ? { ...sup, deletedAt: new Date().toISOString() } : sup
            ),
            auditLogs: appendAudit(
              'delete',
              'supplier',
              id,
              `Archived supplier ${target.vendorName}`
            ),
          });
          void enqueueSyncMutation('DELETE_SUPPLIER', `Delete supplier ${target.vendorName}`, {
            id,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Removed "${target.vendorName}".` };
        },

        recordSupplierPayment: (raw) => {
          const parsed = SupplierPaymentSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid payment' };
          }
          const { supplierId, amount, method, bankAccountId, date, note } = parsed.data;
          const s = get();
          const supplier = s.suppliers.find((sup) => sup.id === supplierId && !sup.deletedAt);
          if (!supplier) return { ok: false, error: 'Supplier not found' };

          const bal = computeSupplierBalance(supplier, s.ledgerEntries);
          if (bal.netPayable <= 0) {
            return { ok: false, error: `${supplier.vendorName} has Rs 0 payable.` };
          }
          if (amount > bal.netPayable) {
            return {
              ok: false,
              error: `Overpayment blocked: ${formatPkr(amount)} exceeds payable ${formatPkr(bal.netPayable)}.`,
            };
          }

          const baseMethod = normalizeBaseMethod(method);
          const resolvedBankId =
            baseMethod === 'Bank'
              ? bankAccountId || s.bankAccounts.find((b) => b.isActive)?.id
              : undefined;
          const payId = nextSequentialId(
            s.ledgerEntries.map((l) => l.id),
            'SPY',
            0,
            4
          );
          const entry: LedgerEntry = {
            id: payId,
            date,
            partyId: supplier.id,
            partyName: supplier.vendorName,
            partyType: 'Supplier',
            entryType: 'Payable',
            method: baseMethod,
            bankAccountId: resolvedBankId,
            debit: Math.round(amount),
            credit: 0,
            note: note || `Vendor payment via ${method}`,
          };
          set({
            suppliers: s.suppliers.map((sup) =>
              sup.id === supplierId ? { ...sup, totalPaid: sup.totalPaid + Math.round(amount) } : sup
            ),
            ledgerEntries: [entry, ...s.ledgerEntries],
            auditLogs: appendAudit(
              'payment',
              'supplier',
              payId,
              `Paid ${formatPkr(amount)} to ${supplier.vendorName} (${method})`
            ),
          });
          void enqueueSyncMutation(
            'SUPPLIER_PAYMENT',
            `Paid ${supplier.vendorName} ${formatPkr(amount)}`,
            { supplierId, amount: Math.round(amount), method: baseMethod, bankAccountId: resolvedBankId, date, note: entry.note }
          ).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `Paid ${formatPkr(amount)} to ${supplier.vendorName} (${method}).`,
          };
        },

        recordExpense: (raw) => {
          const parsed = ExpenseEntrySchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid expense' };
          }
          const d = parsed.data;
          const s = get();
          if (isDateLocked(d.date, s.booksLockedUntil)) {
            return { ok: false, error: formatLockedPeriodError(s.booksLockedUntil!) };
          }
          const cash = isCashMethod(d.method);
          const resolvedBankId = !cash
            ? d.bankAccountId || undefined
            : undefined;
          if (!cash && !resolvedBankId) {
            return {
              ok: false,
              error: 'Select a specific bank or wallet account for non-cash expenses.',
            };
          }
          const expId = nextSequentialId(
            s.expenses.map((e) => e.id),
            'EXP',
            0,
            4
          );
          const exp: ExpenseRecord = {
            id: expId,
            date: d.date,
            title: d.title,
            category: d.category,
            amount: Math.round(d.amount),
            method: cash ? 'Cash' : 'Bank',
            paymentLabel: resolvePaymentLabel(d.method),
            bankAccountId: resolvedBankId,
            status: 'posted',
          };
          set({
            expenses: [exp, ...s.expenses],
            auditLogs: appendAudit(
              'create',
              'expense',
              expId,
              `Logged expense ${expId}: ${exp.title} (${formatPkr(exp.amount)} · ${exp.paymentLabel})`
            ),
          });
          void enqueueSyncMutation('EXPENSE', `${expId} · ${exp.title}`, {
            id: expId,
            title: exp.title,
            category: exp.category,
            amount: exp.amount,
            method: exp.method,
            paymentLabel: exp.paymentLabel,
            bankAccountId: exp.bankAccountId,
            date: exp.date,
          }).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `Logged ${expId}: ${exp.title} (${formatPkr(exp.amount)})`,
          };
        },

        voidExpense: (expenseId, reason) => {
          const cleanReason = reason.trim();
          if (cleanReason.length < 3) {
            return { ok: false, error: 'Enter a reason before voiding this expense.' };
          }
          const s = get();
          if (!isMainAdmin(s.operatorRole)) {
            return { ok: false, error: ADMIN_ONLY_ERR };
          }
          const target = s.expenses.find((e) => e.id === expenseId);
          if (!target) return { ok: false, error: 'Expense not found.' };
          if (target.status === 'void') return { ok: false, error: 'Already voided.' };
          if (isDateLocked(target.date, s.booksLockedUntil)) {
            return { ok: false, error: formatLockedPeriodError(s.booksLockedUntil!) };
          }
          set({
            expenses: s.expenses.map((e) =>
              e.id === expenseId
                ? {
                    ...e,
                    status: 'void',
                    voidReason: cleanReason,
                    voidedAt: new Date().toISOString(),
                    voidedBy: s.operatorName || ROLE_LABELS[s.operatorRole],
                  }
                : e
            ),
            auditLogs: appendAudit(
              'void',
              'expense',
              expenseId,
              `Voided expense ${expenseId} (${formatPkr(target.amount)}): ${cleanReason}`
            ),
          });
          void enqueueSyncMutation('VOID_EXPENSE', `Void ${expenseId}`, {
            expenseId,
            reason: cleanReason,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `${expenseId} voided and balance restored.` };
        },

        recordShiftClosing: (raw) => {
          const parsed = ShiftClosingSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid shift close' };
          }
          const s = get();
          const drawer = computeCashDrawerSummary(
            s.openingCash,
            s.openingBank,
            s.ledgerEntries,
            s.expenses
          );
          const variance = Math.round(parsed.data.countedCash) - drawer.cashInDrawer;
          const shiftId = nextSequentialId(
            s.shifts.map((sh) => sh.id),
            'SHF',
            901
          );
          const closing: ShiftClosing = {
            id: shiftId,
            date: parsed.data.date,
            operatorName: parsed.data.operatorName,
            expectedCash: drawer.cashInDrawer,
            countedCash: Math.round(parsed.data.countedCash),
            variance,
            bankTotal: drawer.bankBalance,
            note:
              parsed.data.note ||
              (variance === 0 ? 'Balanced drawer close' : 'Drawer variance recorded'),
          };
          set({
            shifts: [closing, ...s.shifts],
            auditLogs: appendAudit(
              'create',
              'payment',
              shiftId,
              `Shift closed by ${closing.operatorName}: counted ${formatPkr(closing.countedCash)} (variance ${formatPkr(variance)})`
            ),
          });
          void enqueueSyncMutation('SHIFT_CLOSE', `${shiftId} · ${closing.operatorName}`, {
            ...closing,
          }).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `Closed ${shiftId} (Variance: ${formatPkr(variance)})`,
          };
        },

        updateOpeningBalances: (raw) => {
          if (!isMainAdmin(get().operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          const parsed = OpeningBalanceSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid balances' };
          }
          set((s) => ({
            openingCash: Math.round(parsed.data.openingCash),
            openingBank: Math.round(parsed.data.openingBank),
            openingPayable: Math.round(parsed.data.openingPayable),
            startDate: parsed.data.startDate,
            booksLockedUntil:
              parsed.data.booksLockedUntil !== undefined
                ? parsed.data.booksLockedUntil
                : s.booksLockedUntil,
            auditLogs: appendAudit(
              'settings',
              'settings',
              'opening',
              `Updated opening balances: Cash ${formatPkr(parsed.data.openingCash)} · Bank ${formatPkr(parsed.data.openingBank)}`
            ),
          }));
          void enqueueSyncMutation('OPENING_BALANCES', 'Opening balances updated', parsed.data).then(
            (count) => set({ pendingSyncCount: count })
          );
          return { ok: true, message: 'Opening balances updated.' };
        },

        setBooksLockedUntil: (date) => {
          const s = get();
          if (!isMainAdmin(s.operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return { ok: false, error: 'Enter a valid YYYY-MM-DD closing lock date.' };
          }
          set({
            booksLockedUntil: date,
            auditLogs: appendAudit(
              'settings',
              'settings',
              'period-lock',
              date ? `Locked accounting books through ${date}` : 'Unlocked accounting fiscal period'
            ),
          });
          void enqueueSyncMutation('OPENING_BALANCES', 'Fiscal period lock updated', {
            openingCash: s.openingCash,
            openingBank: s.openingBank,
            openingPayable: s.openingPayable,
            startDate: s.startDate,
            booksLockedUntil: date,
          }).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: date
              ? `Fiscal period locked through ${date}.`
              : 'Fiscal period lock removed.',
          };
        },

        setOpeningStockForSku: (raw) => {
          if (!isMainAdmin(get().operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          const parsed = OpeningStockUpdateSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid opening stock' };
          }
          const { productId, godam, qty, avgCost } = parsed.data;
          const target = get().products.find((p) => p.id === productId);
          if (!target) return { ok: false, error: 'SKU not found' };
          const cInt = Math.round(avgCost);
          set((s) => ({
            products: s.products.map((p) =>
              p.id === productId
                ? {
                    ...p,
                    avgCost: cInt,
                    stockByGodam: { ...p.stockByGodam, [godam]: qty },
                  }
                : p
            ),
            auditLogs: appendAudit(
              'edit',
              'product',
              target.sku,
              `Set opening stock ${target.sku} (${godam}): ${qty} pcs @ ${formatPkr(cInt)}`
            ),
          }));
          void enqueueSyncMutation('OPENING_STOCK', `Opening stock ${target.sku}`, parsed.data).then(
            (count) => set({ pendingSyncCount: count })
          );
          return { ok: true, message: `Updated opening stock for ${target.sku}.` };
        },

        addCustomer: (name, city, openingReceivable, phone) => {
          const cleanName = name.trim();
          const cleanCity = city.trim() || 'Karachi';
          if (cleanName.length < 2) {
            return { ok: false, error: 'Customer name must be at least 2 characters.' };
          }
          const safeOpening = Math.max(0, Math.round(Number.isFinite(openingReceivable) ? openingReceivable : 0));
          const newCust: Customer = {
            id: makeUniqueId('c'),
            name: cleanName,
            city: cleanCity,
            phone: phone?.trim() || undefined,
            isWalking: false,
            openingReceivable: safeOpening,
          };
          set((s) => ({
            customers: [...s.customers, newCust],
            auditLogs: appendAudit(
              'create',
              'customer',
              newCust.id,
              `Registered customer ${cleanName} (${cleanCity})`
            ),
          }));
          void enqueueSyncMutation('ADD_CUSTOMER', `Add customer ${cleanName}`, {
            id: newCust.id,
            name: cleanName,
            city: cleanCity,
            phone: newCust.phone,
            openingReceivable: safeOpening,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Registered ${cleanName}`, customer: newCust };
        },

        createApprovalRequest: (raw) => {
          const parsed = CreateApprovalSchema.safeParse(raw);
          if (!parsed.success) {
            return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' };
          }
          const d = parsed.data;
          const prefixMap: Record<ApprovalItem['type'], string> = {
            'Price Change': 'PRC',
            Discount: 'DSC',
            Expense: 'EXP',
            'Write-off': 'WRF',
            Transfer: 'TRF',
          };
          const refCode = nextSequentialId(
            get().approvals.map((a) => a.refCode),
            prefixMap[d.type],
            210
          );
          const item: ApprovalItem = {
            id: makeUniqueId('apr'),
            refCode,
            type: d.type,
            title: d.title,
            numericAmount: Math.round(d.numericAmount),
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
            previousCost: d.previousCost,
            previousSellPrice: d.previousSellPrice,
            requestedCost: d.requestedCost,
            requestedSellPrice: d.requestedSellPrice,
            expenseCategory: d.expenseCategory,
          };
          set((s) => ({
            approvals: [item, ...s.approvals],
            auditLogs: appendAudit('create', 'approval', refCode, `Queued ${refCode}: ${d.title}`),
          }));
          void enqueueSyncMutation('CREATE_APPROVAL', `${refCode} · ${item.title}`, {
            ...parsed.data,
            id: item.id,
            refCode,
          }).then((count) => set({ pendingSyncCount: count }));
          return { ok: true, message: `Submitted ${refCode} for Owner approval.` };
        },

        decideApproval: (id, decision) => {
          const s = get();
          if (!canApproveDevices(s.operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          const item = s.approvals.find((a) => a.id === id);
          if (!item) return { ok: false, error: 'Approval item not found' };
          if (item.status !== 'pending') {
            return { ok: false, error: `${item.refCode} was already ${item.status}` };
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
            auditLogs: appendAudit(
              decision === 'approved' ? 'approve' : 'reject',
              'approval',
              item.refCode,
              `${decision === 'approved' ? 'Approved' : 'Rejected'} ${item.refCode}: ${item.title}`
            ),
          });
          void enqueueSyncMutation(
            'APPROVAL_DECIDE',
            `${decision} ${item.refCode}`,
            { id, decision }
          ).then((count) => set({ pendingSyncCount: count }));
          return {
            ok: true,
            message: `${decision === 'approved' ? 'Approved' : 'Rejected'} ${item.refCode}.`,
          };
        },

        undoApprovalDecision: (id) => {
          const s = get();
          if (!canApproveDevices(s.operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          const item = s.approvals.find((a) => a.id === id);
          if (!item || item.status === 'pending') {
            return { ok: false, error: 'Nothing to undo for this item' };
          }
          const reverted = revertApprovalMutation(s, item);
          set({
            products: reverted.products,
            expenses: reverted.expenses,
            ledgerEntries: reverted.ledgerEntries,
            approvals: s.approvals.map((a) =>
              a.id === id ? { ...a, status: 'pending', decidedAt: undefined } : a
            ),
            auditLogs: appendAudit('edit', 'approval', item.refCode, `Reopened ${item.refCode}`),
          });
          void enqueueSyncMutation('APPROVAL_UNDO', `Undo ${item.refCode}`, { id }).then((count) =>
            set({ pendingSyncCount: count })
          );
          return { ok: true, message: `Restored ${item.refCode} to pending queue.` };
        },

        restoreFromBackup: (payload) => {
          if (!isMainAdmin(get().operatorRole)) return { ok: false, error: ADMIN_ONLY_ERR };
          set((s) => ({
            warehouses:
              payload.warehouses && payload.warehouses.length > 0 ? payload.warehouses : s.warehouses,
            brands:
              payload.brands && payload.brands.length > 0
                ? payload.brands
                : [...new Set(payload.products.map((p) => p.brand))].sort(),
            products: normalizeHydratedProducts(payload.products),
            customers: normalizeHydratedCustomers(payload.customers),
            suppliers: normalizeHydratedSuppliers(
              payload.suppliers.length > 0 ? payload.suppliers : s.suppliers
            ),
            receivingBatches: normalizeHydratedReceivingBatches(
              payload.receivingBatches && payload.receivingBatches.length > 0
                ? payload.receivingBatches
                : s.receivingBatches
            ),
            invoices: normalizeHydratedInvoices(payload.invoices),
            ledgerEntries: normalizeHydratedLedger(payload.ledgerEntries),
            expenses: normalizeHydratedExpenses(payload.expenses),
            shifts: normalizeHydratedShifts(payload.shifts),
            openingCash: toSafeNum(payload.openingCash ?? s.openingCash),
            openingBank: toSafeNum(payload.openingBank ?? s.openingBank),
            openingPayable: toSafeNum(payload.openingPayable ?? s.openingPayable),
            startDate: payload.startDate ?? s.startDate,
            auditLogs: appendAudit(
              'settings',
              'settings',
              'backup',
              `Restored backup (${payload.invoices.length} bills, ${payload.products.length} SKUs)`
            ),
          }));
          return {
            ok: true,
            message: `Restored ${payload.invoices.length} bills and ${payload.products.length} SKUs.`,
          };
        },

        hydrateFromCloud: (snapshot) => {
          if (get().pendingSyncCount > 0) return;
          set((s) => ({
            warehouses:
              snapshot.warehouses && snapshot.warehouses.length > 0
                ? snapshot.warehouses
                : s.warehouses,
            brands:
              snapshot.brands && snapshot.brands.length > 0
                ? snapshot.brands
                : snapshot.products && snapshot.products.length > 0
                  ? [...new Set(snapshot.products.map((p) => p.brand))].sort()
                  : s.brands,
            brandConfigs:
              snapshot.brandConfigs && Object.keys(snapshot.brandConfigs).length > 0
                ? snapshot.brandConfigs
                : s.brandConfigs,
            registeredDevices: Array.isArray(snapshot.registeredDevices)
              ? snapshot.registeredDevices
              : s.registeredDevices,
            profileVisibility: sanitizeProfileVisibility(
              snapshot.profileVisibility ?? s.profileVisibility
            ),
            products:
              snapshot.products && snapshot.products.length > 0
                ? normalizeHydratedProducts(snapshot.products)
                : normalizeHydratedProducts(s.products),
            customers: normalizeHydratedCustomers(
              Array.isArray(snapshot.customers) ? snapshot.customers : s.customers
            ),
            suppliers: normalizeHydratedSuppliers(
              Array.isArray(snapshot.suppliers) ? snapshot.suppliers : s.suppliers
            ),
            receivingBatches: normalizeHydratedReceivingBatches(
              Array.isArray(snapshot.receivingBatches)
                ? snapshot.receivingBatches
                : s.receivingBatches
            ),
            stockTransfers: normalizeHydratedTransfers(
              Array.isArray(snapshot.stockTransfers) ? snapshot.stockTransfers : s.stockTransfers
            ),
            bankAccounts: normalizeHydratedBankAccounts(
              Array.isArray(snapshot.bankAccounts) && snapshot.bankAccounts.length > 0
                ? snapshot.bankAccounts
                : s.bankAccounts
            ),
            shopSettings: snapshot.shopSettings ?? s.shopSettings,
            auditLogs: Array.isArray(snapshot.auditLogs) ? snapshot.auditLogs : s.auditLogs,
            invoices: Array.isArray(snapshot.invoices)
              ? normalizeHydratedInvoices(snapshot.invoices)
              : normalizeHydratedInvoices(s.invoices),
            ledgerEntries: normalizeHydratedLedger(
              Array.isArray(snapshot.ledgerEntries) ? snapshot.ledgerEntries : s.ledgerEntries
            ),
            expenses: normalizeHydratedExpenses(
              Array.isArray(snapshot.expenses) ? snapshot.expenses : s.expenses
            ),
            shifts: normalizeHydratedShifts(
              Array.isArray(snapshot.shifts) ? snapshot.shifts : s.shifts
            ),
            approvals: normalizeHydratedApprovals(
              Array.isArray(snapshot.approvals) ? snapshot.approvals : s.approvals
            ),
            ownerAlerts: Array.isArray(snapshot.ownerAlerts) ? snapshot.ownerAlerts : s.ownerAlerts,
            openingCash: toSafeNum(snapshot.openingCash ?? s.openingCash),
            openingBank: toSafeNum(snapshot.openingBank ?? s.openingBank),
            openingPayable: toSafeNum(snapshot.openingPayable ?? s.openingPayable),
            startDate: snapshot.startDate ?? s.startDate,
            booksLockedUntil:
              snapshot.booksLockedUntil !== undefined
                ? snapshot.booksLockedUntil
                : s.booksLockedUntil,
          }));
        },

        resetDemoData: () => {
          if (!isMainAdmin(get().operatorRole)) return;
          set({
            warehouses: INITIAL_WAREHOUSES,
            brands: INITIAL_BRANDS,
            brandConfigs: INITIAL_BRAND_CONFIGS,
            products: INITIAL_PRODUCTS,
            customers: INITIAL_CUSTOMERS,
            suppliers: INITIAL_SUPPLIERS,
            receivingBatches: INITIAL_RECEIVING_BATCHES,
            stockTransfers: INITIAL_STOCK_TRANSFERS,
            bankAccounts: INITIAL_BANK_ACCOUNTS,
            shopSettings: INITIAL_SHOP_SETTINGS,
            auditLogs: INITIAL_AUDIT_LOGS,
            shifts: INITIAL_SHIFTS,
            invoices: INITIAL_INVOICES,
            ledgerEntries: INITIAL_LEDGER_ENTRIES,
            expenses: INITIAL_EXPENSES,
            approvals: INITIAL_APPROVALS,
            registeredDevices: INITIAL_DEVICES,
            profileVisibility: DEFAULT_PROFILE_VISIBILITY,
            openingCash: 185000,
            openingBank: 420000,
            openingPayable: 115000,
            startDate: '2026-11-01',
            booksLockedUntil: null,
            ownerAlerts: [],
          });
        },
      };
    },
    {
      name: ERP_VAULT_STORAGE_KEY,
      version: 9,
      migrate: (persisted) => {
        const state = persisted as Record<string, unknown> | null;
        if (!state || typeof state !== 'object') return persisted;
        const normalizedRole = normalizeOperatorRole(state.operatorRole);
        const opName =
          typeof state.operatorName === 'string' && state.operatorName.trim()
            ? state.operatorName
            : ROLE_LABELS[normalizedRole];
        return {
          ...state,
          operatorRole: normalizedRole,
          operatorName: opName,
          counterPrivacyHidden:
            typeof state.counterPrivacyHidden === 'boolean' ? state.counterPrivacyHidden : true,
          warehouses: Array.isArray(state.warehouses) ? state.warehouses : INITIAL_WAREHOUSES,
          brands: Array.isArray(state.brands) ? state.brands : INITIAL_BRANDS,
          products: normalizeHydratedProducts(
            Array.isArray(state.products) ? (state.products as Product[]) : INITIAL_PRODUCTS
          ),
          customers: normalizeHydratedCustomers(
            Array.isArray(state.customers) ? (state.customers as Customer[]) : INITIAL_CUSTOMERS
          ),
          suppliers: normalizeHydratedSuppliers(
            Array.isArray(state.suppliers)
              ? (state.suppliers as SupplierPayable[])
              : INITIAL_SUPPLIERS
          ),
          invoices: normalizeHydratedInvoices(
            Array.isArray(state.invoices) ? (state.invoices as Invoice[]) : INITIAL_INVOICES
          ),
          ledgerEntries: normalizeHydratedLedger(
            Array.isArray(state.ledgerEntries)
              ? (state.ledgerEntries as LedgerEntry[])
              : INITIAL_LEDGER_ENTRIES
          ),
          expenses: normalizeHydratedExpenses(
            Array.isArray(state.expenses) ? (state.expenses as ExpenseRecord[]) : INITIAL_EXPENSES
          ),
          shifts: normalizeHydratedShifts(
            Array.isArray(state.shifts) ? (state.shifts as ShiftClosing[]) : INITIAL_SHIFTS
          ),
          approvals: normalizeHydratedApprovals(
            Array.isArray(state.approvals) ? (state.approvals as ApprovalItem[]) : INITIAL_APPROVALS
          ),
          receivingBatches: normalizeHydratedReceivingBatches(
            Array.isArray(state.receivingBatches)
              ? (state.receivingBatches as ReceivingBatch[])
              : INITIAL_RECEIVING_BATCHES
          ),
          ownerAlerts: Array.isArray(state.ownerAlerts) ? state.ownerAlerts : [],
          bankAccounts: normalizeHydratedBankAccounts(
            Array.isArray(state.bankAccounts) && state.bankAccounts.length > 0
              ? (state.bankAccounts as BankAccount[])
              : INITIAL_BANK_ACCOUNTS
          ),
          shopSettings:
            state.shopSettings && typeof state.shopSettings === 'object'
              ? state.shopSettings
              : INITIAL_SHOP_SETTINGS,
          stockTransfers: normalizeHydratedTransfers(
            Array.isArray(state.stockTransfers)
              ? (state.stockTransfers as StockTransferRecord[])
              : []
          ),
          openingCash: toSafeNum(state.openingCash ?? 185000),
          openingBank: toSafeNum(state.openingBank ?? 420000),
          openingPayable: toSafeNum(state.openingPayable ?? 115000),
          auditLogs: Array.isArray(state.auditLogs) ? state.auditLogs : INITIAL_AUDIT_LOGS,
          brandConfigs:
            state.brandConfigs && typeof state.brandConfigs === 'object'
              ? state.brandConfigs
              : INITIAL_BRAND_CONFIGS,
          registeredDevices: Array.isArray(state.registeredDevices)
            ? state.registeredDevices
            : INITIAL_DEVICES,
          profileVisibility: sanitizeProfileVisibility(state.profileVisibility),
          localProfilePassHashes: {
            admin1: '',
            admin2: '',
            accountant: '',
            counter: '',
          },
          authenticatedLocally: Boolean(state.authenticatedLocally),
        };
      },
      merge: (persistedState, currentState) => {
        const p =
          persistedState && typeof persistedState === 'object'
            ? (persistedState as Partial<ErpState> & Record<string, unknown>)
            : {};
        const operatorRole = normalizeOperatorRole(p.operatorRole);
        const operatorName =
          typeof p.operatorName === 'string' && p.operatorName.trim()
            ? p.operatorName
            : ROLE_LABELS[operatorRole];
        return {
          ...currentState,
          ...p,
          operatorRole,
          operatorName,
          profileVisibility: sanitizeProfileVisibility(p.profileVisibility),
          warehouses: Array.isArray(p.warehouses) ? p.warehouses : currentState.warehouses,
          brands: Array.isArray(p.brands) ? p.brands : currentState.brands,
          products: normalizeHydratedProducts(
            Array.isArray(p.products) ? p.products : currentState.products
          ),
          customers: normalizeHydratedCustomers(
            Array.isArray(p.customers) ? p.customers : currentState.customers
          ),
          suppliers: normalizeHydratedSuppliers(
            Array.isArray(p.suppliers) ? p.suppliers : currentState.suppliers
          ),
          invoices: normalizeHydratedInvoices(
            Array.isArray(p.invoices) ? p.invoices : currentState.invoices
          ),
          ledgerEntries: normalizeHydratedLedger(
            Array.isArray(p.ledgerEntries) ? p.ledgerEntries : currentState.ledgerEntries
          ),
          expenses: normalizeHydratedExpenses(
            Array.isArray(p.expenses) ? p.expenses : currentState.expenses
          ),
          shifts: normalizeHydratedShifts(
            Array.isArray(p.shifts) ? p.shifts : currentState.shifts
          ),
          approvals: normalizeHydratedApprovals(
            Array.isArray(p.approvals) ? p.approvals : currentState.approvals
          ),
          receivingBatches: normalizeHydratedReceivingBatches(
            Array.isArray(p.receivingBatches)
              ? p.receivingBatches
              : currentState.receivingBatches
          ),
          registeredDevices: Array.isArray(p.registeredDevices)
            ? p.registeredDevices
            : currentState.registeredDevices,
          stockTransfers: normalizeHydratedTransfers(
            Array.isArray(p.stockTransfers) ? p.stockTransfers : currentState.stockTransfers
          ),
          auditLogs: Array.isArray(p.auditLogs) ? p.auditLogs : currentState.auditLogs,
          ownerAlerts: Array.isArray(p.ownerAlerts) ? p.ownerAlerts : currentState.ownerAlerts,
          bankAccounts: normalizeHydratedBankAccounts(
            Array.isArray(p.bankAccounts) && p.bankAccounts.length > 0
              ? p.bankAccounts
              : currentState.bankAccounts
          ),
          openingCash: toSafeNum(p.openingCash ?? currentState.openingCash),
          openingBank: toSafeNum(p.openingBank ?? currentState.openingBank),
          openingPayable: toSafeNum(p.openingPayable ?? currentState.openingPayable),
          shopSettings:
            p.shopSettings && typeof p.shopSettings === 'object'
              ? p.shopSettings
              : currentState.shopSettings,
          brandConfigs:
            p.brandConfigs && typeof p.brandConfigs === 'object'
              ? p.brandConfigs
              : currentState.brandConfigs,
        };
      },
      storage: createJSONStorage(() => zustandIdbStorage),
    }
  )
);

export { GODAM_IDS };
