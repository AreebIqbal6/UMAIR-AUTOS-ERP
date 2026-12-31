import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { eq, sql } from 'drizzle-orm';
import { closeDb, getDb, isDatabaseConfigured, type ErpDatabase } from '../src/db/index';
import * as schema from '../src/db/schema';
import {
  approvals,
  auditLogs,
  bankAccounts,
  brands,
  customers,
  deviceTerminals,
  expenses,
  godamStock,
  invoiceLines,
  invoices,
  ledgerEntries,
  openingSettings,
  products,
  profilePermissions,
  receivingBatchLines,
  receivingBatches,
  shifts,
  shopSettings,
  stockBatches,
  suppliers,
  user,
  warehouses,
} from '../src/db/schema';
import { INITIAL_BRAND_CONFIGS } from '../src/data/inventoryCatalog';
import { DEFAULT_PROFILE_VISIBILITY, PROFILE_CLOUD_EMAILS } from '../src/schemas/erpSchemas';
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
  INITIAL_SUPPLIERS,
  INITIAL_WAREHOUSES,
} from '../src/data/seedData';

const BATCH_SIZE = 100;

async function insertInChunks<T>(
  rows: readonly T[],
  inserter: (chunk: T[]) => Promise<unknown>
): Promise<void> {
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const slice = rows.slice(i, i + BATCH_SIZE) as T[];
    if (slice.length > 0) {
      await inserter(slice);
    }
  }
}

async function seedOperatorAccounts(db: ErpDatabase): Promise<number> {
  const seedAuth = betterAuth({
    appName: 'Umair Autos ERP (Karachi)',
    secret: process.env.BETTER_AUTH_SECRET || 'seed-only-temp-secret-32-chars-min',
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    emailAndPassword: { enabled: true, disableSignUp: false },
    user: {
      additionalFields: {
        role: { type: 'string', required: false, defaultValue: 'counter', input: false },
      },
    },
  });

  const defaultPass = process.env.SEED_DEFAULT_PASSWORD ?? 'umair123';
  const accounts = [
    {
      email: PROFILE_CLOUD_EMAILS.admin1,
      name: 'Admin 1 (Owner)',
      role: 'admin1' as const,
      password: process.env.SEED_ADMIN1_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? defaultPass,
    },
    {
      email: PROFILE_CLOUD_EMAILS.admin2,
      name: 'Admin 2 (Office)',
      role: 'admin2' as const,
      password: process.env.SEED_ADMIN2_PASSWORD ?? defaultPass,
    },
    {
      email: PROFILE_CLOUD_EMAILS.accountant,
      name: 'Accountant',
      role: 'accountant' as const,
      password: process.env.SEED_ACCOUNTANT_PASSWORD ?? defaultPass,
    },
    {
      email: PROFILE_CLOUD_EMAILS.counter,
      name: 'Cashier / Counter',
      role: 'counter' as const,
      password: process.env.SEED_COUNTER_PASSWORD ?? defaultPass,
    },
  ];

  let created = 0;
  for (const acc of accounts) {
    const existing = await db.select({ id: user.id }).from(user).where(eq(user.email, acc.email));
    if (existing.length === 0) {
      await seedAuth.api.signUpEmail({
        body: { email: acc.email, password: acc.password, name: acc.name },
      });
      created += 1;
    }
    await db.update(user).set({ role: acc.role, name: acc.name }).where(eq(user.email, acc.email));
  }
  return created;
}

async function main() {
  if (!isDatabaseConfigured()) {
    console.error('DATABASE_URL (or POSTGRES_URL) is not set. Add it to .env.local or your shell environment.');
    process.exit(1);
  }

  const db = getDb();
  if (!db) {
    console.error('Failed to initialize Neon Drizzle database connection.');
    process.exit(1);
  }

  const cleanStart = process.argv.includes('--clean-start');
  console.log(`Seeding Neon Postgres (${cleanStart ? 'clean shop start' : 'full Karachi shop catalog + ledger'})...`);

  const createdAccounts = await seedOperatorAccounts(db);
  console.log(`Operator accounts verified (newly created: ${createdAccounts}).`);

  await db
    .insert(warehouses)
    .values(
      INITIAL_WAREHOUSES.map((w) => ({
        id: w.id,
        code: w.code,
        name: w.name,
        subtitle: w.subtitle,
        accentColor: w.accentColor,
        capacityBins: w.capacityBins,
        cols: w.cols,
      }))
    )
    .onConflictDoNothing();

  await insertInChunks(
    INITIAL_BRANDS.map((name) => {
      const cfg = INITIAL_BRAND_CONFIGS[name];
      return {
        id: `br-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name,
        code: cfg?.code ?? '',
        finTypes: JSON.stringify(cfg?.finTypes ?? ['ZigZag']),
        minRows: cfg?.minRows ?? 2,
        maxRows: cfg?.maxRows ?? 8,
        finRowConfig: JSON.stringify(cfg?.finRowConfig ?? {}),
        sizes: JSON.stringify(cfg?.sizes ?? []),
      };
    }),
    (chunk) =>
      db
        .insert(brands)
        .values(chunk)
        .onConflictDoUpdate({
          target: brands.id,
          set: {
            code: sql`excluded.code`,
            finRowConfig: sql`excluded.fin_row_config`,
          },
        })
  );

  await db
    .insert(deviceTerminals)
    .values(
      INITIAL_DEVICES.map((d) => ({
        id: d.id,
        deviceName: d.deviceName,
        assignedRole: d.assignedRole,
        lastActorName: d.requestedBy,
        isActive: d.status === 'active',
        fingerprint: d.fingerprint,
        browserInfo: d.browserInfo,
        status: d.status,
        requestedBy: d.requestedBy,
        approvedBy: d.approvedBy ?? null,
      }))
    )
    .onConflictDoNothing();

  await db
    .insert(profilePermissions)
    .values([
      {
        role: 'accountant',
        modulesJson: JSON.stringify(DEFAULT_PROFILE_VISIBILITY.accountant.modules),
        canViewProfit: DEFAULT_PROFILE_VISIBILITY.accountant.viewProfitAndCost,
      },
      {
        role: 'counter',
        modulesJson: JSON.stringify(DEFAULT_PROFILE_VISIBILITY.counter.modules),
        canViewProfit: false,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(bankAccounts)
    .values(INITIAL_BANK_ACCOUNTS)
    .onConflictDoNothing();

  await db
    .insert(shopSettings)
    .values({ id: 'default', ...INITIAL_SHOP_SETTINGS })
    .onConflictDoNothing();

  await db
    .insert(auditLogs)
    .values(
      INITIAL_AUDIT_LOGS.map((a) => ({
        ...a,
        createdAt: new Date(a.createdAt),
      }))
    )
    .onConflictDoNothing();

  await insertInChunks(
    INITIAL_PRODUCTS.map((p) => ({
      id: p.id,
      sku: p.sku,
      brand: p.brand,
      name: p.name,
      category: p.category,
      size: p.size,
      rows: p.rows ?? null,
      unitMode: p.unitMode,
      avgCost: p.avgCost,
      sellPrice: p.sellPrice,
      kgPerPc: String(p.kgPerPc),
      reorderPoint: p.reorderPoint,
    })),
    (chunk) => db.insert(products).values(chunk).onConflictDoNothing()
  );

  const stockRows = INITIAL_PRODUCTS.flatMap((p) =>
    Object.entries(p.stockByGodam)
      .filter(([, qty]) => qty > 0)
      .map(([godamId, qty]) => ({
        id: `${p.id}-${godamId}`,
        productId: p.id,
        godamId,
        qty,
      }))
  );
  await insertInChunks(stockRows, (chunk) =>
    db.insert(godamStock).values(chunk).onConflictDoNothing()
  );

  const batchRows = INITIAL_PRODUCTS.flatMap((p) =>
    p.batches.map((b) => ({
      id: b.id,
      productId: p.id,
      date: b.date,
      godamId: b.godam,
      qty: b.qty,
      unitCost: b.unitCost,
      deviceName: 'Umair Autos Seed',
    }))
  );
  await insertInChunks(batchRows, (chunk) =>
    db.insert(stockBatches).values(chunk).onConflictDoNothing()
  );

  await db
    .insert(openingSettings)
    .values({
      id: 'default',
      openingCash: 185000,
      openingBank: 420000,
      openingPayable: 115000,
      startDate: '2026-11-01',
    })
    .onConflictDoNothing();

  const custSource = cleanStart
    ? INITIAL_CUSTOMERS.filter((c) => c.isWalking)
    : INITIAL_CUSTOMERS;

  await insertInChunks(
    custSource.map((c) => ({
      id: c.id,
      name: c.name,
      city: c.city,
      phone: c.phone ?? null,
      isWalking: c.isWalking,
      openingReceivable: c.openingReceivable,
    })),
    (chunk) => db.insert(customers).values(chunk).onConflictDoNothing()
  );

  if (!cleanStart) {
    await db
      .insert(suppliers)
      .values(
        INITIAL_SUPPLIERS.map((s) => ({
          id: s.id,
          vendorName: s.vendorName,
          city: s.city,
          phone: s.phone ?? null,
          totalBilled: s.totalBilled,
          totalPaid: s.totalPaid,
          note: s.note,
        }))
      )
      .onConflictDoNothing();

    for (const inv of INITIAL_INVOICES) {
      await db
        .insert(invoices)
        .values({
          id: inv.id,
          date: inv.date,
          dueDate: inv.dueDate ?? null,
          customerId: inv.customerId,
          customerName: inv.customerName,
          isWalking: inv.isWalking,
          paymentMethod: inv.paymentMethod,
          paidAmount: inv.paidAmount,
          subtotal: inv.subtotal,
          totalProfit: inv.totalProfit,
          deviceName: inv.deviceName ?? 'Madina Plaza Counter PC',
        })
        .onConflictDoNothing();

      await insertInChunks(
        inv.lines.map((l, idx) => ({
          id: `${inv.id}-L${idx + 1}`,
          invoiceId: inv.id,
          productId: l.productId,
          productName: l.productName,
          brand: l.brand,
          size: l.size,
          godamId: l.godam,
          unitMode: l.unitMode,
          qty: l.qty,
          weightKg: String(l.weightKg),
          sellRate: l.sellRate,
          avgCostSnapshot: l.avgCostSnapshot,
          lineTotal: l.lineTotal,
          lineProfit: l.lineProfit,
        })),
        (chunk) => db.insert(invoiceLines).values(chunk).onConflictDoNothing()
      );
    }

    await insertInChunks(
      INITIAL_LEDGER_ENTRIES.map((le) => ({
        id: le.id,
        date: le.date,
        partyId: le.partyId,
        partyName: le.partyName,
        partyType: le.partyType,
        entryType: le.entryType,
        method: le.method,
        debit: le.debit,
        credit: le.credit,
        note: le.note,
        deviceName: 'Umair Autos Seed',
      })),
      (chunk) => db.insert(ledgerEntries).values(chunk).onConflictDoNothing()
    );

    await insertInChunks(
      INITIAL_EXPENSES.map((ex) => ({
        id: ex.id,
        date: ex.date,
        title: ex.title,
        category: ex.category,
        amount: ex.amount,
        method: ex.method,
        deviceName: 'Umair Autos Seed',
      })),
      (chunk) => db.insert(expenses).values(chunk).onConflictDoNothing()
    );

    await db.insert(shifts).values(INITIAL_SHIFTS).onConflictDoNothing();

    for (const rb of INITIAL_RECEIVING_BATCHES) {
      await db
        .insert(receivingBatches)
        .values({
          id: rb.id,
          date: rb.date,
          supplierId: rb.supplierId ?? null,
          supplierName: rb.supplierName,
          godamId: rb.godam,
          referenceNo: rb.referenceNo ?? null,
          note: rb.note ?? null,
          totalQty: rb.totalQty,
          totalCost: rb.totalCost,
        })
        .onConflictDoNothing();

      await insertInChunks(
        rb.lines.map((l, idx) => ({
          id: `${rb.id}-L${idx + 1}`,
          batchId: rb.id,
          productId: l.productId,
          sku: l.sku,
          brand: l.brand,
          productName: l.productName,
          size: l.size,
          qty: l.qty,
          unitCost: l.unitCost,
          lineTotal: l.lineTotal,
        })),
        (chunk) => db.insert(receivingBatchLines).values(chunk).onConflictDoNothing()
      );
    }

    if (INITIAL_APPROVALS.length > 0) {
      await insertInChunks(
        INITIAL_APPROVALS.map((a) => ({
          id: a.id,
          refCode: a.refCode,
          type: a.type,
          title: a.title,
          numericAmount: a.numericAmount,
          amountLabel: a.amountLabel,
          targetPartyOrGodam: a.targetPartyOrGodam,
          reason: a.reason,
          requestedBy: a.requestedBy,
          requesterRole: a.requesterRole,
          requestedAtLabel: a.requestedAtLabel,
          createdDate: a.createdDate,
          status: a.status,
          decidedAt: a.decidedAt ?? null,
          productId: a.productId ?? null,
          godam: a.godam ?? null,
          toGodam: a.toGodam ?? null,
          qty: a.qty ?? null,
          previousCost: a.previousCost ?? null,
          previousSellPrice: a.previousSellPrice ?? null,
          requestedCost: a.requestedCost ?? null,
          requestedSellPrice: a.requestedSellPrice ?? null,
          expenseCategory: a.expenseCategory ?? null,
        })),
        (chunk) => db.insert(approvals).values(chunk).onConflictDoNothing()
      );
    }
  }

  console.log(
    `Neon seed complete: ${INITIAL_WAREHOUSES.length} warehouses, ${INITIAL_BRANDS.length} brands, ${INITIAL_PRODUCTS.length} SKUs, ${stockRows.length} stock rows.`
  );
  await closeDb();
}

main()
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('Neon seed failed:', err);
    await closeDb();
    process.exit(1);
  });
