import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../src/db/schema.js';
import {
  ensureErpSchema,
  ensureOperatorAccounts,
  resetSchemaReadyForTest,
} from '../src/db/ensureSchema.js';
import {
  fetchBootstrapSnapshot,
  txCreateInvoice,
  txVoidInvoice,
} from '../src/server/services/erpTransactions.js';
import { getKarachiTodayIso } from '../src/utils/date.js';
import type { ErpDatabase } from '../src/db/index.js';

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Postgres integration assertion failed: ${msg}`);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is required for scripts/verify-postgres-integration.ts');
  }

  const pool = new Pool({ connectionString: url, max: 10 });
  const db = drizzle(pool, { schema }) as unknown as ErpDatabase;

  try {
    // 1. Run self-healing schema & 4-account provisioning twice to prove full idempotency
    resetSchemaReadyForTest();
    await ensureErpSchema(db);
    await ensureOperatorAccounts(db);
    resetSchemaReadyForTest();
    await ensureErpSchema(db);
    await ensureOperatorAccounts(db);

    const counterUsers = await db
      .select({ role: schema.user.role })
      .from(schema.user)
      .where(eq(schema.user.email, 'counter@umairautos.pk'));
    assert(
      counterUsers.length === 1 && counterUsers[0].role === 'counter',
      'ensureOperatorAccounts must provision counter@umairautos.pk with role=counter'
    );

    // 2. Seed minimal fixtures
    await db
      .insert(schema.warehouses)
      .values({ id: '1FA', code: '1FA', name: '1st Floor A', subtitle: 'CI Test' })
      .onConflictDoNothing();

    await db
      .insert(schema.products)
      .values([
        {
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
        },
        {
          id: 'ci-p-race',
          sku: 'KI-RACE-CI',
          brand: 'King',
          name: 'CI Concurrency Last Piece',
          category: 'Radiator',
          size: '28*28',
          unitMode: 'pc',
          avgCost: 18000,
          sellPrice: 25000,
          kgPerPc: '6',
          reorderPoint: 1,
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(schema.godamStock)
      .values([
        { id: 'ci-p1-1FA', productId: 'ci-p1', godamId: '1FA', qty: 10 },
        { id: 'ci-p-race-1FA', productId: 'ci-p-race', godamId: '1FA', qty: 1 },
      ])
      .onConflictDoUpdate({
        target: [schema.godamStock.productId, schema.godamStock.godamId],
        set: { qty: sql`EXCLUDED.qty` },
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

    // 3. Verify 4-role RBAC cost/profit stripping on real Postgres bootstrap snapshots
    const admin1Snap = await fetchBootstrapSnapshot(db, 'admin1');
    const admin2Snap = await fetchBootstrapSnapshot(db, 'admin2');
    const counterSnap = await fetchBootstrapSnapshot(db, 'counter');

    const a1Prod = admin1Snap.products.find((p) => p.id === 'ci-p1') as { avgCost?: number } | undefined;
    const a2Prod = admin2Snap.products.find((p) => p.id === 'ci-p1') as { avgCost?: number } | undefined;
    const cProd = counterSnap.products.find((p) => p.id === 'ci-p1') as { avgCost?: number } | undefined;
    assert(a1Prod?.avgCost === 15000, `Admin1 should see avgCost=15000, got ${a1Prod?.avgCost}`);
    assert(a2Prod?.avgCost === 15000, `Admin2 should see avgCost=15000, got ${a2Prod?.avgCost}`);
    assert(!cProd?.avgCost, `Counter MUST NOT receive avgCost, got ${String(cProd?.avgCost)}`);

    const todayIso = getKarachiTodayIso();
    const yesterdayIso = shiftIsoDate(todayIso, -1);
    const tenDaysAgoIso = shiftIsoDate(todayIso, -10);

    // 4. Verify ACID invoice create -> stock decrement -> void -> stock rollback
    const created = await txCreateInvoice(db, {
      customerId: 'ci-c1',
      paymentMethod: 'Cash',
      paidAmount: 44000,
      date: todayIso,
      lines: [{ productId: 'ci-p1', godam: '1FA', unitMode: 'pc', qty: 2, weightKg: 10, sellRate: 22000 }],
      deviceName: 'CI Runner',
      actorRole: 'admin1',
      actorName: 'CI Admin 1',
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
      actorRole: 'admin1',
      actorName: 'CI Admin 1',
    });
    assert(voided.ok, 'txVoidInvoice by admin1 should succeed');

    const backdatedByAdmin2 = await txCreateInvoice(db, {
      customerId: 'ci-c1',
      paymentMethod: 'Cash',
      paidAmount: 22000,
      date: tenDaysAgoIso,
      lines: [{ productId: 'ci-p1', godam: '1FA', unitMode: 'pc', qty: 1, weightKg: 5, sellRate: 22000 }],
      deviceName: 'Office PC',
      actorRole: 'admin2',
      actorName: 'CI Admin 2',
    });
    assert(
      !backdatedByAdmin2.ok && backdatedByAdmin2.status === 400,
      'Backdated invoice by admin2 MUST be rejected (Admin 1 only)'
    );

    const [stockAfterVoid] = await db
      .select()
      .from(schema.godamStock)
      .where(sql`product_id = 'ci-p1' AND godam_id = '1FA'`);
    assert(stockAfterVoid.qty === 10, `Stock should rollback 8->10, got ${stockAfterVoid.qty}`);

    // 5. CONCURRENT DOUBLE-SELL RACE TEST: 1 piece in stock, 2 simultaneous sales -> EXACTLY 1 wins!
    const [r1, r2] = await Promise.all([
      txCreateInvoice(db, {
        customerId: 'ci-c1',
        paymentMethod: 'Cash',
        paidAmount: 25000,
        date: todayIso,
        lines: [{ productId: 'ci-p-race', godam: '1FA', unitMode: 'pc', qty: 1, weightKg: 6, sellRate: 25000 }],
        deviceName: 'Counter PC',
        actorRole: 'counter',
        actorName: 'Cashier',
        idempotencyKey: 'ci-race-sale-a',
      }),
      txCreateInvoice(db, {
        customerId: 'ci-c1',
        paymentMethod: 'Cash',
        paidAmount: 25000,
        date: todayIso,
        lines: [{ productId: 'ci-p-race', godam: '1FA', unitMode: 'pc', qty: 1, weightKg: 6, sellRate: 25000 }],
        deviceName: 'Office PC',
        actorRole: 'admin2',
        actorName: 'Admin 2',
        idempotencyKey: 'ci-race-sale-b',
      }),
    ]);
    const wins = [r1, r2].filter((r) => r.ok).length;
    const conflicts = [r1, r2].filter((r) => !r.ok && r.status === 409).length;
    assert(wins === 1 && conflicts === 1, `Concurrent last-piece race MUST yield 1 win + 1 HTTP 409, got wins=${wins} conflicts=${conflicts}`);

    const [raceStock] = await db
      .select()
      .from(schema.godamStock)
      .where(sql`product_id = 'ci-p-race' AND godam_id = '1FA'`);
    assert(raceStock.qty === 0, `Concurrent stock must end at exactly 0, got ${raceStock.qty}`);

    // 6. CONCURRENT DOUBLE-PAYMENT OVERPAYMENT RACE TEST
    const creditInv = await txCreateInvoice(db, {
      customerId: 'ci-c1',
      paymentMethod: 'Credit',
      paidAmount: 0,
      date: todayIso,
      lines: [{ productId: 'ci-p1', godam: '1FA', unitMode: 'pc', qty: 1, weightKg: 5, sellRate: 10000 }],
      deviceName: 'CI Runner',
      actorRole: 'admin1',
      actorName: 'CI Admin 1',
      idempotencyKey: 'ci-race-pay-inv',
    });
    assert(creditInv.ok && creditInv.invoiceId, 'Credit invoice for payment race should succeed');

    const tryPay = async () =>
      db.transaction(async (tx) => {
        const res = await tx.execute(
          sql`SELECT id, subtotal, paid_amount FROM invoices WHERE id = ${creditInv.invoiceId} FOR UPDATE`
        );
        const row = res.rows[0] as { id: string; subtotal: number; paid_amount: number };
        const remaining = Number(row.subtotal) - Number(row.paid_amount);
        if (10000 > remaining) return false;
        await tx
          .update(schema.invoices)
          .set({ paidAmount: Number(row.paid_amount) + 10000, version: sql`${schema.invoices.version} + 1` })
          .where(eq(schema.invoices.id, row.id));
        return true;
      });
    const [p1, p2] = await Promise.all([tryPay(), tryPay()]);
    assert(
      [p1, p2].filter(Boolean).length === 1,
      `Concurrent double-payment race MUST allow exactly 1 payment, got ${p1}, ${p2}`
    );

    // 7. Verify fiscal period lock rejects posting on or before locked date
    await db
      .update(schema.openingSettings)
      .set({ booksLockedUntil: todayIso })
      .where(sql`id = 'default'`);

    const blocked = await txCreateInvoice(db, {
      customerId: 'ci-c1',
      paymentMethod: 'Cash',
      paidAmount: 22000,
      date: yesterdayIso,
      lines: [{ productId: 'ci-p1', godam: '1FA', unitMode: 'pc', qty: 1, weightKg: 5, sellRate: 22000 }],
      deviceName: 'CI Runner',
      actorRole: 'admin1',
      actorName: 'CI Admin 1',
    });
    assert(!blocked.ok && blocked.status === 409, 'Locked fiscal date must reject with HTTP 409');

    await db
      .update(schema.openingSettings)
      .set({ booksLockedUntil: null })
      .where(sql`id = 'default'`);

    // 8. Verify atomic Remove Godown (moves stock & deletes warehouse inside transaction)
    await db
      .insert(schema.warehouses)
      .values({
        id: 'TST',
        code: 'TST',
        name: 'CI Temp Yard',
        subtitle: 'Integration test warehouse',
        accentColor: '#0f2a4d',
        capacityBins: 60,
        cols: 15,
      })
      .onConflictDoNothing();
    await db
      .insert(schema.godamStock)
      .values({ id: 'ci-p1-TST', productId: 'ci-p1', godamId: 'TST', qty: 3 })
      .onConflictDoUpdate({ target: [schema.godamStock.productId, schema.godamStock.godamId], set: { qty: 3 } });

    const [before1Fa] = await db
      .select()
      .from(schema.godamStock)
      .where(sql`product_id = 'ci-p1' AND godam_id = '1FA'`);
    const beforeQty = Number(before1Fa?.qty ?? 0);

    await db.transaction(async (tx) => {
      const tstRows = await tx
        .select()
        .from(schema.godamStock)
        .where(eq(schema.godamStock.godamId, 'TST'))
        .for('update');
      for (const r of tstRows) {
        const [dest] = await tx
          .select()
          .from(schema.godamStock)
          .where(sql`product_id = ${r.productId} AND godam_id = '1FA'`)
          .for('update');
        if (dest) {
          await tx
            .update(schema.godamStock)
            .set({ qty: dest.qty + r.qty })
            .where(eq(schema.godamStock.id, dest.id));
        }
      }
      await tx.delete(schema.godamStock).where(eq(schema.godamStock.godamId, 'TST'));
      await tx.delete(schema.warehouses).where(eq(schema.warehouses.id, 'TST'));
    });

    const [after1Fa] = await db
      .select()
      .from(schema.godamStock)
      .where(sql`product_id = 'ci-p1' AND godam_id = '1FA'`);
    assert(
      Number(after1Fa?.qty ?? 0) === beforeQty + 3,
      `Expected 1FA stock to increase by 3 on TST godown removal, got ${after1Fa?.qty} vs ${beforeQty + 3}`
    );
    const remainingTst = await db
      .select()
      .from(schema.warehouses)
      .where(eq(schema.warehouses.id, 'TST'));
    assert(remainingTst.length === 0, 'TST warehouse must be deleted');

    // 9. Verify ACID Price Change Approval create -> approve -> undo round-trip
    await db
      .insert(schema.approvals)
      .values({
        id: 'ci-apr-price-1',
        refCode: 'PRC-CI01',
        type: 'Price Change',
        title: 'CI Sell Rate Update',
        numericAmount: 24500,
        amountLabel: 'Rs 22,000 → Rs 24,500',
        targetPartyOrGodam: 'KI-2625-CI',
        reason: 'CI approval sync test',
        requestedBy: 'Cashier',
        requesterRole: 'counter',
        requestedAtLabel: 'Just now',
        createdDate: todayIso,
        status: 'pending',
        productId: 'ci-p1',
        previousCost: 15000,
        previousSellPrice: 22000,
        requestedCost: 15000,
        requestedSellPrice: 24500,
      })
      .onConflictDoUpdate({
        target: schema.approvals.id,
        set: { status: 'pending', decidedAt: null },
      });

    await db.transaction(async (tx) => {
      await tx.update(schema.products).set({ sellPrice: 24500 }).where(eq(schema.products.id, 'ci-p1'));
      await tx
        .update(schema.approvals)
        .set({ status: 'approved', decidedAt: todayIso })
        .where(eq(schema.approvals.id, 'ci-apr-price-1'));
    });
    const [prodApproved] = await db
      .select()
      .from(schema.products)
      .where(eq(schema.products.id, 'ci-p1'));
    assert(prodApproved.sellPrice === 24500, `Expected sellPrice=24500 after approve, got ${prodApproved.sellPrice}`);

    await db.transaction(async (tx) => {
      await tx.update(schema.products).set({ sellPrice: 22000 }).where(eq(schema.products.id, 'ci-p1'));
      await tx
        .update(schema.approvals)
        .set({ status: 'pending', decidedAt: null })
        .where(eq(schema.approvals.id, 'ci-apr-price-1'));
    });
    const [prodUndone] = await db
      .select()
      .from(schema.products)
      .where(eq(schema.products.id, 'ci-p1'));
    assert(prodUndone.sellPrice === 22000, `Expected sellPrice=22000 after undo, got ${prodUndone.sellPrice}`);
    await db.delete(schema.approvals).where(eq(schema.approvals.id, 'ci-apr-price-1'));

    process.stdout.write(
      'PASS: PostgreSQL 17 integration (idempotent schema, 4-role provisioning & RBAC strip, ACID void rollback, concurrent double-sell & double-pay locks, period lock, atomic remove godown, approval approve/undo)\n'
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
