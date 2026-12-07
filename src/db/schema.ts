import {
  boolean,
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
  role: text('role').notNull().default('billing_clerk'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const session = pgTable('session', {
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
});

export const account = pgTable('account', {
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
});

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
    assignedRole: text('assigned_role').notNull().default('billing_clerk'),
    lastActorName: text('last_actor_name').notNull().default('System'),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow(),
    isActive: boolean('is_active').notNull().default(true),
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

export const products = pgTable(
  'products',
  {
    id: text('id').primaryKey(),
    sku: text('sku').notNull().unique(),
    brand: text('brand').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(), // Radiator | Tank | Hose Pipe | Heat Exchanger | Oil Cooler | Condenser Coil
    size: text('size').notNull(),
    rows: text('rows'),
    unitMode: text('unit_mode').notNull().default('pc'), // pc | kg
    avgCost: integer('avg_cost').notNull().default(0),
    sellPrice: integer('sell_price').notNull().default(0),
    kgPerPc: numeric('kg_per_pc', { precision: 10, scale: 2 }).notNull().default('1'),
    reorderPoint: integer('reorder_point').notNull().default(5),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('products_brand_cat_idx').on(table.brand, table.category),
    index('products_size_idx').on(table.size),
  ]
);

export const godamStock = pgTable(
  'godam_stock',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    godamId: text('godam_id').notNull(), // G1..G5
    qty: integer('qty').notNull().default(0),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('godam_stock_product_godam_idx').on(table.productId, table.godamId),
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
});

export const inboundOrders = pgTable('inbound_orders', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  productLabel: text('product_label').notNull(),
  targetGodam: text('target_godam').notNull(),
  qty: integer('qty').notNull(),
  unitCost: integer('unit_cost').notNull(),
  etaDate: text('eta_date').notNull(),
  status: text('status').notNull().default('In Transit'), // In Transit | Received
});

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
    isWalking: boolean('is_walking').notNull().default(false),
    paymentMethod: text('payment_method').notNull(), // Cash | Bank | Credit
    paidAmount: integer('paid_amount').notNull().default(0),
    subtotal: integer('subtotal').notNull(),
    totalProfit: integer('total_profit').notNull(),
    deviceName: text('device_name').notNull().default('Madina Plaza Counter PC'),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('invoices_idempotency_idx').on(table.idempotencyKey),
    index('invoices_customer_date_idx').on(table.customerId, table.date),
    index('invoices_due_date_idx').on(table.dueDate),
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
  (table) => [index('invoice_lines_inv_idx').on(table.invoiceId)]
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
    debit: integer('debit').notNull().default(0),
    credit: integer('credit').notNull().default(0),
    note: text('note').notNull().default(''),
    deviceName: text('device_name').notNull().default('Madina Plaza Counter PC'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('ledger_party_date_idx').on(table.partyId, table.date)]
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
    deviceName: text('device_name').notNull().default('Madina Plaza Counter PC'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('expenses_date_idx').on(table.date)]
);

export const shifts = pgTable('shifts', {
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  operatorName: text('operator_name').notNull(),
  expectedCash: integer('expected_cash').notNull(),
  countedCash: integer('counted_cash').notNull(),
  variance: integer('variance').notNull(),
  bankTotal: integer('bank_total').notNull(),
  note: text('note').notNull().default(''),
  deviceName: text('device_name').notNull().default('Madina Plaza Counter PC'),
});

export const approvals = pgTable('approvals', {
  id: text('id').primaryKey(),
  refCode: text('ref_code').notNull().unique(),
  type: text('type').notNull(), // Discount | Expense | Write-off | Transfer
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
  expenseCategory: text('expense_category'),
});

export const scheduleEvents = pgTable('schedule_events', {
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  partyOrGodam: text('party_or_godam').notNull(),
  amount: integer('amount').notNull().default(0),
  status: text('status').notNull().default('open'), // open | done
  refId: text('ref_id'),
  reminderCount: integer('reminder_count').notNull().default(0),
});

export const openingSettings = pgTable('opening_settings', {
  id: text('id').primaryKey().default('default'),
  openingCash: integer('opening_cash').notNull().default(185000),
  openingBank: integer('opening_bank').notNull().default(420000),
  openingPayable: integer('opening_payable').notNull().default(115000),
  startDate: text('start_date').notNull().default('2026-11-01'),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});
