import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { ERP_VAULT_STORAGE_KEY, zustandIdbStorage } from '../utils/idbStorage';
import {
  ApprovalItem,
  BrandMeta,
  BulkUpdatePricingSchema,
  canApproveDevices,
  canEditRecords,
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
  ShiftClosing,
  ShiftClosingSchema,
  StockIntakeSchema,
  SupplierPayable,
  SupplierPaymentSchema,
  TransferStockSchema,
  UpdateProductPricingSchema,
  Warehouse,
} from '../schemas/erpSchemas';
import { generateSmartSku, getBrandInitialCode, INITIAL_BRAND_CONFIGS } from '../data/inventoryCatalog';
import {
  INITIAL_APPROVALS,
  INITIAL_BRANDS,
  INITIAL_CUSTOMERS,
  INITIAL_DEVICES,
  INITIAL_EXPENSES,
  INITIAL_INVOICES,
  INITIAL_LEDGER_ENTRIES,
  INITIAL_PRODUCTS,
  INITIAL_RECEIVING_BATCHES,
  INITIAL_SHIFTS,
  INITIAL_SUPPLIERS,
  INITIAL_WAREHOUSES,
} from '../data/seedData';
import { computeLineAmounts, computeWeightedAverageCost } from '../engine/costing';
import {
  checkGodamStockAvailability,
  getProductMaxSellingPrice,
  getStockValuation,
  getTotalStock,
} from '../engine/inventory';
import { computeCashDrawerSummary } from '../engine/ledger';
import { getRegisteredDeviceName, setRegisteredDeviceName } from '../lib/apiClient';
import {
  broadcastSecurityEvent,
  getOrCreateDeviceFingerprint,
  hashProfilePassword,
} from '../utils/authSecurity';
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
  | {
      ok: true;
      message: string;
      invoice?: Invoice;
      customer?: Customer;
      supplier?: SupplierPayable;
      batch?: ReceivingBatch;
    }
  | { ok: false; error: string };

const ADMIN1_EDIT_ONLY_ERR =
  'Only ADMIN 1 (Main) has Edit & Device Approval permissions.';

const DEFAULT_PROFILE_PASSWORDS: Record<OperatorRole, string> = {
  admin_1: 'umair123',
  admin_2: 'admin2123',
  accountant: 'accounts123',
};

const currentFp = getOrCreateDeviceFingerprint();

interface ErpState {
  warehouses: Warehouse[];
  brands: string[];
  brandConfigs: Record<string, BrandMeta>;
  products: Product[];
  customers: Customer[];
  suppliers: SupplierPayable[];
  receivingBatches: ReceivingBatch[];
  shifts: ShiftClosing[];
  invoices: Invoice[];
  ledgerEntries: LedgerEntry[];
  expenses: ExpenseRecord[];
  approvals: ApprovalItem[];
  registeredDevices: RegisteredDevice[];
  currentDeviceId: string;
  profileVisibility: Record<'admin_2' | 'accountant', ProfileVisibilityConfig>;
  localProfilePassHashes: Record<OperatorRole, string>;
  authenticatedLocally: boolean;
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
  authenticateLocalProfile: (role: OperatorRole, password: string) => Promise<ActionResult>;
  signOutLocalProfile: () => void;
  verifyAdmin1Password: (password: string) => Promise<boolean>;
  changeProfilePassword: (
    targetRole: OperatorRole,
    admin1Password: string,
    newPassword: string
  ) => Promise<ActionResult>;
  updateProfileVisibility: (
    targetRole: 'admin_2' | 'accountant',
    config: ProfileVisibilityConfig
  ) => ActionResult;
  ensureCurrentDeviceRegistered: () => void;
  requestNewDeviceAccess: (input: {
    deviceName: string;
    requestedRole: OperatorRole;
    requestedBy: string;
  }) => ActionResult;
  decideDeviceAccess: (
    deviceId: string,
    status: 'active' | 'revoked',
    admin1Password?: string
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

  bulkUpdateProductPricing: (
    updates: { productId: string; avgCost: number; sellPrice: number }[],
    reason?: string
  ) => ActionResult;

  requestPriceChangeApproval: (input: {
    productId: string;
    requestedCost: number;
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
    customerId: string;
    walkInName?: string;
    comment?: string;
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
    invoiceId?: string;
    amount: number;
    method: 'Cash' | 'Bank';
    entryType: 'Payment' | 'Advance';
    date: string;
    note: string;
  }) => ActionResult;

  recordLedgerAdjustment: (input: {
    customerId: string;
    entryType: 'Loan' | 'Cash Reversal';
    amount: number;
    method: 'Cash' | 'Bank';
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
    previousCost?: number;
    previousSellPrice?: number;
    requestedCost?: number;
    requestedSellPrice?: number;
    expenseCategory?: ExpenseRecord['category'];
  }) => ActionResult;
  decideApproval: (id: string, decision: 'approved' | 'rejected') => ActionResult;
  undoApprovalDecision: (id: string) => ActionResult;
  restoreFromBackup: (payload: FullErpBackupPayload) => ActionResult;
  hydrateFromCloud: (snapshot: Partial<FullErpBackupPayload> & {
    warehouses?: Warehouse[];
    brands?: string[];
    brandConfigs?: Record<string, BrandMeta>;
    approvals?: ApprovalItem[];
    registeredDevices?: RegisteredDevice[];
    profileVisibility?: Record<'admin_2' | 'accountant', ProfileVisibilityConfig>;
    receivingBatches?: ReceivingBatch[];
    ownerAlerts?: OwnerAlert[];
  }) => void;
  resetDemoData: () => void;
}

const WAREHOUSE_ACCENT_PALETTE = ['#0f2a4d', '#0d7a4e', '#b45309', '#6d28d9', '#be123c', '#0369a1'];

export const useErpStore = create<ErpState>()(
  persist(
    (set, get) => ({
      warehouses: INITIAL_WAREHOUSES,
      brands: INITIAL_BRANDS,
      brandConfigs: INITIAL_BRAND_CONFIGS,
      products: INITIAL_PRODUCTS,
      customers: INITIAL_CUSTOMERS,
      suppliers: INITIAL_SUPPLIERS,
      receivingBatches: INITIAL_RECEIVING_BATCHES,
      shifts: INITIAL_SHIFTS,
      invoices: INITIAL_INVOICES,
      ledgerEntries: INITIAL_LEDGER_ENTRIES,
      expenses: INITIAL_EXPENSES,
      approvals: INITIAL_APPROVALS,
      registeredDevices: INITIAL_DEVICES,
      currentDeviceId: INITIAL_DEVICES[0].id,
      profileVisibility: DEFAULT_PROFILE_VISIBILITY,
      localProfilePassHashes: { admin_1: '', admin_2: '', accountant: '' },
      authenticatedLocally: false,
      openingCash: 185000,
      openingBank: 420000,
      openingPayable: 115000,
      startDate: '2026-11-01',
      operatorRole: 'admin_1',
      deviceName: getRegisteredDeviceName(),
      ownerAlerts: [],
      pendingSyncCount: 0,
      lastBackupAt: null,

      setOperatorRole: (role) => {
        const normalized = normalizeOperatorRole(role);
        set({ operatorRole: normalized });
        broadcastSecurityEvent({
          type: 'ROLE_CHANGED',
          role: normalized,
          deviceName: get().deviceName,
          ts: Date.now(),
        });
      },

      setDeviceName: (name) => {
        const clean = setRegisteredDeviceName(name);
        set((s) => ({
          deviceName: clean,
          registeredDevices: s.registeredDevices.map((d) =>
            d.id === s.currentDeviceId ? { ...d, deviceName: clean } : d
          ),
        }));
      },

      verifyAdmin1Password: async (password) => {
        const storedHash = get().localProfilePassHashes.admin_1;
        if (!storedHash) {
          return password === DEFAULT_PROFILE_PASSWORDS.admin_1;
        }
        const candidate = await hashProfilePassword(password);
        return candidate === storedHash;
      },

      authenticateLocalProfile: async (role, password) => {
        const normalized = normalizeOperatorRole(role);
        const storedHash = get().localProfilePassHashes[normalized];
        const ok = storedHash
          ? (await hashProfilePassword(password)) === storedHash
          : password === DEFAULT_PROFILE_PASSWORDS[normalized];
        if (!ok) {
          return { ok: false, error: 'Incorrect password for selected profile.' };
        }
        set({ operatorRole: normalized, authenticatedLocally: true });
        broadcastSecurityEvent({
          type: 'ROLE_CHANGED',
          role: normalized,
          deviceName: get().deviceName,
          ts: Date.now(),
        });
        return { ok: true, message: `Signed in as ${normalized.replace('_', ' ').toUpperCase()}` };
      },

      signOutLocalProfile: () => {
        set({ authenticatedLocally: false });
        broadcastSecurityEvent({
          type: 'SESSION_REVOKED',
          reason: 'Operator signed out',
          ts: Date.now(),
        });
      },

      changeProfilePassword: async (targetRole, admin1Password, newPassword) => {
        if (!canEditRecords(get().operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
        if (newPassword.trim().length < 6) {
          return { ok: false, error: 'New password must be at least 6 characters.' };
        }
        const valid = await get().verifyAdmin1Password(admin1Password);
        if (!valid) {
          return { ok: false, error: 'Current ADMIN 1 password is incorrect.' };
        }
        const hashed = await hashProfilePassword(newPassword.trim());
        set((s) => ({
          localProfilePassHashes: {
            ...s.localProfilePassHashes,
            [targetRole]: hashed,
          },
        }));
        return {
          ok: true,
          message: `Updated login password for ${targetRole.replace('_', ' ').toUpperCase()}`,
        };
      },

      updateProfileVisibility: (targetRole, config) => {
        if (!canEditRecords(get().operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
        set((s) => ({
          profileVisibility: {
            ...s.profileVisibility,
            [targetRole]: config,
          },
        }));
        void enqueueSyncMutation('PROFILE_PERMISSIONS', `Update ${targetRole} visibility`, {
          role: targetRole,
          ...config,
        }).then((count) => set({ pendingSyncCount: count }));
        return {
          ok: true,
          message: `Updated visibility permissions for ${targetRole === 'admin_2' ? 'ADMIN 2' : 'Accountant'}`,
        };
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
        const isAdmin1Terminal = s.operatorRole === 'admin_1';
        const newDevice: RegisteredDevice = {
          id: currentFp.id,
          deviceName: s.deviceName,
          fingerprint: currentFp.fingerprint,
          browserInfo: currentFp.browserInfo,
          requestedRole: s.operatorRole,
          requestedBy: isAdmin1Terminal ? 'ADMIN 1 (Main)' : 'New System Terminal',
          requestedAt: nowIso,
          lastSeenAt: nowIso,
          status: isAdmin1Terminal ? 'active' : 'pending',
        };
        set({
          currentDeviceId: newDevice.id,
          registeredDevices: [newDevice, ...s.registeredDevices],
        });
        if (!isAdmin1Terminal) {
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
              title: `New device awaiting ADMIN 1 approval`,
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
          message: `Device "${parsed.data.deviceName}" submitted for ADMIN 1 approval`,
        };
      },

      decideDeviceAccess: async (deviceId, status, admin1Password) => {
        if (!canApproveDevices(get().operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
        const parsed = DecideDeviceSchema.safeParse({
          status,
          ...(admin1Password ? { adminPassword: admin1Password } : {}),
        });
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid approval input' };
        }
        if (admin1Password) {
          const valid = await get().verifyAdmin1Password(admin1Password);
          if (!valid) {
            return { ok: false, error: 'Incorrect ADMIN 1 password — device decision blocked.' };
          }
        }
        const target = get().registeredDevices.find((d) => d.id === deviceId);
        if (!target) return { ok: false, error: 'Device not found' };

        const today = getKarachiTodayIso();
        set((s) => ({
          registeredDevices: s.registeredDevices.map((d) =>
            d.id === deviceId
              ? {
                  ...d,
                  status,
                  approvedBy: 'ADMIN 1 (Main)',
                  approvedAt: today,
                }
              : d
          ),
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              severity: status === 'active' ? 'info' : 'warning',
              category: 'approval',
              title: `Device ${status === 'active' ? 'Approved' : 'Revoked'} · ${target.deviceName}`,
              detail: `Authorized by ADMIN 1 (${today})`,
              refId: target.id,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        }));
        void enqueueSyncMutation(
          'DEVICE_DECIDE',
          `Device ${status} · ${target.deviceName}`,
          { deviceId, status }
        ).then((count) => set({ pendingSyncCount: count }));

        return {
          ok: true,
          message:
            status === 'active'
              ? `Approved device "${target.deviceName}"`
              : `Revoked access for "${target.deviceName}"`,
        };
      },

      deleteDevice: (deviceId) => {
        if (!canApproveDevices(get().operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
        const s = get();
        if (deviceId === s.currentDeviceId) {
          return { ok: false, error: 'Cannot delete the currently active ADMIN 1 terminal.' };
        }
        const target = s.registeredDevices.find((d) => d.id === deviceId);
        if (!target) return { ok: false, error: 'Device not found' };

        set((cur) => ({
          registeredDevices: cur.registeredDevices.filter((d) => d.id !== deviceId),
          ownerAlerts: [
            createAlertEntry({
              deviceName: cur.deviceName,
              actorRole: cur.operatorRole,
              severity: 'warning',
              category: 'approval',
              title: `Device deleted · ${target.deviceName}`,
              detail: `Removed permanently by ADMIN 1`,
              refId: deviceId,
            }),
            ...cur.ownerAlerts,
          ].slice(0, 60),
        }));
        void enqueueSyncMutation('DELETE_DEVICE', `Delete device ${target.deviceName}`, {
          deviceId,
        }).then((count) => set({ pendingSyncCount: count }));

        return { ok: true, message: `Deleted device "${target.deviceName}"` };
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
        const minRows = Math.min(parsed.data.minRows, parsed.data.maxRows);
        const maxRows = Math.max(parsed.data.minRows, parsed.data.maxRows);
        const brandMeta: BrandMeta = {
          name: clean,
          code,
          finTypes: parsed.data.finTypes,
          minRows,
          maxRows,
          finRowConfig: parsed.data.finRowConfig,
          sizes: parsed.data.sizes,
        };
        set((s) => ({
          brands: [...s.brands, clean].sort(),
          brandConfigs: { ...s.brandConfigs, [clean]: brandMeta },
        }));
        void enqueueSyncMutation('ADD_BRAND', `Add brand ${clean} (${code})`, { ...brandMeta }).then(
          (count) => set({ pendingSyncCount: count })
        );
        return { ok: true, message: `Added brand "${clean}" (${code})` };
      },

      updateProductPricing: (raw) => {
        if (!canEditRecords(get().operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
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
        void enqueueSyncMutation('UPDATE_PRICING', `Update pricing · ${target.sku}`, [
          { productId, avgCost, sellPrice },
        ]).then((count) => set({ pendingSyncCount: count }));
        return {
          ok: true,
          message: `Updated ${target.brand} ${target.name} rates (Cost Rs ${avgCost.toLocaleString()} · Sell Rs ${sellPrice.toLocaleString()})`,
        };
      },

      bulkUpdateProductPricing: (rawUpdates) => {
        if (!canEditRecords(get().operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
        const parsed = BulkUpdatePricingSchema.safeParse(rawUpdates);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid bulk rate update' };
        }

        const byId = new Map(parsed.data.map((u) => [u.productId, u]));
        let updatedCount = 0;
        set((s) => ({
          products: s.products.map((p) => {
            const u = byId.get(p.id);
            if (!u) return p;
            updatedCount += 1;
            return { ...p, avgCost: u.avgCost, sellPrice: u.sellPrice };
          }),
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              title: `Bulk rate update · ${parsed.data.length} SKUs`,
              detail: `Updated Cost & Sell rates across catalog`,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        }));
        void enqueueSyncMutation(
          'UPDATE_PRICING',
          `Bulk rate update (${updatedCount} SKUs)`,
          parsed.data
        ).then((count) => set({ pendingSyncCount: count }));
        return { ok: true, message: `Saved updated rates for ${updatedCount} SKU(s)` };
      },

      requestPriceChangeApproval: (input) => {
        const target = get().products.find((p) => p.id === input.productId);
        if (!target) return { ok: false, error: 'Product not found' };
        const cleanSell = Math.round(Number(input.requestedSellPrice) || 0);
        const cleanCost = Math.max(0, Math.round(Number(input.requestedCost) || target.avgCost));
        if (cleanSell <= 0) return { ok: false, error: 'Sell rate must be positive' };

        const state = get();
        const res = get().createApprovalRequest({
          type: 'Price Change',
          title: `Sell Rate update — ${target.brand} ${target.name}`,
          numericAmount: cleanSell,
          amountLabel: `Rs ${target.sellPrice.toLocaleString()} -> Rs ${cleanSell.toLocaleString()}`,
          targetPartyOrGodam: `${target.brand} ${target.name} (${target.sku})`,
          reason: input.reason.trim() || 'Cashier counter price update request',
          requestedBy: input.requestedBy?.trim() || state.deviceName || 'Counter Cashier',
          requesterRole: state.operatorRole,
          productId: target.id,
          previousCost: target.avgCost,
          previousSellPrice: target.sellPrice,
          requestedCost: cleanCost,
          requestedSellPrice: cleanSell,
        });
        return res;
      },

      addProduct: (raw) => {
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
        set((s) => ({
          products: [newProd, ...s.products],
          brands: s.brands.some((b) => b.toLowerCase() === newProd.brand.toLowerCase())
            ? s.brands
            : [...s.brands, newProd.brand].sort(),
        }));
        void enqueueSyncMutation('ADD_PRODUCT', `Add SKU ${newProd.sku}`, {
          ...d,
          id: newProd.id,
          sku: finalSku,
        }).then((count) => set({ pendingSyncCount: count }));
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

      receiveBatchInvoice: (raw) => {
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
          if (idx === -1) return { ok: false, error: 'Selected SKU not found in catalog' };
          const target = workingProducts[idx];
          const existingQty = getTotalStock(target);
          const newAvg = computeWeightedAverageCost(existingQty, target.avgCost, l.qty, l.unitCost);
          target.avgCost = newAvg;
          target.stockByGodam[godam] = (target.stockByGodam[godam] || 0) + l.qty;
          target.batches.push({ id: makeUniqueId('b'), date, godam, qty: l.qty, unitCost: l.unitCost });

          builtLines.push({
            productId: target.id,
            sku: target.sku,
            brand: target.brand,
            productName: target.name,
            size: target.size,
            qty: l.qty,
            unitCost: l.unitCost,
            lineTotal: Math.round(l.qty * l.unitCost),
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
              sup.id === supplierId ? { ...sup, totalBilled: sup.totalBilled + totalCost } : sup
            )
          : state.suppliers;

        const supBillEntry: LedgerEntry | null = supplierId
          ? {
              id: makeUniqueId('lg-rcvb'),
              date,
              partyId: supplierId,
              partyName: supplierName,
              partyType: 'Supplier',
              entryType: 'Bill',
              method: 'Ledger',
              debit: 0,
              credit: totalCost,
              note: `${batchId}${referenceNo ? ` (${referenceNo})` : ''} · ${totalQty} pcs -> ${godam}`,
            }
          : null;

        set({
          products: workingProducts,
          suppliers: nextSuppliers,
          receivingBatches: [newBatch, ...state.receivingBatches],
          ledgerEntries: supBillEntry ? [supBillEntry, ...state.ledgerEntries] : state.ledgerEntries,
          ownerAlerts: [
            createAlertEntry({
              deviceName: state.deviceName,
              actorRole: state.operatorRole,
              title: `${batchId} received +${totalQty} pcs -> ${godam}`,
              detail: `${supplierName} · Rs ${totalCost.toLocaleString()}`,
              refId: batchId,
            }),
            ...state.ownerAlerts,
          ].slice(0, 60),
        });

        void enqueueSyncMutation(
          'RECEIVE_BATCH',
          `${batchId} · ${totalQty} pcs into ${godam}`,
          parsed.data as unknown as Record<string, unknown>
        ).then((count) => set({ pendingSyncCount: count }));

        return {
          ok: true,
          message: `Saved ${batchId}: +${totalQty} pcs into ${godam} (Rs ${totalCost.toLocaleString()})`,
          batch: newBatch,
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

      processInvoiceReturn: (raw) => {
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
        if (invoiceId && !inv) return { ok: false, error: 'Invoice not found' };
        const origLine = inv ? inv.lines.find((l) => l.productId === productId) : undefined;
        if (inv && !origLine) return { ok: false, error: 'Product line not found on invoice' };
        if (origLine && qty > origLine.qty) {
          return { ok: false, error: `Cannot return ${qty} pcs; only ${origLine.qty} pcs billed.` };
        }

        const resolvedCustomer = inv
          ? state.customers.find((c) => c.id === inv.customerId)
          : state.customers.find((c) => c.id === customerId);
        if (!resolvedCustomer) {
          return { ok: false, error: 'Customer party not found for return' };
        }

        const origProd = state.products.find((p) => p.id === productId);
        const maxSoldPrice = origProd
          ? Math.max(origLine?.sellRate ?? 0, getProductMaxSellingPrice(state.invoices, origProd))
          : (origLine?.sellRate ?? 0);
        if (maxSoldPrice > 0 && returnUnitAmount > maxSoldPrice) {
          return {
            ok: false,
            error: `Recheck amount: Rs ${returnUnitAmount.toLocaleString()} exceeds max sold price (Rs ${maxSoldPrice.toLocaleString()}). Cannot accept return higher than selling price.`,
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
            const newScrapProd: Product = {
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
              batches: [
                {
                  id: makeUniqueId('b'),
                  date: returnDate,
                  godam,
                  qty,
                  unitCost: 0,
                },
              ],
            };
            nextProducts = [newScrapProd, ...state.products];
          }
        } else {
          nextProducts = state.products.map((p) =>
            p.id === productId
              ? { ...p, stockByGodam: { ...p.stockByGodam, [godam]: (p.stockByGodam[godam] || 0) + qty } }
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
        const creditEntry: LedgerEntry = {
          id: makeUniqueId('lg-ret'),
          date: returnDate,
          partyId: resolvedCustomer.id,
          partyName: resolvedPartyName,
          partyType: resolvedCustomer.isWalking ? 'Walking' : 'Customer',
          entryType: 'Return',
          method: refundMethod,
          debit: 0,
          credit: refundAmount,
          note: `Return (${isLeak ? 'Defective Scrap' : 'Fresh'}) ${inv ? inv.id : 'Direct'} · ${itemLabel} (${qty} pcs @ Rs ${returnUnitAmount.toLocaleString()}): ${reason}`,
        };

        set({
          products: nextProducts,
          ledgerEntries: [creditEntry, ...state.ledgerEntries],
          ownerAlerts: [
            createAlertEntry({
              deviceName: state.deviceName,
              actorRole: state.operatorRole,
              severity: 'warning',
              title: `Return ${qty} pcs (${isLeak ? 'Scrap' : 'Fresh'}) · ${inv ? inv.id : resolvedCustomer.name}`,
              detail: `${resolvedCustomer.name} · ${refundMethod} refund Rs ${refundAmount.toLocaleString()} (${godam})`,
              refId: inv?.id ?? creditEntry.id,
            }),
            ...state.ownerAlerts,
          ].slice(0, 60),
        });

        void enqueueSyncMutation(
          'INVOICE_RETURN',
          `Return ${qty}x ${itemLabel} (${isLeak ? 'Leak/Scrap' : 'Fresh'})`,
          parsed.data
        ).then((count) => set({ pendingSyncCount: count }));

        return {
          ok: true,
          message: `Processed ${qty} pc ${isLeak ? 'Scrap/Defect' : 'fresh'} return (${godam}) · ${refundMethod} refund Rs ${refundAmount.toLocaleString()}`,
        };
      },

      createInvoice: (raw) => {
        const parsed = CreateInvoiceSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid invoice data' };
        }
        const { customerId, walkInName, comment, paymentMethod, paidAmount, date, dueDate, lines } =
          parsed.data;
        const state = get();
        const todayIso = getKarachiTodayIso();
        if (state.operatorRole !== 'admin_1' && date !== todayIso) {
          return {
            ok: false,
            error: 'Invoice date is locked to today. Only ADMIN 1 can change invoice date.',
          };
        }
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
        const hasNamedWalkIn = customer.isWalking && Boolean(walkInName?.trim());
        const effectivePaid =
          (customer.isWalking && !hasNamedWalkIn) || paymentMethod !== 'Credit'
            ? paymentMethod === 'Credit'
              ? 0
              : Math.min(subtotal, paidAmount > 0 ? paidAmount : subtotal)
            : Math.min(subtotal, paidAmount);

        if (customer.isWalking && !hasNamedWalkIn && effectivePaid < subtotal) {
          return {
            ok: false,
            error:
              'Anonymous Walking Customer bills require full Cash or Bank payment. Enter buyer name for end-of-day pending payment.',
          };
        }

        const invoiceId = nextSequentialId(
          state.invoices.map((inv) => inv.id),
          'INV',
          1044
        );
        const cleanWalkIn = customer.isWalking && walkInName?.trim() ? walkInName.trim() : undefined;
        const resolvedCustomerName = cleanWalkIn ?? customer.name;
        const newInvoice: Invoice = {
          id: invoiceId,
          date,
          dueDate:
            paymentMethod === 'Credit' ? (dueDate || date) : undefined,
          customerId: customer.id,
          customerName: resolvedCustomerName,
          walkInName: cleanWalkIn,
          comment: comment?.trim() || undefined,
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
            partyName: resolvedCustomerName,
            partyType: customer.isWalking ? 'Walking' : 'Customer',
            entryType: 'Bill',
            method:
              customer.isWalking && paymentMethod !== 'Credit'
                ? paymentMethod === 'Bank'
                  ? 'Bank'
                  : 'Cash'
                : 'Ledger',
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
          `${invoiceId} · ${resolvedCustomerName} · Rs ${subtotal.toLocaleString()}`,
          {
            customerId,
            walkInName: cleanWalkIn,
            comment: newInvoice.comment,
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
        const { customerId, invoiceId, amount, method, entryType, date, note } = parsed.data;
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
          invoices: invoiceId
            ? s.invoices.map((inv) =>
                inv.id === invoiceId
                  ? { ...inv, paidAmount: Math.min(inv.subtotal, inv.paidAmount + amount) }
                  : inv
              )
            : s.invoices,
          ledgerEntries: [entry, ...s.ledgerEntries],
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              title: `${entryType} recorded · ${customer.name}`,
              detail: `Rs ${amount.toLocaleString()} via ${method}`,
              refId: invoiceId || entry.id,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        }));
        void enqueueSyncMutation(
          'PAYMENT',
          `${customer.name} ${entryType} Rs ${amount.toLocaleString()}`,
          { customerId, ...(invoiceId ? { invoiceId } : {}), amount, method, entryType, date, note }
        ).then((count) => set({ pendingSyncCount: count }));

        return {
          ok: true,
          message: `Recorded ${entryType} of Rs ${amount.toLocaleString()} from ${customer.name}`,
        };
      },

      recordLedgerAdjustment: (raw) => {
        const parsed = LedgerAdjustmentSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid ledger adjustment' };
        }
        const { customerId, entryType, amount, method, date, note } = parsed.data;
        const customer = get().customers.find((c) => c.id === customerId);
        if (!customer) return { ok: false, error: 'Customer not found' };

        const entry: LedgerEntry = {
          id: makeUniqueId(entryType === 'Loan' ? 'lg-loan' : 'lg-rev'),
          date,
          partyId: customer.id,
          partyName: customer.name,
          partyType: customer.isWalking ? 'Walking' : 'Customer',
          entryType,
          method,
          debit: amount,
          credit: 0,
          note: note || `${entryType} via ${method}`,
        };

        set((s) => ({
          ledgerEntries: [entry, ...s.ledgerEntries],
          ownerAlerts: [
            createAlertEntry({
              deviceName: s.deviceName,
              actorRole: s.operatorRole,
              severity: 'warning',
              title: `${entryType} · ${customer.name}`,
              detail: `Rs ${amount.toLocaleString()} paid out via ${method} (added to khata)`,
              refId: entry.id,
            }),
            ...s.ownerAlerts,
          ].slice(0, 60),
        }));
        void enqueueSyncMutation(
          'LEDGER_ADJUSTMENT',
          `${customer.name} ${entryType} Rs ${amount.toLocaleString()}`,
          { customerId, entryType, amount, method, date, note }
        ).then((count) => set({ pendingSyncCount: count }));

        return {
          ok: true,
          message: `Recorded ${entryType} of Rs ${amount.toLocaleString()} (${method}) for ${customer.name}`,
        };
      },

      addSupplier: (raw) => {
        const parsed = CreateSupplierSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid supplier details' };
        }
        const d = parsed.data;
        const existing = get().suppliers;
        if (existing.some((s) => s.vendorName.toLowerCase() === d.vendorName.toLowerCase())) {
          return { ok: false, error: `Supplier "${d.vendorName}" already exists` };
        }
        const sup: SupplierPayable = {
          id: makeUniqueId('sup'),
          vendorName: d.vendorName,
          city: d.city || 'Karachi',
          phone: d.phone || undefined,
          totalBilled: d.openingPayable,
          totalPaid: 0,
          note: d.note || '',
        };
        const openingEntry: LedgerEntry | null =
          d.openingPayable > 0
            ? {
                id: makeUniqueId('lg-sup-op'),
                date: getKarachiTodayIso(),
                partyId: sup.id,
                partyName: sup.vendorName,
                partyType: 'Supplier',
                entryType: 'Opening',
                method: 'Ledger',
                debit: 0,
                credit: d.openingPayable,
                note: d.note || 'Opening supplier payable balance',
              }
            : null;
        set((s) => ({
          suppliers: [sup, ...s.suppliers],
          ledgerEntries: openingEntry ? [openingEntry, ...s.ledgerEntries] : s.ledgerEntries,
        }));
        void enqueueSyncMutation('ADD_SUPPLIER', `Add supplier ${sup.vendorName}`, {
          id: sup.id,
          vendorName: sup.vendorName,
          city: sup.city,
          phone: sup.phone,
          openingPayable: d.openingPayable,
          note: sup.note,
        }).then((count) => set({ pendingSyncCount: count }));
        return { ok: true, message: `Added supplier "${sup.vendorName}"`, supplier: sup };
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
        void enqueueSyncMutation(
          'SUPPLIER_PAYMENT',
          `Supplier paid · ${supplier.vendorName} Rs ${amount.toLocaleString()}`,
          parsed.data
        ).then((count) => set({ pendingSyncCount: count }));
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
        if (!canEditRecords(get().operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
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
        void enqueueSyncMutation(
          'OPENING_BALANCES',
          `Opening balances updated`,
          parsed.data
        ).then((count) => set({ pendingSyncCount: count }));
        return { ok: true, message: 'Opening Cash, Bank & Payable balances updated.' };
      },

      setOpeningStockForSku: (raw) => {
        if (!canEditRecords(get().operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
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
        void enqueueSyncMutation(
          'OPENING_STOCK',
          `Opening stock ${target.sku} (${godam}): ${qty} pcs`,
          parsed.data
        ).then((count) => set({ pendingSyncCount: count }));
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
        void enqueueSyncMutation('ADD_CUSTOMER', `Add customer ${cleanName}`, {
          id: newCust.id,
          name: cleanName,
          city: cleanCity,
          phone: phone?.trim() || undefined,
          openingReceivable: safeOpening,
        }).then((count) => set({ pendingSyncCount: count }));
        return { ok: true, message: `Added ledger customer ${cleanName}`, customer: newCust };
      },

      createApprovalRequest: (raw) => {
        const parsed = CreateApprovalSchema.safeParse(raw);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid approval request' };
        }
        const d = parsed.data;
        const prefixMap: Record<ApprovalItem['type'], string> = {
          'Price Change': 'PRC',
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
          previousCost: d.previousCost,
          previousSellPrice: d.previousSellPrice,
          requestedCost: d.requestedCost,
          requestedSellPrice: d.requestedSellPrice,
          expenseCategory: d.expenseCategory,
        };
        set((s) => ({ approvals: [item, ...s.approvals] }));
        void enqueueSyncMutation('CREATE_APPROVAL', `${item.refCode} · ${item.title}`, {
          ...parsed.data,
          id: item.id,
        }).then((count) => set({ pendingSyncCount: count }));
        return { ok: true, message: `Queued ${item.refCode} for Admin sign-off` };
      },

      decideApproval: (id, decision) => {
        const s = get();
        if (!canApproveDevices(s.operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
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

        void enqueueSyncMutation(
          'APPROVAL_DECIDE',
          `${decision === 'approved' ? 'Approved' : 'Rejected'} ${item.refCode}`,
          { id, decision }
        ).then((count) => set({ pendingSyncCount: count }));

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
        if (!canApproveDevices(s.operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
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

      restoreFromBackup: (payload) => {
        if (!canEditRecords(get().operatorRole)) {
          return { ok: false, error: ADMIN1_EDIT_ONLY_ERR };
        }
        set((s) => ({
          warehouses:
            payload.warehouses && payload.warehouses.length > 0 ? payload.warehouses : s.warehouses,
          brands:
            payload.brands && payload.brands.length > 0
              ? payload.brands
              : [...new Set(payload.products.map((p) => p.brand))].sort(),
          products: payload.products,
          customers: payload.customers,
          suppliers: payload.suppliers.length > 0 ? payload.suppliers : s.suppliers,
          receivingBatches:
            payload.receivingBatches && payload.receivingBatches.length > 0
              ? payload.receivingBatches
              : s.receivingBatches,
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
          profileVisibility: snapshot.profileVisibility ?? s.profileVisibility,
          products: snapshot.products && snapshot.products.length > 0 ? snapshot.products : s.products,
          customers: Array.isArray(snapshot.customers) ? snapshot.customers : s.customers,
          suppliers: Array.isArray(snapshot.suppliers) ? snapshot.suppliers : s.suppliers,
          receivingBatches: Array.isArray(snapshot.receivingBatches)
            ? snapshot.receivingBatches
            : s.receivingBatches,
          invoices: Array.isArray(snapshot.invoices) ? snapshot.invoices : s.invoices,
          ledgerEntries: Array.isArray(snapshot.ledgerEntries)
            ? snapshot.ledgerEntries
            : s.ledgerEntries,
          expenses: Array.isArray(snapshot.expenses) ? snapshot.expenses : s.expenses,
          shifts: Array.isArray(snapshot.shifts) ? snapshot.shifts : s.shifts,
          approvals: Array.isArray(snapshot.approvals) ? snapshot.approvals : s.approvals,
          ownerAlerts: Array.isArray(snapshot.ownerAlerts) ? snapshot.ownerAlerts : s.ownerAlerts,
          openingCash: snapshot.openingCash ?? s.openingCash,
          openingBank: snapshot.openingBank ?? s.openingBank,
          openingPayable: snapshot.openingPayable ?? s.openingPayable,
          startDate: snapshot.startDate ?? s.startDate,
        }));
      },

      resetDemoData: () => {
        if (!canEditRecords(get().operatorRole)) return;
        set({
          warehouses: INITIAL_WAREHOUSES,
          brands: INITIAL_BRANDS,
          brandConfigs: INITIAL_BRAND_CONFIGS,
          products: INITIAL_PRODUCTS,
          customers: INITIAL_CUSTOMERS,
          suppliers: INITIAL_SUPPLIERS,
          receivingBatches: INITIAL_RECEIVING_BATCHES,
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
          ownerAlerts: [],
        });
      },
    }),
    {
      name: ERP_VAULT_STORAGE_KEY,
      version: 6,
      migrate: (persisted) => {
        const state = persisted as Record<string, unknown> | null;
        if (!state || typeof state !== 'object') return persisted;
        return {
          ...state,
          operatorRole: normalizeOperatorRole(state.operatorRole),
          approvals: [],
          brandConfigs: state.brandConfigs ?? INITIAL_BRAND_CONFIGS,
          registeredDevices: state.registeredDevices ?? INITIAL_DEVICES,
          profileVisibility: state.profileVisibility ?? DEFAULT_PROFILE_VISIBILITY,
          localProfilePassHashes: state.localProfilePassHashes ?? {
            admin_1: '',
            admin_2: '',
            accountant: '',
          },
          authenticatedLocally: state.authenticatedLocally ?? false,
        };
      },
      storage: createJSONStorage(() => zustandIdbStorage),
    }
  )
);

export { GODAM_IDS };
