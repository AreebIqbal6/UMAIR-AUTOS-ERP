import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../src/db/schema.js';
import { ensureErpSchema, resetSchemaReadyForTest } from '../src/db/ensureSchema.js';
import {
  fetchBootstrapSnapshot,
  txCreateInvoice,
  txVoidInvoice,
} from '../src/server/services/erpTransactions.js';
import type { ErpDatabase } from '../src/db/index.js';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Postgres integration assertion failed: ${msg}`);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is required for scripts/verify-postgres-integration.ts');
  }

  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema }) as unknown as ErpDatabase;

  try {
    // 1. Run self-healing schema initializer twice to prove full idempotency
    resetSchemaReadyForTest();
    await ensureErpSchema(db);
    resetSchemaReadyForTest();
    await ensureErpSchema(db);

    // 2. Seed minimal fixtures
    await db
      .insert(schema.warehouses)
      .values({ id: '1FA', code: '1FA', name: '1st Floor A', subtitle: 'CI Test' })
      .onConflictDoNothing();

    await db
      .insert(schema.products)
      .values({
        id: 'ci-p1',
        sku: 'KI-2625-CI',
        brand: 'King',
        name: 'CI Test 26*25 5r',
        category: 'Radiator',
        size: '26*25',
        unitMode: 'pc',
        avgCost: 15000,
        sellPrice: 22000,
        kgPerPc: '5',
        reorderPoint: 2,
      })
      .onConflictDoNothing();

    await db
      .insert(schema.godamStock)
      .values({ id: 'ci-p1-1FA', productId: 'ci-p1', godamId: '1FA', qty: 10 })
      .onConflictDoUpdate({
        target: [schema.godamStock.productId, schema.godamStock.godamId],
        set: { qty: 10 },
      });

    await db
      .insert(schema.customers)
      .values({
        id: 'ci-c1',
        name: 'CI Test Customer',
        city: 'Karachi',
        isWalking: false,
        openingReceivable: 0,
      })
      .onConflictDoNothing();

    // 3. Verify RBAC cost/profit stripping on real Postgres bootstrap snapshots
    const adminSnap = await fetchBootstrapSnapshot(db, 'admin');
    const adminProd = adminSnap.products.find((p) => p.id === 'ci-p1') as
      | { avgCost?: number }
      | undefined;
    assert(adminProd?.avgCost === 15000, `Admin should see avgCost=15000, got ${adminProd?.avgCost}`);

    const counterSnap = await fetchBootstrapSnapshot(db, 'counter');
    const counterProd = counterSnap.products.find((p) => p.id === 'ci-p1') as
      | { avgCost?: number }
      | undefined;
    assert(
      !counterProd?.avgCost,
      `Counter MUST NOT receive avgCost, got ${String(counterProd?.avgCost)}`
    );

    // 4. Verify ACID invoice create -> stock decrement -> void -> stock rollback
    const created = await txCreateInvoice(db, {
      customerId: 'ci-c1',
      paymentMethod: 'Cash',
      paidAmount: 44000,
      date: '2026-12-31',
      lines: [
        {
          productId: 'ci-p1',
          godam: '1FA',
          unitMode: 'pc',
          qty: 2,
          weightKg: 10,
          sellRate: 22000,
        },
      ],
      deviceName: 'CI Runner',
      actorRole: 'admin',
      actorName: 'CI Admin',
      idempotencyKey: 'ci-inv-test-1',
    });
    assert(created.ok && created.invoiceId, 'txCreateInvoice should succeed');

    const [stockAfterBill] = await db
      .select()
      .from(schema.godamStock)
      .where(sql`product_id = 'ci-p1' AND godam_id = '1FA'`);
    assert(stockAfterBill.qty === 8, `Stock should decrement 10->8, got ${stockAfterBill.qty}`);

    const voided = await txVoidInvoice(db, {
      invoiceId: created.invoiceId,
      reason: 'CI rollback verification',
      deviceName: 'CI Runner',
      actorRole: 'admin',
      actorName: 'CI Admin',
    });
    assert(voided.ok, 'txVoidInvoice should succeed');

    const [stockAfterVoid] = await db
      .select()
      .from(schema.godamStock)
      .where(sql`product_id = 'ci-p1' AND godam_id = '1FA'`);
    assert(stockAfterVoid.qty === 10, `Stock should rollback 8->10, got ${stockAfterVoid.qty}`);

    // 5. Verify fiscal period lock rejects posting on or before locked date
    await db
      .update(schema.openingSettings)
      .set({ booksLockedUntil: '2026-12-31' })
      .where(sql`id = 'default'`);

    const blocked = await txCreateInvoice(db, {
      customerId: 'ci-c1',
      paymentMethod: 'Cash',
      paidAmount: 22000,
      date: '2026-12-30',
      lines: [
        {
          productId: 'ci-p1',
          godam: '1FA',
          unitMode: 'pc',
          qty: 1,
          weightKg: 5,
          sellRate: 22000,
        },
      ],
      deviceName: 'CI Runner',
      actorRole: 'admin',
      actorName: 'CI Admin',
    });
    assert(!blocked.ok && blocked.status === 409, 'Locked fiscal date must reject with HTTP 409');

    // Clean lock back to null
    await db
      .update(schema.openingSettings)
      .set({ booksLockedUntil: null })
      .where(sql`id = 'default'`);

    process.stdout.write(
      'PASS: PostgreSQL 17 integration (idempotent schema, RBAC strip, ACID stock rollback, period lock)\n'
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
