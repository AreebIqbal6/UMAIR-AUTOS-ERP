import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ---------------------------------------------------------------------------
// 1. Better Auth Core Tables + RBAC Role & Terminal Identity
// ---------------------------------------------------------------------------

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  role: text('role').notNull().default('counter'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    deviceName: text('device_name'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [index('session_user_idx').on(table.userId)]
);

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [index('account_user_idx').on(table.userId)]
);

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// ---------------------------------------------------------------------------
// 2. Registered Plant Devices & Owner Notification Feed
// ---------------------------------------------------------------------------

export const deviceTerminals = pgTable(
  'device_terminals',
  {
    id: text('id').primaryKey(),
    deviceName: text('device_name').notNull(),
    assignedRole: text('assigned_role').notNull().default('counter'),
    lastActorName: text('last_actor_name').notNull().default('System'),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow(),
    isActive: boolean('is_active').notNull().default(true),
    fingerprint: text('fingerprint'),
    browserInfo: text('browser_info'),
    status: text('status').notNull().default('active'),
    requestedBy: text('requested_by'),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at'),
  },
  (table) => [uniqueIndex('device_terminals_name_idx').on(table.deviceName)]
);

export const ownerAlerts = pgTable(
  'owner_alerts',
  {
    id: text('id').primaryKey(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    category: text('category').notNull(), // device_activity | overdue_payment | low_stock | approval
    severity: text('severity').notNull().default('info'), // info | warning | critical
    deviceName: text('device_name').notNull(),
    actorRole: text('actor_role').notNull(),
    title: text('title').notNull(),
    detail: text('detail').notNull(),
    refId: text('ref_id'),
    idempotencyKey: text('idempotency_key'),
    read: boolean('read').notNull().default(false),
  },
  (table) => [
    uniqueIndex('owner_alerts_idem_idx').on(table.idempotencyKey),
    index('owner_alerts_created_idx').on(table.createdAt),
  ]
);

// ---------------------------------------------------------------------------
// 3. Multi-Godam Catalog, Stock Matrix & Weighted Average Costing
// ---------------------------------------------------------------------------

export const warehouses = pgTable('warehouses', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  accentColor: text('accent_color').notNull().default('#181b20'),
  capacityBins: integer('capacity_bins').notNull().default(120),
  cols: integer('cols').notNull().default(15),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const brands = pgTable('brands', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  code: text('code').notNull().default(''),
  finTypes: text('fin_types').notNull().default('["ZigZag"]'),
  minRows: integer('min_rows').notNull().default(2),
  maxRows: integer('max_rows').notNull().default(8),
  finRowConfig: text('fin_row_config').notNull().default('{}'),
  sizes: text('sizes').notNull().default('[]'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const products = pgTable(
  'products',
  {
    id: text('id').primaryKey(),
    sku: text('sku').notNull().unique(),
    brand: text('brand').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    size: text('size').notNull(),
    rows: text('rows'),
    finType: text('fin_type'),
    unitMode: text('unit_mode').notNull().default('pc'), // pc | kg
    avgCost: integer('avg_cost').notNull().default(0),
    sellPrice: integer('sell_price').notNull().default(0),
    kgPerPc: numeric('kg_per_pc', { precision: 10, scale: 2 }).notNull().default('1'),
    reorderPoint: integer('reorder_point').notNull().default(5),
    archivedAt: timestamp('archived_at'),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('products_brand_cat_idx').on(table.brand, table.category),
    index('products_size_idx').on(table.size),
    check('products_cost_nonneg_chk', sql`${table.avgCost} >= 0`),
    check('products_sell_nonneg_chk', sql`${table.sellPrice} >= 0`),
  ]
);

export const godamStock = pgTable(
  'godam_stock',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    godamId: text('godam_id').notNull(),
    qty: integer('qty').notNull().default(0),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('godam_stock_product_godam_idx').on(table.productId, table.godamId),
    check('godam_stock_qty_nonneg_chk', sql`${table.qty} >= 0`),
  ]
);

export const stockBatches = pgTable(
  'stock_batches',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    godamId: text('godam_id').notNull(),
    qty: integer('qty').notNull(),
    unitCost: integer('unit_cost').notNull(),
    deviceName: text('device_name').notNull().default('Madina Plaza Counter PC'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('stock_batches_prod_date_idx').on(table.productId, table.date)]
);

// ---------------------------------------------------------------------------
// 4. Customers (Parties), Suppliers & Inbound Shipments
// ---------------------------------------------------------------------------

export const customers = pgTable('customers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  city: text('city').notNull(),
  phone: text('phone'),
  isWalking: boolean('is_walking').notNull().default(false),
  openingReceivable: integer('opening_receivable').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const suppliers = pgTable('suppliers', {
  id: text('id').primaryKey(),
  vendorName: text('vendor_name').notNull(),
  city: text('city').notNull(),
  phone: text('phone'),
  totalBilled: integer('total_billed').notNull().default(0),
  totalPaid: integer('total_paid').notNull().default(0),
  note: text('note').notNull().default(''),
  deletedAt: timestamp('deleted_at'),
});

export const receivingBatches = pgTable(
  'receiving_batches',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    supplierId: text('supplier_id'),
    supplierName: text('supplier_name').notNull(),
    godamId: text('godam_id').notNull(),
    referenceNo: text('reference_no'),
    note: text('note'),
    totalQty: integer('total_qty').notNull(),
    totalCost: integer('total_cost').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [check('receiving_batches_nonneg_chk', sql`${table.totalQty} >= 0 AND ${table.totalCost} >= 0`)]
);

export const receivingBatchLines = pgTable(
  'receiving_batch_lines',
  {
    id: text('id').primaryKey(),
    batchId: text('batch_id')
      .notNull()
      .references(() => receivingBatches.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    sku: text('sku').notNull(),
    brand: text('brand').notNull(),
    productName: text('product_name').notNull(),
    size: text('size').notNull(),
    qty: integer('qty').notNull(),
    unitCost: integer('unit_cost').notNull(),
    lineTotal: integer('line_total').notNull(),
  },
  (table) => [
    index('receiving_batch_lines_batch_idx').on(table.batchId),
    index('receiving_batch_lines_prod_idx').on(table.productId),
  ]
);

// ---------------------------------------------------------------------------
// 5. Invoices, Invoice Lines, Immutable Ledgers, Cash Drawer & Approvals
// ---------------------------------------------------------------------------

export const invoices = pgTable(
  'invoices',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    dueDate: text('due_date'),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id),
    customerName: text('customer_name').notNull(),
    walkInName: text('walk_in_name'),
    comment: text('comment'),
    isWalking: boolean('is_walking').notNull().default(false),
    status: text('status').notNull().default('posted'), // draft | posted | void
    voidedAt: timestamp('voided_at'),
    voidReason: text('void_reason'),
    voidedBy: text('voided_by'),
    paymentMethod: text('payment_method').notNull(), // Cash | Bank | Credit
    bankAccountId: text('bank_account_id'),
    paidAmount: integer('paid_amount').notNull().default(0),
    subtotal: integer('subtotal').notNull(),
    totalProfit: integer('total_profit').notNull(),
    version: integer('version').notNull().default(1),
    deviceName: text('device_name').notNull().default('Madina Plaza Counter PC'),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('invoices_idempotency_idx').on(table.idempotencyKey),
    index('invoices_customer_date_idx').on(table.customerId, table.date),
    index('invoices_due_date_idx').on(table.dueDate),
    check('invoices_amounts_nonneg_chk', sql`${table.subtotal} >= 0 AND ${table.paidAmount} >= 0`),
  ]
);

export const invoiceLines = pgTable(
  'invoice_lines',
  {
    id: text('id').primaryKey(),
    invoiceId: text('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    productName: text('product_name').notNull(),
    brand: text('brand').notNull(),
    size: text('size').notNull(),
    godamId: text('godam_id').notNull(),
    unitMode: text('unit_mode').notNull(),
    qty: integer('qty').notNull(),
    weightKg: numeric('weight_kg', { precision: 12, scale: 2 }).notNull().default('0'),
    sellRate: integer('sell_rate').notNull(),
    avgCostSnapshot: integer('avg_cost_snapshot').notNull(),
    lineTotal: integer('line_total').notNull(),
    lineProfit: integer('line_profit').notNull(),
  },
  (table) => [
    index('invoice_lines_inv_idx').on(table.invoiceId),
    index('invoice_lines_prod_idx').on(table.productId),
    check('invoice_lines_qty_pos_chk', sql`${table.qty} > 0 AND ${table.sellRate} >= 0`),
  ]
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    partyId: text('party_id').notNull(),
    partyName: text('party_name').notNull(),
    partyType: text('party_type').notNull(), // Customer | Walking | Supplier
    entryType: text('entry_type').notNull(), // Opening | Bill | Payment | Advance | Payable
    method: text('method').notNull(), // Cash | Bank | Ledger
    bankAccountId: text('bank_account_id'),
    debit: integer('debit').notNull().default(0),
    credit: integer('credit').notNull().default(0),
    note: text('note').notNull().default(''),
    idempotencyKey: text('idempotency_key'),
    deviceName: text('device_name').notNull().default('Madina Plaza Counter PC'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('ledger_party_date_idx').on(table.partyId, table.date),
    uniqueIndex('ledger_idempotency_idx').on(table.idempotencyKey),
    check('ledger_amounts_nonneg_chk', sql`${table.debit} >= 0 AND ${table.credit} >= 0`),
  ]
);

export const expenses = pgTable(
  'expenses',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    title: text('title').notNull(),
    category: text('category').notNull(),
    amount: integer('amount').notNull(),
    method: text('method').notNull(), // Cash | Bank
    paymentLabel: text('payment_label').notNull().default('Cash'),
    bankAccountId: text('bank_account_id'),
    status: text('status').notNull().default('posted'), // posted | void
    voidedAt: timestamp('voided_at'),
    voidReason: text('void_reason'),
    voidedBy: text('voided_by'),
    idempotencyKey: text('idempotency_key'),
    deviceName: text('device_name').notNull().default('Madina Plaza Counter PC'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('expenses_date_idx').on(table.date),
    uniqueIndex('expenses_idempotency_idx').on(table.idempotencyKey),
    check('expenses_amount_pos_chk', sql`${table.amount} > 0`),
  ]
);

export const shifts = pgTable(
  'shifts',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    operatorName: text('operator_name').notNull(),
    expectedCash: integer('expected_cash').notNull(),
    countedCash: integer('counted_cash').notNull(),
    variance: integer('variance').notNull(),
    bankTotal: integer('bank_total').notNull(),
    note: text('note').notNull().default(''),
    idempotencyKey: text('idempotency_key'),
    deviceName: text('device_name').notNull().default('Madina Plaza Counter PC'),
  },
  (table) => [uniqueIndex('shifts_idempotency_idx').on(table.idempotencyKey)]
);

export const approvals = pgTable('approvals', {
  id: text('id').primaryKey(),
  refCode: text('ref_code').notNull().unique(),
  type: text('type').notNull(), // Price Change | Discount | Expense | Write-off | Transfer
  title: text('title').notNull(),
  numericAmount: integer('numeric_amount').notNull(),
  amountLabel: text('amount_label').notNull(),
  targetPartyOrGodam: text('target_party_or_godam').notNull(),
  reason: text('reason').notNull(),
  requestedBy: text('requested_by').notNull(),
  requesterRole: text('requester_role').notNull(),
  requestedAtLabel: text('requested_at_label').notNull(),
  createdDate: text('created_date').notNull(),
  status: text('status').notNull().default('pending'), // pending | approved | rejected
  decidedAt: text('decided_at'),
  productId: text('product_id'),
  godam: text('godam'),
  toGodam: text('to_godam'),
  qty: integer('qty'),
  previousCost: integer('previous_cost'),
  previousSellPrice: integer('previous_sell_price'),
  requestedCost: integer('requested_cost'),
  requestedSellPrice: integer('requested_sell_price'),
  expenseCategory: text('expense_category'),
});

export const openingSettings = pgTable('opening_settings', {
  id: text('id').primaryKey().default('default'),
  openingCash: integer('opening_cash').notNull().default(185000),
  openingBank: integer('opening_bank').notNull().default(420000),
  openingPayable: integer('opening_payable').notNull().default(115000),
  startDate: text('start_date').notNull().default('2026-11-01'),
  booksLockedUntil: text('books_locked_until'),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const profilePermissions = pgTable('profile_permissions', {
  role: text('role').primaryKey(),
  modulesJson: text('modules_json').notNull(),
  canViewProfit: boolean('can_view_profit').notNull().default(false),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// 6. Bank Accounts, Shop Settings, Transfers & Immutable Audit Log
// ---------------------------------------------------------------------------

export const bankAccounts = pgTable('bank_accounts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  bankName: text('bank_name').notNull(),
  accountNo: text('account_no').notNull(),
  type: text('type').notNull().default('Bank Transfer'), // Bank Transfer | JazzCash | Easypaisa
  openingBalance: integer('opening_balance').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const shopSettings = pgTable('shop_settings', {
  id: text('id').primaryKey().default('default'),
  shopName: text('shop_name').notNull().default('Umair Autos'),
  tagline: text('tagline').notNull().default('Wholesale Radiator Dealer'),
  address: text('address').notNull().default('Madina Plaza, Shop # G-11, M.A. Jinnah Road, Karachi'),
  phone: text('phone').notNull().default('+92 333 3018956'),
  secondaryPhone: text('secondary_phone').notNull().default('+92 334 3978359'),
  ntn: text('ntn').notNull().default(''),
  strn: text('strn').notNull().default(''),
  email: text('email').notNull().default('sheikh_umair1993@hotmail.com'),
  logoUrl: text('logo_url').notNull().default('/brand/umair-autos-logo.png'),
  receiptFormat: text('receipt_format').notNull().default('80mm'),
  invoicePrefix: text('invoice_prefix').notNull().default('INV'),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const stockTransfers = pgTable(
  'stock_transfers',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    sku: text('sku').notNull(),
    productName: text('product_name').notNull(),
    fromGodam: text('from_godam').notNull(),
    toGodam: text('to_godam').notNull(),
    qty: integer('qty').notNull(),
    status: text('status').notNull().default('posted'),
    voidReason: text('void_reason'),
    voidedAt: timestamp('voided_at'),
    actorName: text('actor_name').notNull().default('Operator'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('stock_transfers_date_idx').on(table.date),
    check('stock_transfers_qty_pos_chk', sql`${table.qty} > 0`),
  ]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    deviceName: text('device_name').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    summary: text('summary').notNull(),
  },
  (table) => [index('audit_logs_created_idx').on(table.createdAt)]
);

// ---------------------------------------------------------------------------
// 7. Double-Entry General Ledger & Distributed Serverless Rate Limiting
// ---------------------------------------------------------------------------

export const journalEntries = pgTable(
  'journal_entries',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    refType: text('ref_type').notNull(),
    refId: text('ref_id').notNull(),
    memo: text('memo').notNull().default(''),
    totalDebit: integer('total_debit').notNull(),
    totalCredit: integer('total_credit').notNull(),
    createdBy: text('created_by').notNull().default('System'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('journal_entries_date_idx').on(table.date),
    check('journal_entries_balanced_chk', sql`${table.totalDebit} = ${table.totalCredit} AND ${table.totalDebit} >= 0`),
  ]
);

export const journalLines = pgTable(
  'journal_lines',
  {
    id: text('id').primaryKey(),
    entryId: text('entry_id')
      .notNull()
      .references(() => journalEntries.id, { onDelete: 'cascade' }),
    accountCode: text('account_code').notNull(),
    accountName: text('account_name').notNull(),
    debit: integer('debit').notNull().default(0),
    credit: integer('credit').notNull().default(0),
  },
  (table) => [
    index('journal_lines_entry_idx').on(table.entryId),
    check('journal_lines_nonneg_chk', sql`${table.debit} >= 0 AND ${table.credit} >= 0`),
  ]
);

export const apiRateLimits = pgTable('api_rate_limits', {
  bucketKey: text('bucket_key').primaryKey(),
  count: integer('count').notNull().default(1),
  resetAt: timestamp('reset_at').notNull(),
});
