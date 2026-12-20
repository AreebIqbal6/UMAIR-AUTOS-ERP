import { z } from 'zod';

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use valid YYYY-MM-DD date format');

export const DEFAULT_GODAM_IDS = ['1FA', '1FB', 'BSM', 'GSA', 'GSB', 'GSC', 'KRG'] as const;
export const GODAM_IDS = DEFAULT_GODAM_IDS;
export type GodamId = string;

export const PRODUCT_CATEGORIES = [
  'Radiator',
  'Aluminium',
  'Aluminium Core',
  'Frame & Patti',
  'Tank',
  'Hose Pipe',
  'Heat Exchanger',
  'Oil Cooler',
  'Condenser Coil',
  'Coolant & Misc',
  'Scrap',
] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const UNIT_MODES = ['pc', 'kg'] as const;
export type UnitMode = (typeof UNIT_MODES)[number];

export const OPERATOR_ROLES = ['admin_1', 'admin_2', 'accountant'] as const;
export type OperatorRole = (typeof OPERATOR_ROLES)[number];

export const ROLE_LABELS: Record<OperatorRole, string> = {
  admin_1: 'ADMIN 1 (Main)',
  admin_2: 'ADMIN 2',
  accountant: 'Accountant',
};

export const PROFILE_CLOUD_EMAILS: Record<OperatorRole, string> = {
  admin_1: 'admin1@umairautos.pk',
  admin_2: 'admin2@umairautos.pk',
  accountant: 'accountant@umairautos.pk',
};

export function normalizeOperatorRole(raw: unknown): OperatorRole {
  if (raw === 'admin_1' || raw === 'owner') return 'admin_1';
  if (raw === 'admin_2' || raw === 'manager' || raw === 'godam_keeper') return 'admin_2';
  if (raw === 'accountant' || raw === 'cashier' || raw === 'billing_clerk') return 'accountant';
  return 'accountant';
}

export const PROFILE_MODULES = [
  'dashboard',
  'invoices',
  'stock',
  'ledgers',
  'cash',
  'reporting',
  'setup',
] as const;
export type ProfileModuleKey = (typeof PROFILE_MODULES)[number];

export interface ProfileVisibilityConfig {
  modules: Record<ProfileModuleKey, boolean>;
  viewProfitAndCost: boolean;
}

export const UpdateProfilePermissionsSchema = z.object({
  role: z.enum(['admin_2', 'accountant']),
  modules: z.record(z.string(), z.boolean()),
  viewProfitAndCost: z.boolean().optional(),
  canViewProfit: z.boolean().optional(),
});

export const DEFAULT_PROFILE_VISIBILITY: Record<
  'admin_2' | 'accountant',
  ProfileVisibilityConfig
> = {
  admin_2: {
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
};

export function isMainAdmin(role: OperatorRole): boolean {
  return role === 'admin_1';
}

export function canEditRecords(role: OperatorRole): boolean {
  return role === 'admin_1' || role === 'admin_2';
}

export function canApproveDevices(role: OperatorRole): boolean {
  return role === 'admin_1';
}

export function canSeeModule(
  role: OperatorRole,
  mod: ProfileModuleKey | 'approvals',
  visibility: Record<'admin_2' | 'accountant', ProfileVisibilityConfig>
): boolean {
  if (role === 'admin_1') return true;
  if (mod === 'approvals') return false;
  return visibility[role]?.modules[mod] ?? true;
}

export function canSeeProfit(
  role: OperatorRole,
  visibility: Record<'admin_2' | 'accountant', ProfileVisibilityConfig>
): boolean {
  if (role === 'admin_1') return true;
  return visibility[role]?.viewProfitAndCost ?? false;
}

export type DeviceStatus = 'active' | 'pending' | 'revoked';

export interface RegisteredDevice {
  id: string;
  deviceName: string;
  fingerprint: string;
  browserInfo: string;
  requestedRole: OperatorRole;
  requestedBy: string;
  requestedAt: string;
  lastSeenAt: string;
  status: DeviceStatus;
  approvedBy?: string;
  approvedAt?: string;
}

export const RequestDeviceAccessSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  deviceName: z.string().trim().min(2, 'Enter device/system name').max(48),
  fingerprint: z.string().trim().min(4).max(80),
  browserInfo: z.string().trim().max(120).default('Web Browser'),
  requestedRole: z.enum(OPERATOR_ROLES).default('admin_2'),
  requestedBy: z.string().trim().min(2, 'Enter operator name').max(60),
});

export const DecideDeviceSchema = z.object({
  status: z.enum(['active', 'revoked']),
  adminPassword: z.string().min(4, 'ADMIN 1 password is required').optional(),
});

export const FIN_TYPES = ['ZigZag', 'Flat Fin'] as const;
export type FinType = (typeof FIN_TYPES)[number];

export interface FinRowRange {
  minRows: number;
  maxRows: number;
}

export interface BrandMeta {
  name: string;
  code?: string;
  finTypes: FinType[];
  minRows: number;
  maxRows: number;
  finRowConfig?: Partial<Record<FinType, FinRowRange>>;
  sizes: string[];
}

export const GodamIdSchema = z
  .string()
  .trim()
  .min(1, 'Select warehouse')
  .max(24)
  .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens or underscores');
export const ProductCategorySchema = z.enum(PRODUCT_CATEGORIES);
export const UnitModeSchema = z.enum(UNIT_MODES);

export const CreateWarehouseSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, 'Enter 2-12 character warehouse code')
    .max(12)
    .regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers or hyphens only'),
  name: z.string().trim().min(2, 'Enter warehouse name').max(60),
  subtitle: z.string().trim().max(100).optional(),
  capacityBins: z.number().int().min(15).max(500).default(120),
  accentColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .optional(),
});

export interface Warehouse {
  id: GodamId;
  code: string;
  name: string;
  subtitle: string;
  accentColor: string;
  capacityBins: number;
  cols: number;
}

export const UpdateProductPricingSchema = z.object({
  productId: z.string().min(1, 'Select a product'),
  avgCost: z.number().nonnegative('Cost cannot be negative').max(10000000),
  sellPrice: z.number().nonnegative('Sell rate cannot be negative').max(10000000),
});

export const CreateProductSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  sku: z.string().trim().max(32).optional().default(''),
  brand: z.string().trim().min(2, 'Enter Brand / Make').max(40),
  name: z.string().trim().max(100).optional(),
  category: ProductCategorySchema.default('Radiator'),
  size: z.string().trim().min(1, 'Enter Size / Spec').max(40),
  rows: z.string().trim().max(24).optional(),
  finType: z.enum(FIN_TYPES).optional(),
  unitMode: UnitModeSchema.default('pc'),
  avgCost: z.number().nonnegative().max(10000000),
  sellPrice: z.number().nonnegative('Sell rate cannot be negative').max(10000000).default(0),
  kgPerPc: z.number().positive().max(5000).default(1),
  reorderPoint: z.number().int().nonnegative().max(10000).default(5),
  initialGodam: GodamIdSchema.default('1FA'),
  initialQty: z.number().int().nonnegative().max(100000).default(0),
});

const FinRowRangeSchema = z.object({
  minRows: z.number().int().min(1).max(12),
  maxRows: z.number().int().min(1).max(12),
});

export const CreateBrandSchema = z.object({
  name: z.string().trim().min(2, 'Enter brand name').max(40),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .max(6)
    .regex(/^[A-Z0-9]*$/, 'Use letters or numbers only for brand code')
    .optional(),
  finTypes: z.array(z.enum(FIN_TYPES)).min(1).default(['ZigZag', 'Flat Fin']),
  minRows: z.number().int().min(1).max(12).default(2),
  maxRows: z.number().int().min(1).max(12).default(8),
  finRowConfig: z
    .object({
      ZigZag: FinRowRangeSchema.optional(),
      'Flat Fin': FinRowRangeSchema.optional(),
    })
    .optional(),
  sizes: z.array(z.string().trim().min(1).max(32)).default([]),
});

export const CreateCustomerSchema = z.object({
  id: z.string().trim().min(1).max(60).optional(),
  name: z.string().trim().min(2, 'Customer name must be at least 2 characters').max(80),
  city: z.string().trim().max(60).default('Local'),
  phone: z.string().trim().max(32).optional(),
  openingReceivable: z.number().nonnegative().max(1000000000).default(0),
});

export const CreateSupplierSchema = z.object({
  id: z.string().trim().min(1).max(60).optional(),
  vendorName: z.string().trim().min(2, 'Supplier name must be at least 2 characters').max(80),
  city: z.string().trim().max(60).default('Karachi'),
  phone: z.string().trim().max(32).optional(),
  openingPayable: z.number().nonnegative().max(1000000000).default(0),
  note: z.string().trim().max(160).optional().default(''),
});

export const DecideApprovalSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
});

export const BulkUpdatePricingSchema = z
  .array(UpdateProductPricingSchema)
  .min(1, 'Modify at least one item rate')
  .max(600);

export const ReceivingBatchLineInputSchema = z.object({
  productId: z.string().min(1, 'Select product'),
  qty: z.number().int().positive('Qty must be >= 1').max(100000),
  unitCost: z.number().nonnegative('Unit cost cannot be negative').max(10000000),
});

export const CreateReceivingBatchSchema = z.object({
  supplierId: z.string().optional(),
  supplierName: z.string().trim().min(2, 'Enter supplier or source name').max(80),
  godam: GodamIdSchema,
  date: IsoDateSchema,
  referenceNo: z.string().trim().max(40).optional(),
  note: z.string().trim().max(160).optional(),
  lines: z.array(ReceivingBatchLineInputSchema).min(1, 'Add at least one batch item').max(50),
});

export const ProcessReturnSchema = z
  .object({
    invoiceId: z.string().min(1).optional(),
    customerId: z.string().min(1).optional(),
    walkInName: z.string().trim().max(80).optional(),
    productId: z.string().min(1),
    godam: GodamIdSchema,
    qty: z.number().int().positive('Return qty must be >= 1').max(1000),
    returnUnitAmount: z.number().positive('Enter return unit amount').max(10000000),
    refundMethod: z.enum(['Ledger', 'Cash', 'Bank']).default('Ledger'),
    date: IsoDateSchema.optional(),
    reason: z.string().trim().min(3, 'Enter return reason').max(160),
    isLeak: z.boolean().default(true),
  })
  .refine((d) => Boolean(d.invoiceId || d.customerId), {
    message: 'Select an invoice or customer party for return',
  });

export const StockIntakeSchema = z.object({
  productId: z.string().min(1, 'Select a product'),
  godam: GodamIdSchema,
  qty: z.number().int('Quantity must be a whole number').positive('Quantity must be greater than 0').max(100000),
  unitCost: z.number().nonnegative('Unit cost cannot be negative').max(10000000),
  date: IsoDateSchema,
});

export const TransferStockSchema = z
  .object({
    productId: z.string().min(1, 'Select a product'),
    fromGodam: GodamIdSchema,
    toGodam: GodamIdSchema,
    qty: z.number().int().positive('Quantity must be at least 1').max(100000),
  })
  .refine((v) => v.fromGodam !== v.toGodam, {
    message: 'Source and destination godowns must be different',
    path: ['toGodam'],
  });

export const InvoiceLineInputSchema = z.object({
  productId: z.string().min(1),
  godam: GodamIdSchema,
  unitMode: UnitModeSchema,
  qty: z.number().int('Quantity must be a whole number').positive('Quantity must be greater than 0').max(100000),
  weightKg: z.number().nonnegative().max(1000000).default(0),
  sellRate: z.number().positive('Selling rate must be positive').max(10000000),
});

export const CreateInvoiceSchema = z
  .object({
    customerId: z.string().min(1, 'Select a customer'),
    walkInName: z.string().trim().max(80).optional(),
    comment: z.string().trim().max(240).optional(),
    paymentMethod: z.enum(['Cash', 'Bank', 'Credit']),
    paidAmount: z.number().nonnegative().max(1000000000),
    date: IsoDateSchema,
    dueDate: IsoDateSchema.optional(),
    lines: z
      .array(InvoiceLineInputSchema)
      .min(1, 'Add at least one invoice line')
      .max(100, 'Maximum 100 lines per invoice'),
  })
  .refine((v) => !v.dueDate || v.dueDate >= v.date, {
    message: 'Due date cannot be earlier than invoice date',
    path: ['dueDate'],
  });

export const LedgerAdjustmentSchema = z.object({
  customerId: z.string().min(1, 'Select a customer'),
  entryType: z.enum(['Loan', 'Cash Reversal']),
  amount: z.number().positive('Amount must be greater than 0').max(1000000000),
  method: z.enum(['Cash', 'Bank']),
  date: IsoDateSchema,
  note: z.string().trim().min(2, 'Enter adjustment note').max(160),
});

export const PaymentEntrySchema = z.object({
  customerId: z.string().min(1, 'Select a customer'),
  invoiceId: z.string().trim().max(64).optional(),
  amount: z.number().positive('Amount must be greater than 0').max(1000000000),
  method: z.enum(['Cash', 'Bank']),
  entryType: z.enum(['Payment', 'Advance']),
  date: IsoDateSchema,
  note: z.string().trim().max(160),
});

export const SupplierPaymentSchema = z.object({
  supplierId: z.string().min(1, 'Select a supplier'),
  amount: z.number().positive('Amount must be greater than 0').max(1000000000),
  method: z.enum(['Cash', 'Bank']),
  date: IsoDateSchema,
  note: z.string().trim().max(160),
});

export const ExpenseEntrySchema = z.object({
  title: z.string().trim().min(2, 'Enter expense description').max(100),
  category: z.enum([
    'Factory Labor',
    'Electricity & Fuel',
    'Freight & Cartage',
    'Materials & Consumables',
    'Rent & Overhead',
  ]),
  amount: z.number().positive('Amount must be greater than 0').max(100000000),
  method: z.enum(['Cash', 'Bank']),
  date: IsoDateSchema,
});

export const ShiftClosingSchema = z.object({
  operatorName: z.string().trim().min(2, 'Enter operator name').max(60),
  countedCash: z.number().nonnegative('Counted cash cannot be negative').max(1000000000),
  date: IsoDateSchema,
  note: z.string().trim().max(160),
});

export const OpeningBalanceSchema = z.object({
  openingCash: z.number().nonnegative().max(1000000000),
  openingBank: z.number().nonnegative().max(1000000000),
  openingPayable: z.number().nonnegative().max(1000000000),
  startDate: IsoDateSchema,
});

export interface StockBatch {
  id: string;
  date: string;
  godam: GodamId;
  qty: number;
  unitCost: number;
}

export interface Product {
  id: string;
  sku: string;
  brand: string;
  name: string;
  category: ProductCategory;
  size: string;
  rows?: string;
  finType?: FinType;
  unitMode: UnitMode;
  avgCost: number;
  sellPrice: number;
  kgPerPc: number;
  reorderPoint: number;
  stockByGodam: Record<GodamId, number>;
  batches: StockBatch[];
}

export interface Customer {
  id: string;
  name: string;
  city: string;
  phone?: string;
  isWalking: boolean;
  openingReceivable: number;
}

export interface SupplierPayable {
  id: string;
  vendorName: string;
  city: string;
  phone?: string;
  totalBilled: number;
  totalPaid: number;
  note: string;
}

export interface ReceivingBatchLine {
  productId: string;
  sku: string;
  brand: string;
  productName: string;
  size: string;
  qty: number;
  unitCost: number;
  lineTotal: number;
}

export interface ReceivingBatch {
  id: string;
  date: string;
  supplierId?: string;
  supplierName: string;
  godam: GodamId;
  referenceNo?: string;
  note?: string;
  totalQty: number;
  totalCost: number;
  lines: ReceivingBatchLine[];
}

export interface ShiftClosing {
  id: string;
  date: string;
  operatorName: string;
  expectedCash: number;
  countedCash: number;
  variance: number;
  bankTotal: number;
  note: string;
}

export interface InvoiceLine {
  productId: string;
  productName: string;
  brand: string;
  size: string;
  godam: GodamId;
  unitMode: UnitMode;
  qty: number;
  weightKg: number;
  sellRate: number;
  avgCostSnapshot: number;
  lineTotal: number;
  lineProfit: number;
}

export interface Invoice {
  id: string;
  date: string;
  dueDate?: string;
  customerId: string;
  customerName: string;
  walkInName?: string;
  comment?: string;
  isWalking: boolean;
  paymentMethod: 'Cash' | 'Bank' | 'Credit';
  paidAmount: number;
  subtotal: number;
  totalProfit: number;
  deviceName?: string;
  lines: InvoiceLine[];
}

export type AlertCategory = 'device_activity' | 'overdue_payment' | 'low_stock' | 'approval';
export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface OwnerAlert {
  id: string;
  createdAt: string;
  category: AlertCategory;
  severity: AlertSeverity;
  deviceName: string;
  actorRole: OperatorRole;
  title: string;
  detail: string;
  refId?: string;
  read: boolean;
}

export const OpeningStockUpdateSchema = z.object({
  productId: z.string().min(1, 'Select SKU'),
  godam: GodamIdSchema,
  qty: z.number().int().nonnegative().max(100000),
  avgCost: z.number().nonnegative().max(10000000),
});

export interface LedgerEntry {
  id: string;
  date: string;
  partyId: string;
  partyName: string;
  partyType: 'Customer' | 'Walking' | 'Supplier';
  entryType:
    | 'Opening'
    | 'Bill'
    | 'Payment'
    | 'Advance'
    | 'Payable'
    | 'Loan'
    | 'Cash Reversal'
    | 'Return';
  method: 'Cash' | 'Bank' | 'Ledger';
  debit: number;
  credit: number;
  note: string;
}

export interface ExpenseRecord {
  id: string;
  date: string;
  title: string;
  category:
    | 'Factory Labor'
    | 'Electricity & Fuel'
    | 'Freight & Cartage'
    | 'Materials & Consumables'
    | 'Rent & Overhead';
  amount: number;
  method: 'Cash' | 'Bank';
}

export const APPROVAL_TYPES = [
  'Price Change',
  'Discount',
  'Expense',
  'Write-off',
  'Transfer',
] as const;
export type ApprovalType = (typeof APPROVAL_TYPES)[number];
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export const CreateApprovalSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  type: z.enum(APPROVAL_TYPES),
  title: z.string().trim().min(3, 'Enter request summary').max(120),
  numericAmount: z.number().nonnegative().max(100000000),
  amountLabel: z.string().trim().min(1).max(40),
  targetPartyOrGodam: z.string().trim().min(2, 'Enter party or godown').max(80),
  reason: z.string().trim().min(3, 'Enter justification note').max(200),
  requestedBy: z.string().trim().min(2).max(60),
  requesterRole: z.string().trim().min(2).max(40),
  productId: z.string().optional(),
  godam: GodamIdSchema.optional(),
  toGodam: GodamIdSchema.optional(),
  qty: z.number().int().positive().optional(),
  previousCost: z.number().nonnegative().max(10000000).optional(),
  previousSellPrice: z.number().positive().max(10000000).optional(),
  requestedCost: z.number().nonnegative().max(10000000).optional(),
  requestedSellPrice: z.number().positive().max(10000000).optional(),
  expenseCategory: z
    .enum([
      'Factory Labor',
      'Electricity & Fuel',
      'Freight & Cartage',
      'Materials & Consumables',
      'Rent & Overhead',
    ])
    .optional(),
});

export interface ApprovalItem {
  id: string;
  refCode: string;
  type: ApprovalType;
  title: string;
  numericAmount: number;
  amountLabel: string;
  targetPartyOrGodam: string;
  reason: string;
  requestedBy: string;
  requesterRole: string;
  requestedAtLabel: string;
  createdDate: string;
  status: ApprovalStatus;
  decidedAt?: string;
  productId?: string;
  godam?: GodamId;
  toGodam?: GodamId;
  qty?: number;
  previousCost?: number;
  previousSellPrice?: number;
  requestedCost?: number;
  requestedSellPrice?: number;
  expenseCategory?: ExpenseRecord['category'];
}

const BackupProductSchema = z.object({
  id: z.string().min(1),
  sku: z.string().min(1),
  brand: z.string().min(1),
  name: z.string().min(1),
  category: ProductCategorySchema,
  size: z.string().min(1),
  rows: z.string().optional(),
  unitMode: UnitModeSchema,
  avgCost: z.number().nonnegative(),
  sellPrice: z.number().nonnegative(),
  kgPerPc: z.number().positive(),
  reorderPoint: z.number().int().nonnegative(),
  stockByGodam: z.record(GodamIdSchema, z.number().int().nonnegative()),
  batches: z
    .array(
      z.object({
        id: z.string().min(1),
        date: IsoDateSchema,
        godam: GodamIdSchema,
        qty: z.number().int().nonnegative(),
        unitCost: z.number().nonnegative(),
      })
    )
    .default([]),
});

const BackupCustomerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  city: z.string().min(1),
  phone: z.string().optional(),
  isWalking: z.boolean(),
  openingReceivable: z.number().nonnegative(),
});

const BackupSupplierSchema = z.object({
  id: z.string().min(1),
  vendorName: z.string().min(1),
  city: z.string().min(1),
  phone: z.string().optional(),
  totalBilled: z.number().nonnegative(),
  totalPaid: z.number().nonnegative(),
  note: z.string().default(''),
});

const BackupInvoiceLineSchema = z.object({
  productId: z.string().min(1),
  productName: z.string().min(1),
  brand: z.string().min(1),
  size: z.string().min(1),
  godam: GodamIdSchema,
  unitMode: UnitModeSchema,
  qty: z.number().int().positive(),
  weightKg: z.number().nonnegative(),
  sellRate: z.number().nonnegative(),
  avgCostSnapshot: z.number().nonnegative(),
  lineTotal: z.number(),
  lineProfit: z.number(),
});

const BackupInvoiceSchema = z.object({
  id: z.string().min(1),
  date: IsoDateSchema,
  dueDate: IsoDateSchema.optional(),
  customerId: z.string().min(1),
  customerName: z.string().min(1),
  walkInName: z.string().optional(),
  comment: z.string().optional(),
  isWalking: z.boolean(),
  paymentMethod: z.enum(['Cash', 'Bank', 'Credit']),
  paidAmount: z.number().nonnegative(),
  subtotal: z.number().nonnegative(),
  totalProfit: z.number(),
  deviceName: z.string().optional(),
  lines: z.array(BackupInvoiceLineSchema),
});

const BackupLedgerEntrySchema = z.object({
  id: z.string().min(1),
  date: IsoDateSchema,
  partyId: z.string().min(1),
  partyName: z.string().min(1),
  partyType: z.enum(['Customer', 'Walking', 'Supplier']),
  entryType: z.enum([
    'Opening',
    'Bill',
    'Payment',
    'Advance',
    'Payable',
    'Loan',
    'Cash Reversal',
    'Return',
  ]),
  method: z.enum(['Cash', 'Bank', 'Ledger']),
  debit: z.number().nonnegative(),
  credit: z.number().nonnegative(),
  note: z.string().default(''),
});

const BackupExpenseSchema = z.object({
  id: z.string().min(1),
  date: IsoDateSchema,
  title: z.string().min(1),
  category: z.enum([
    'Factory Labor',
    'Electricity & Fuel',
    'Freight & Cartage',
    'Materials & Consumables',
    'Rent & Overhead',
  ]),
  amount: z.number().nonnegative(),
  method: z.enum(['Cash', 'Bank']),
});

const BackupShiftSchema = z.object({
  id: z.string().min(1),
  date: IsoDateSchema,
  operatorName: z.string().min(1),
  expectedCash: z.number(),
  countedCash: z.number().nonnegative(),
  variance: z.number(),
  bankTotal: z.number(),
  note: z.string().default(''),
});

const BackupWarehouseSchema = z.object({
  id: GodamIdSchema,
  code: z.string().min(1).max(16),
  name: z.string().min(1).max(60),
  subtitle: z.string().default(''),
  accentColor: z.string().default('#181b20'),
  capacityBins: z.number().int().min(15).max(500).default(120),
  cols: z.number().int().min(5).max(30).default(15),
});

const BackupReceivingBatchLineSchema = z.object({
  productId: z.string().min(1),
  sku: z.string().min(1),
  brand: z.string().min(1),
  productName: z.string().min(1),
  size: z.string().default(''),
  qty: z.number().int().positive(),
  unitCost: z.number().nonnegative(),
  lineTotal: z.number().nonnegative(),
});

const BackupReceivingBatchSchema = z.object({
  id: z.string().min(1),
  date: IsoDateSchema,
  supplierId: z.string().optional(),
  supplierName: z.string().min(1),
  godam: GodamIdSchema,
  referenceNo: z.string().optional(),
  note: z.string().optional(),
  totalQty: z.number().int().nonnegative(),
  totalCost: z.number().nonnegative(),
  lines: z.array(BackupReceivingBatchLineSchema).default([]),
});

export const FullErpBackupSchema = z.object({
  system: z.string().optional(),
  exportedAt: z.string().optional(),
  warehouses: z.array(BackupWarehouseSchema).max(100).optional(),
  brands: z.array(z.string().min(1).max(40)).max(500).optional(),
  products: z.array(BackupProductSchema).max(5000),
  customers: z.array(BackupCustomerSchema).max(5000),
  suppliers: z.array(BackupSupplierSchema).max(1000).default([]),
  invoices: z.array(BackupInvoiceSchema).max(50000),
  ledgerEntries: z.array(BackupLedgerEntrySchema).max(100000),
  expenses: z.array(BackupExpenseSchema).max(50000).default([]),
  shifts: z.array(BackupShiftSchema).max(10000).default([]),
  receivingBatches: z.array(BackupReceivingBatchSchema).max(10000).optional(),
  openingCash: z.number().nonnegative().optional(),
  openingBank: z.number().nonnegative().optional(),
  openingPayable: z.number().nonnegative().optional(),
  startDate: IsoDateSchema.optional(),
});
