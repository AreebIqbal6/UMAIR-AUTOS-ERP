import { randomUUID } from 'node:crypto';
import { desc, eq, sql } from 'drizzle-orm';
import type { ErpDatabase } from '../../db/index.js';
import {
  approvals,
  brands,
  customers,
  deviceTerminals,
  expenses,
  godamStock,
  invoiceLines,
  invoices,
  ledgerEntries,
  openingSettings,
  ownerAlerts,
  products,
  profilePermissions,
  receivingBatchLines,
  receivingBatches,
  shifts,
  stockBatches,
  suppliers,
  warehouses,
} from '../../db/schema.js';
import { generateSmartSku, getBrandInitialCode, INITIAL_WAREHOUSES } from '../../data/inventoryCatalog.js';
import { computeLineAmounts, computeWeightedAverageCost } from '../../engine/costing.js';
import { getProductMaxSellingPrice } from '../../engine/inventory.js';
import { computeInvoiceAgingSummary } from '../../engine/analytics.js';
import {
  BrandMeta,
  canSeeProfit,
  DEFAULT_PROFILE_VISIBILITY,
  GodamId,
  InvoiceLine,
  normalizeOperatorRole,
  OperatorRole,
  ProfileModuleKey,
  ProfileVisibilityConfig,
} from '../../schemas/erpSchemas.js';
import { emitOwnerAlert } from '../middleware/deviceContext.js';
import { getKarachiTodayIso } from '../../utils/date.js';

function makeServerId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

export interface AlternateGodamAvailability {
  godam: GodamId;
  qty: number;
}

export type ServerActionError = {
  ok: false;
  status: 400 | 404 | 409;
  error: string;
  alternateGodams?: AlternateGodamAvailability[];
};

export async function fetchBootstrapSnapshot(
  db: ErpDatabase,
  actorRoleRaw: OperatorRole | string = 'admin_1'
) {
  const actorRole = normalizeOperatorRole(actorRoleRaw);
  const [
    warehouseRows,
    brandRows,
    prodRows,
    stockRows,
    batchRows,
    custRows,
    supRows,
    invRows,
    invLineRows,
    ledgerRows,
    expenseRows,
    shiftRows,
    approvalRows,
    receivingBatchRows,
    receivingLineRows,
    openingRows,
    alertRows,
    deviceRows,
    permissionRows,
  ] = await Promise.all([
    db.select().from(warehouses),
    db.select().from(brands),
    db.select().from(products),
    db.select().from(godamStock),
    db.select().from(stockBatches).orderBy(desc(stockBatches.createdAt)),
    db.select().from(customers),
    db.select().from(suppliers),
    db.select().from(invoices).orderBy(desc(invoices.createdAt)),
    db.select().from(invoiceLines),
    db.select().from(ledgerEntries).orderBy(desc(ledgerEntries.createdAt)),
    db.select().from(expenses).orderBy(desc(expenses.createdAt)),
    db.select().from(shifts),
    db.select().from(approvals),
    db.select().from(receivingBatches).orderBy(desc(receivingBatches.createdAt)),
    db.select().from(receivingBatchLines),
    db.select().from(openingSettings).where(eq(openingSettings.id, 'default')),
    db.select().from(ownerAlerts).orderBy(desc(ownerAlerts.createdAt)).limit(60),
    db.select().from(deviceTerminals),
    db.select().from(profilePermissions),
  ]);

  const profileVisibility: Record<'admin_2' | 'accountant', ProfileVisibilityConfig> = {
    admin_2: {
      modules: { ...DEFAULT_PROFILE_VISIBILITY.admin_2.modules },
      viewProfitAndCost: DEFAULT_PROFILE_VISIBILITY.admin_2.viewProfitAndCost,
    },
    accountant: {
      modules: { ...DEFAULT_PROFILE_VISIBILITY.accountant.modules },
      viewProfitAndCost: DEFAULT_PROFILE_VISIBILITY.accountant.viewProfitAndCost,
    },
  };
  for (const row of permissionRows) {
    if (row.role === 'admin_2' || row.role === 'accountant') {
      try {
        const parsed = JSON.parse(row.modulesJson) as Record<ProfileModuleKey, boolean>;
        if (parsed && typeof parsed === 'object') {
          profileVisibility[row.role] = {
            modules: { ...DEFAULT_PROFILE_VISIBILITY[row.role].modules, ...parsed },
            viewProfitAndCost: row.canViewProfit,
          };
        }
      } catch {
        // keep default visibility
      }
    }
  }
  const canViewCostAndOwnerData = canSeeProfit(actorRole, profileVisibility);

  const resolvedWarehouses =
    warehouseRows.length > 0
      ? warehouseRows.map((w) => ({
          id: w.id,
          code: w.code,
          name: w.name,
          subtitle: w.subtitle,
          accentColor: w.accentColor,
          capacityBins: w.capacityBins,
          cols: w.cols,
        }))
      : INITIAL_WAREHOUSES;

  const hydratedProducts = prodRows.map((p) => {
    const stockMap: Record<GodamId, number> = Object.fromEntries(
      resolvedWarehouses.map((w) => [w.id, 0])
    );
    for (const st of stockRows) {
      if (st.productId === p.id) {
        stockMap[st.godamId] = st.qty;
      }
    }
    const batches = batchRows
      .filter((b) => b.productId === p.id)
      .map((b) => ({
        id: b.id,
        date: b.date,
        godam: b.godamId as GodamId,
        qty: b.qty,
        unitCost: b.unitCost,
      }));
    return {
      ...p,
      avgCost: canViewCostAndOwnerData ? p.avgCost : 0,
      rows: p.rows ?? undefined,
      finType: (p.finType as 'ZigZag' | 'Flat Fin' | null) ?? undefined,
      kgPerPc: Number(p.kgPerPc),
      stockByGodam: stockMap,
      batches: canViewCostAndOwnerData ? batches : [],
    };
  });

  const hydratedInvoices = invRows.map((inv) => ({
    ...inv,
    walkInName: inv.walkInName ?? undefined,
    comment: inv.comment ?? undefined,
    totalProfit: canViewCostAndOwnerData ? inv.totalProfit : 0,
    dueDate: inv.dueDate ?? undefined,
    lines: invLineRows
      .filter((l) => l.invoiceId === inv.id)
      .map((l) => ({
        productId: l.productId,
        productName: l.productName,
        brand: l.brand,
        size: l.size,
        godam: l.godamId as GodamId,
        unitMode: l.unitMode as 'pc' | 'kg',
        qty: l.qty,
        weightKg: Number(l.weightKg),
        sellRate: l.sellRate,
        avgCostSnapshot: canViewCostAndOwnerData ? l.avgCostSnapshot : 0,
        lineTotal: l.lineTotal,
        lineProfit: canViewCostAndOwnerData ? l.lineProfit : 0,
      })),
  }));

  const opening = openingRows[0] ?? {
    openingCash: 185000,
    openingBank: 420000,
    openingPayable: 115000,
    startDate: '2026-11-01',
  };

  const hydratedReceivingBatches = receivingBatchRows.map((rb) => ({
    id: rb.id,
    date: rb.date,
    supplierId: rb.supplierId ?? undefined,
    supplierName: rb.supplierName,
    godam: rb.godamId as GodamId,
    referenceNo: rb.referenceNo ?? undefined,
    note: rb.note ?? undefined,
    totalQty: rb.totalQty,
    totalCost: canViewCostAndOwnerData ? rb.totalCost : 0,
    lines: receivingLineRows
      .filter((rl) => rl.batchId === rb.id)
      .map((rl) => ({
        productId: rl.productId,
        sku: rl.sku,
        brand: rl.brand,
        productName: rl.productName,
        size: rl.size,
        qty: rl.qty,
        unitCost: canViewCostAndOwnerData ? rl.unitCost : 0,
        lineTotal: canViewCostAndOwnerData ? rl.lineTotal : 0,
      })),
  }));

  const brandConfigs: Record<string, BrandMeta> = {};
  for (const b of brandRows) {
    try {
      brandConfigs[b.name] = {
        name: b.name,
        code: b.code || getBrandInitialCode(b.name),
        finTypes: JSON.parse(b.finTypes) as BrandMeta['finTypes'],
        minRows: b.minRows,
        maxRows: b.maxRows,
        finRowConfig: b.finRowConfig ? (JSON.parse(b.finRowConfig) as BrandMeta['finRowConfig']) : {},
        sizes: JSON.parse(b.sizes) as string[],
      };
    } catch {
      brandConfigs[b.name] = {
        name: b.name,
        code: b.code || getBrandInitialCode(b.name),
        finTypes: ['ZigZag'],
        minRows: 2,
        maxRows: 8,
        finRowConfig: {},
        sizes: [],
      };
    }
  }

  return {
    warehouses: resolvedWarehouses,
    brands: brandRows.length > 0 ? brandRows.map((b) => b.name) : [...new Set(prodRows.map((p) => p.brand))].sort(),
    brandConfigs,
    profileVisibility,
    products: hydratedProducts,
    customers: custRows,
    suppliers: supRows,
    invoices: hydratedInvoices,
    ledgerEntries: ledgerRows,
    expenses: expenseRows,
    shifts: shiftRows,
    receivingBatches: hydratedReceivingBatches,
    approvals: approvalRows.map((a) => ({
      ...a,
      previousCost: canViewCostAndOwnerData ? (a.previousCost ?? undefined) : undefined,
      requestedCost: canViewCostAndOwnerData ? (a.requestedCost ?? undefined) : undefined,
    })),
    openingCash: canViewCostAndOwnerData ? opening.openingCash : 0,
    openingBank: canViewCostAndOwnerData ? opening.openingBank : 0,
    openingPayable: canViewCostAndOwnerData ? opening.openingPayable : 0,
    startDate: opening.startDate,
    ownerAlerts: canViewCostAndOwnerData
      ? alertRows.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
          refId: a.refId ?? undefined,
        }))
      : [],
    deviceTerminals: deviceRows.map((d) => ({
      ...d,
      assignedRole: normalizeOperatorRole(d.assignedRole),
      lastSeenAt: d.lastSeenAt.toISOString(),
    })),
    registeredDevices: deviceRows.map((d) => ({
      id: d.id,
      deviceName: d.deviceName,
      fingerprint: d.fingerprint ?? d.id,
      browserInfo: d.browserInfo ?? 'Counter Browser',
      assignedRole: normalizeOperatorRole(d.assignedRole),
      status: (d.status === 'pending' || d.status === 'revoked' ? d.status : 'active') as
        | 'active'
        | 'pending'
        | 'revoked',
      requestedBy: d.requestedBy ?? d.lastActorName,
      requestedAt: d.lastSeenAt.toISOString(),
      approvedBy: d.approvedBy ?? undefined,
      approvedAt: d.approvedAt?.toISOString(),
      lastSeenAt: d.lastSeenAt.toISOString(),
    })),
  };
}

/**
 * ACID Invoice Transaction:
 * Strictly rejects if any line lacks stock in its selected Godam (returning alternate Godams),
 * deducts locked Godam rows, writes Invoice + InvoiceLines + Ledger entries + Owner Device Alert.
 */
export async function txCreateInvoice(
  db: ErpDatabase,
  input: {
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
    deviceName: string;
    actorRole: OperatorRole;
    actorName: string;
    idempotencyKey?: string;
  }
) {
  return db.transaction(async (tx) => {
    if (input.actorRole !== 'admin_1' && input.date !== getKarachiTodayIso()) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'Invoice date is locked to today. Only ADMIN 1 can change invoice date.',
      };
    }
    if (input.idempotencyKey) {
      const existing = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.idempotencyKey, input.idempotencyKey));
      if (existing[0]) {
        return { ok: true as const, invoiceId: existing[0].id, deduplicated: true };
      }
    }

    const [customer] = await tx
      .select()
      .from(customers)
      .where(eq(customers.id, input.customerId));
    if (!customer) {
      return { ok: false as const, status: 404 as const, error: 'Customer not found' };
    }

    const builtLines: InvoiceLine[] = [];
    // Lock each distinct productId in deterministic sorted order to prevent concurrent deadlock,
    // and track running qty inside lockedStockByProduct so same-SKU multi-line bills never oversell.
    const uniqueProductIds = [...new Set(input.lines.map((l) => l.productId))].sort();
    const productById = new Map<string, typeof products.$inferSelect>();
    const lockedStockByProduct = new Map<
      string,
      Map<GodamId, { stockRowId: string; qty: number }>
    >();

    for (const pid of uniqueProductIds) {
      const [prod] = await tx.select().from(products).where(eq(products.id, pid));
      if (!prod) {
        return { ok: false as const, status: 404 as const, error: 'Selected product not found' };
      }
      productById.set(pid, prod);

      const stockResult = await tx.execute(
        sql`SELECT id, godam_id, qty FROM godam_stock WHERE product_id = ${pid} FOR UPDATE`
      );
      const rows = stockResult.rows as { id: string; godam_id: string; qty: number }[];
      const bayMap = new Map<GodamId, { stockRowId: string; qty: number }>();
      for (const r of rows) {
        bayMap.set(r.godam_id, { stockRowId: r.id, qty: Number(r.qty) });
      }
      lockedStockByProduct.set(pid, bayMap);
    }

    const updatedStockRows = new Map<string, number>();

    for (const line of input.lines) {
      const prod = productById.get(line.productId)!;
      const bayMap = lockedStockByProduct.get(line.productId)!;
      const targetRow = bayMap.get(line.godam);
      const avail = targetRow?.qty ?? 0;

      if (avail < line.qty || !targetRow) {
        const alternateGodams: AlternateGodamAvailability[] = [];
        for (const [gId, info] of bayMap.entries()) {
          if (gId !== line.godam && info.qty > 0) {
            alternateGodams.push({ godam: gId, qty: info.qty });
          }
        }
        return {
          ok: false as const,
          status: 409 as const,
          error: `Insufficient stock in ${line.godam} for ${prod.brand} ${prod.name}: requested ${line.qty}, available ${avail}.`,
          alternateGodams,
        };
      }

      targetRow.qty = avail - line.qty;
      updatedStockRows.set(targetRow.stockRowId, targetRow.qty);

      const amounts = computeLineAmounts({
        unitMode: line.unitMode,
        qty: line.qty,
        weightKg: line.weightKg,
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
        weightKg: line.weightKg,
        sellRate: line.sellRate,
        avgCostSnapshot: prod.avgCost,
        lineTotal: amounts.lineTotal,
        lineProfit: amounts.lineProfit,
      });
    }

    const subtotal = builtLines.reduce((s, l) => s + l.lineTotal, 0);
    const totalProfit = builtLines.reduce((s, l) => s + l.lineProfit, 0);
    const hasNamedWalkIn = customer.isWalking && Boolean(input.walkInName?.trim());
    const effectivePaid =
      (customer.isWalking && !hasNamedWalkIn) || input.paymentMethod !== 'Credit'
        ? input.paymentMethod === 'Credit'
          ? 0
          : Math.min(subtotal, input.paidAmount > 0 ? input.paidAmount : subtotal)
        : Math.min(subtotal, input.paidAmount);

    if (customer.isWalking && !hasNamedWalkIn && effectivePaid < subtotal) {
      return {
        ok: false as const,
        status: 400 as const,
        error:
          'Anonymous Walking Customer bills require full Cash or Bank payment. Enter buyer name for end-of-day pending payment.',
      };
    }

    for (const [stockRowId, newQty] of updatedStockRows.entries()) {
      await tx
        .update(godamStock)
        .set({ qty: newQty, updatedAt: new Date() })
        .where(eq(godamStock.id, stockRowId));
    }

    // Advisory lock guarantees sequential gap-free invoice IDs under concurrency
    await tx.execute(sql`SELECT pg_advisory_xact_lock(7042101)`);
    const maxRows = await tx.execute(
      sql`SELECT COALESCE(MAX(NULLIF(regexp_replace(id, '[^0-9]', '', 'g'), '')::int), 1044) AS max_num FROM invoices`
    );
    const nextNum = Number((maxRows.rows[0] as { max_num?: number })?.max_num ?? 1044) + 1;
    const invoiceId = `INV-${nextNum}`;

    await tx.insert(invoices).values({
      id: invoiceId,
      date: input.date,
      dueDate: input.paymentMethod === 'Credit' ? (input.dueDate ?? null) : null,
      customerId: customer.id,
      customerName: customer.name,
      walkInName: input.walkInName?.trim() || null,
      comment: input.comment?.trim() || null,
      isWalking: customer.isWalking,
      paymentMethod: input.paymentMethod,
      paidAmount: effectivePaid,
      subtotal,
      totalProfit,
      deviceName: input.deviceName,
      idempotencyKey: input.idempotencyKey ?? null,
    });

    for (let i = 0; i < builtLines.length; i++) {
      const l = builtLines[i];
      await tx.insert(invoiceLines).values({
        id: `${invoiceId}-L${i + 1}`,
        invoiceId,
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
      });
    }

    await tx.insert(ledgerEntries).values({
      id: makeServerId('lg-b'),
      date: input.date,
      partyId: customer.id,
      partyName: customer.name,
      partyType: customer.isWalking ? 'Walking' : 'Customer',
      entryType: 'Bill',
      method: customer.isWalking ? (input.paymentMethod === 'Bank' ? 'Bank' : 'Cash') : 'Ledger',
      debit: subtotal,
      credit: 0,
      note: `${invoiceId} · ${builtLines.map((l) => `${l.brand} (${l.godam})`).join(', ')}`,
      deviceName: input.deviceName,
    });

    if (effectivePaid > 0) {
      await tx.insert(ledgerEntries).values({
        id: makeServerId('lg-p'),
        date: input.date,
        partyId: customer.id,
        partyName: customer.name,
        partyType: customer.isWalking ? 'Walking' : 'Customer',
        entryType: 'Payment',
        method: input.paymentMethod === 'Bank' ? 'Bank' : 'Cash',
        debit: 0,
        credit: effectivePaid,
        note: `${invoiceId} · Immediate receipt`,
        deviceName: input.deviceName,
      });
    }

    await emitOwnerAlert(tx, {
      category: 'device_activity',
      severity: 'info',
      deviceName: input.deviceName,
      actorRole: input.actorRole,
      actorName: input.actorName,
      title: `${invoiceId} billed from ${input.deviceName}`,
      detail: `${customer.name} · Rs ${subtotal.toLocaleString()} (${input.paymentMethod})${
        input.dueDate ? ` · Due ${input.dueDate}` : ''
      }`,
      refId: invoiceId,
    });

    return { ok: true as const, invoiceId, deduplicated: false };
  });
}

export async function txAddStockIntake(
  db: ErpDatabase,
  input: {
    productId: string;
    godam: GodamId;
    qty: number;
    unitCost: number;
    date: string;
    deviceName: string;
    actorRole: OperatorRole;
    actorName: string;
  }
) {
  return db.transaction(async (tx) => {
    const prodRes = await tx.execute(
      sql`SELECT id, brand, name, avg_cost FROM products WHERE id = ${input.productId} FOR UPDATE`
    );
    const prod = prodRes.rows[0] as
      | { id: string; brand: string; name: string; avg_cost: number }
      | undefined;
    if (!prod) return { ok: false as const, status: 404 as const, error: 'Product not found' };

    const stockRes = await tx.execute(
      sql`SELECT id, godam_id, qty FROM godam_stock WHERE product_id = ${input.productId} FOR UPDATE`
    );
    const rows = stockRes.rows as { id: string; godam_id: string; qty: number }[];
    const currentTotal = rows.reduce((s, r) => s + Number(r.qty), 0);
    const newAvg = computeWeightedAverageCost(currentTotal, prod.avg_cost, input.qty, input.unitCost);

    await tx
      .update(products)
      .set({ avgCost: newAvg, updatedAt: new Date() })
      .where(eq(products.id, input.productId));

    const target = rows.find((r) => r.godam_id === input.godam);
    if (target) {
      await tx
        .update(godamStock)
        .set({ qty: Number(target.qty) + input.qty, updatedAt: new Date() })
        .where(eq(godamStock.id, target.id));
    } else {
      await tx.insert(godamStock).values({
        id: `${input.productId}-${input.godam}`,
        productId: input.productId,
        godamId: input.godam,
        qty: input.qty,
      });
    }

    await tx.insert(stockBatches).values({
      id: makeServerId('b'),
      productId: input.productId,
      date: input.date,
      godamId: input.godam,
      qty: input.qty,
      unitCost: input.unitCost,
      deviceName: input.deviceName,
    });

    await emitOwnerAlert(tx, {
      category: 'device_activity',
      severity: 'info',
      deviceName: input.deviceName,
      actorRole: input.actorRole,
      actorName: input.actorName,
      title: `Stock intake +${input.qty} into ${input.godam}`,
      detail: `${prod.brand} ${prod.name} · New Avg Rs ${newAvg.toLocaleString()}`,
      refId: prod.id,
    });

    return { ok: true as const, avgCost: newAvg };
  });
}

export async function txTransferGodam(
  db: ErpDatabase,
  input: {
    productId: string;
    fromGodam: GodamId;
    toGodam: GodamId;
    qty: number;
    deviceName: string;
    actorRole: OperatorRole;
    actorName: string;
  }
) {
  return db.transaction(async (tx) => {
    const [prod] = await tx.select().from(products).where(eq(products.id, input.productId));
    if (!prod) return { ok: false as const, status: 404 as const, error: 'Product not found' };

    const stockRes = await tx.execute(
      sql`SELECT id, godam_id, qty FROM godam_stock WHERE product_id = ${input.productId} FOR UPDATE`
    );
    const rows = stockRes.rows as { id: string; godam_id: string; qty: number }[];
    const fromRow = rows.find((r) => r.godam_id === input.fromGodam);
    const toRow = rows.find((r) => r.godam_id === input.toGodam);
    const avail = Number(fromRow?.qty ?? 0);

    if (avail < input.qty || !fromRow) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `Insufficient stock in ${input.fromGodam}: only ${avail} pcs available.`,
      };
    }

    await tx
      .update(godamStock)
      .set({ qty: avail - input.qty, updatedAt: new Date() })
      .where(eq(godamStock.id, fromRow.id));

    if (toRow) {
      await tx
        .update(godamStock)
        .set({ qty: Number(toRow.qty) + input.qty, updatedAt: new Date() })
        .where(eq(godamStock.id, toRow.id));
    } else {
      await tx.insert(godamStock).values({
        id: `${input.productId}-${input.toGodam}`,
        productId: input.productId,
        godamId: input.toGodam,
        qty: input.qty,
      });
    }

    await emitOwnerAlert(tx, {
      category: 'device_activity',
      severity: 'info',
      deviceName: input.deviceName,
      actorRole: input.actorRole,
      actorName: input.actorName,
      title: `Transfer ${input.qty} pcs (${input.fromGodam} -> ${input.toGodam})`,
      detail: `${prod.brand} ${prod.name}`,
      refId: prod.id,
    });

    return { ok: true as const };
  });
}

export async function txScanOverdueInvoices(db: ErpDatabase, referenceDate: string): Promise<number> {
  const [invRows, custRows, ledgerRows] = await Promise.all([
    db.select().from(invoices),
    db.select().from(customers),
    db.select().from(ledgerEntries),
  ]);

  const aging = computeInvoiceAgingSummary({
    invoices: invRows.map((i) => ({
      ...i,
      paymentMethod: i.paymentMethod as 'Cash' | 'Bank' | 'Credit',
      dueDate: i.dueDate ?? undefined,
      walkInName: i.walkInName ?? undefined,
      comment: i.comment ?? undefined,
      lines: [],
    })),
    customers: custRows.map((c) => ({
      ...c,
      phone: c.phone ?? undefined,
    })),
    ledgerEntries: ledgerRows.map((l) => ({
      ...l,
      partyType: l.partyType as 'Customer' | 'Walking' | 'Supplier',
      entryType: l.entryType as 'Opening' | 'Bill' | 'Payment' | 'Advance' | 'Payable',
      method: l.method as 'Cash' | 'Bank' | 'Ledger',
    })),
    referenceDate,
  });

  let created = 0;
  for (const inv of invRows) {
    if (inv.paymentMethod !== 'Credit' || !inv.dueDate || inv.dueDate >= referenceDate) continue;
    const dueLeft = aging.invoiceStatuses[inv.id]?.balanceDue ?? 0;
    if (dueLeft <= 0) continue;

    await emitOwnerAlert(db, {
      category: 'overdue_payment',
      severity: 'critical',
      deviceName: 'Automated Due Monitor',
      actorRole: 'admin_1',
      actorName: 'Scheduler',
      title: `Overdue Payment · ${inv.customerName}`,
      detail: `${inv.id} due on ${inv.dueDate} · Balance Rs ${dueLeft.toLocaleString()}`,
      refId: inv.id,
      idempotencyKey: `overdue:${inv.id}:${referenceDate}`,
    });
    created += 1;
  }
  return created;
}

export async function txReceiveBatchInvoice(
  db: ErpDatabase,
  input: {
    supplierId?: string;
    supplierName: string;
    godam: GodamId;
    date: string;
    referenceNo?: string;
    note?: string;
    lines: { productId: string; qty: number; unitCost: number }[];
    deviceName: string;
    actorRole: OperatorRole;
    actorName: string;
  }
) {
  return db.transaction(async (tx) => {
    const uniqueIds = [...new Set(input.lines.map((l) => l.productId))].sort();
    const prodById = new Map<string, { id: string; sku: string; brand: string; name: string; size: string; avgCost: number }>();
    const totalByProduct = new Map<string, number>();
    const godamRowByProduct = new Map<string, { id: string; qty: number } | undefined>();

    for (const pid of uniqueIds) {
      const prodRes = await tx.execute(
        sql`SELECT id, sku, brand, name, size, avg_cost FROM products WHERE id = ${pid} FOR UPDATE`
      );
      const prod = prodRes.rows[0] as
        | { id: string; sku: string; brand: string; name: string; size: string; avg_cost: number }
        | undefined;
      if (!prod) {
        return { ok: false as const, status: 404 as const, error: `Product ${pid} not found` };
      }
      prodById.set(pid, { ...prod, avgCost: Number(prod.avg_cost) });

      const stockRes = await tx.execute(
        sql`SELECT id, godam_id, qty FROM godam_stock WHERE product_id = ${pid} FOR UPDATE`
      );
      const rows = stockRes.rows as { id: string; godam_id: string; qty: number }[];
      totalByProduct.set(
        pid,
        rows.reduce((s, r) => s + Number(r.qty), 0)
      );
      const targetRow = rows.find((r) => r.godam_id === input.godam);
      godamRowByProduct.set(pid, targetRow ? { id: targetRow.id, qty: Number(targetRow.qty) } : undefined);
    }

    await tx.execute(sql`SELECT pg_advisory_xact_lock(7042102)`);
    const maxRes = await tx.execute(
      sql`SELECT COALESCE(MAX(NULLIF(regexp_replace(id, '[^0-9]', '', 'g'), '')::int), 1000) AS max_num FROM receiving_batches`
    );
    const nextNum = Number((maxRes.rows[0] as { max_num?: number })?.max_num ?? 1000) + 1;
    const batchId = `RCV-${nextNum}`;

    let totalQty = 0;
    let totalCost = 0;
    const batchLinesPayload: {
      id: string;
      batchId: string;
      productId: string;
      sku: string;
      brand: string;
      productName: string;
      size: string;
      qty: number;
      unitCost: number;
      lineTotal: number;
    }[] = [];

    for (let idx = 0; idx < input.lines.length; idx += 1) {
      const l = input.lines[idx];
      const prod = prodById.get(l.productId)!;
      const curTotal = totalByProduct.get(prod.id) ?? 0;
      const newAvg = computeWeightedAverageCost(curTotal, prod.avgCost, l.qty, l.unitCost);
      prod.avgCost = newAvg;
      totalByProduct.set(prod.id, curTotal + l.qty);

      await tx
        .update(products)
        .set({ avgCost: newAvg, updatedAt: new Date() })
        .where(eq(products.id, prod.id));

      const existingRow = godamRowByProduct.get(prod.id);
      if (existingRow) {
        existingRow.qty += l.qty;
        await tx
          .update(godamStock)
          .set({ qty: existingRow.qty, updatedAt: new Date() })
          .where(eq(godamStock.id, existingRow.id));
      } else {
        const newRowId = `${prod.id}-${input.godam}`;
        godamRowByProduct.set(prod.id, { id: newRowId, qty: l.qty });
        await tx.insert(godamStock).values({
          id: newRowId,
          productId: prod.id,
          godamId: input.godam,
          qty: l.qty,
        });
      }

      await tx.insert(stockBatches).values({
        id: makeServerId('b'),
        productId: prod.id,
        date: input.date,
        godamId: input.godam,
        qty: l.qty,
        unitCost: l.unitCost,
        deviceName: input.deviceName,
      });

      const lineTotal = Math.round(l.qty * l.unitCost);
      totalQty += l.qty;
      totalCost += lineTotal;
      batchLinesPayload.push({
        id: `${batchId}-L${idx + 1}`,
        batchId,
        productId: prod.id,
        sku: prod.sku,
        brand: prod.brand,
        productName: prod.name,
        size: prod.size,
        qty: l.qty,
        unitCost: l.unitCost,
        lineTotal,
      });
    }

    await tx.insert(receivingBatches).values({
      id: batchId,
      date: input.date,
      supplierId: input.supplierId ?? null,
      supplierName: input.supplierName,
      godamId: input.godam,
      referenceNo: input.referenceNo ?? null,
      note: input.note ?? null,
      totalQty,
      totalCost,
    });
    if (batchLinesPayload.length > 0) {
      await tx.insert(receivingBatchLines).values(batchLinesPayload);
    }

    if (input.supplierId) {
      await tx
        .update(suppliers)
        .set({ totalBilled: sql`${suppliers.totalBilled} + ${totalCost}` })
        .where(eq(suppliers.id, input.supplierId));
      await tx.insert(ledgerEntries).values({
        id: makeServerId('lg-rcvb'),
        date: input.date,
        partyId: input.supplierId,
        partyName: input.supplierName,
        partyType: 'Supplier',
        entryType: 'Bill',
        method: 'Ledger',
        debit: 0,
        credit: totalCost,
        note: `${batchId}${input.referenceNo ? ` (${input.referenceNo})` : ''} · ${totalQty} pcs -> ${input.godam}`,
        deviceName: input.deviceName,
      });
    }

    await emitOwnerAlert(tx, {
      category: 'device_activity',
      severity: 'info',
      deviceName: input.deviceName,
      actorRole: input.actorRole,
      actorName: input.actorName,
      title: `${batchId} received +${totalQty} pcs -> ${input.godam}`,
      detail: `${input.supplierName} · Rs ${totalCost.toLocaleString()}`,
      refId: batchId,
    });

    return { ok: true as const, batchId, totalQty, totalCost };
  });
}

export async function txLedgerAdjustment(
  db: ErpDatabase,
  input: {
    customerId: string;
    entryType: 'Loan' | 'Cash Reversal';
    method: 'Cash' | 'Bank';
    amount: number;
    date: string;
    note: string;
    deviceName: string;
    actorRole: OperatorRole;
    actorName: string;
  }
) {
  return db.transaction(async (tx) => {
    const [cust] = await tx.select().from(customers).where(eq(customers.id, input.customerId));
    if (!cust) {
      return { ok: false as const, status: 404 as const, error: 'Customer not found' };
    }
    const id = makeServerId('LED');
    await tx.insert(ledgerEntries).values({
      id,
      date: input.date,
      partyId: cust.id,
      partyName: cust.name,
      partyType: cust.isWalking ? 'Walking' : 'Customer',
      entryType: input.entryType,
      method: input.method,
      debit: input.amount,
      credit: 0,
      note: input.note,
      deviceName: input.deviceName,
    });
    await emitOwnerAlert(tx, {
      category: 'device_activity',
      severity: 'info',
      deviceName: input.deviceName,
      actorRole: input.actorRole,
      actorName: input.actorName,
      title: `${input.entryType} · ${cust.name}`,
      detail: `${input.method} Rs ${input.amount.toLocaleString()} · ${input.note}`,
      refId: id,
    });
    return { ok: true as const, id };
  });
}

export async function txProcessReturn(
  db: ErpDatabase,
  input: {
    invoiceId?: string;
    customerId?: string;
    walkInName?: string;
    productId: string;
    godam: GodamId;
    qty: number;
    returnUnitAmount?: number;
    refundMethod?: 'Ledger' | 'Cash' | 'Bank';
    condition: 'Fresh' | 'Leak / Claim';
    note: string;
    date: string;
    deviceName: string;
    actorRole: OperatorRole;
    actorName: string;
  }
) {
  return db.transaction(async (tx) => {
    const inv = input.invoiceId
      ? (await tx.select().from(invoices).where(eq(invoices.id, input.invoiceId)))[0]
      : undefined;
    if (input.invoiceId && !inv) {
      return { ok: false as const, status: 404 as const, error: `Invoice ${input.invoiceId} not found.` };
    }
    const invLines = inv
      ? await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, inv.id))
      : [];
    const origLine = inv ? invLines.find((l) => l.productId === input.productId) : undefined;
    if (inv && !origLine) {
      return {
        ok: false as const,
        status: 400 as const,
        error: `Product ${input.productId} is not on ${inv.id}.`,
      };
    }
    if (origLine && input.qty > origLine.qty) {
      return {
        ok: false as const,
        status: 400 as const,
        error: `Cannot return ${input.qty} pcs — only ${origLine.qty} pcs billed on ${inv!.id}.`,
      };
    }
    const resolvedCustId = inv?.customerId ?? input.customerId;
    if (!resolvedCustId) {
      return { ok: false as const, status: 400 as const, error: 'Select an invoice or customer party for return.' };
    }
    const [cust] = await tx.select().from(customers).where(eq(customers.id, resolvedCustId));
    if (!cust) {
      return { ok: false as const, status: 404 as const, error: 'Customer party not found.' };
    }
    const [prod] = await tx.select().from(products).where(eq(products.id, input.productId));
    if (!prod) {
      return { ok: false as const, status: 404 as const, error: 'Product not found.' };
    }

    const allInv = await tx.select().from(invoices);
    const allLines = await tx.select().from(invoiceLines);
    const hydratedForMax = allInv.map((i) => ({
      ...i,
      dueDate: i.dueDate ?? undefined,
      walkInName: i.walkInName ?? undefined,
      comment: i.comment ?? undefined,
      paymentMethod: i.paymentMethod as 'Cash' | 'Bank' | 'Credit',
      lines: allLines
        .filter((l) => l.invoiceId === i.id)
        .map((l) => ({
          productId: l.productId,
          productName: l.productName,
          brand: l.brand,
          size: l.size,
          godam: l.godamId,
          unitMode: l.unitMode as 'pc' | 'kg',
          qty: l.qty,
          weightKg: Number(l.weightKg),
          sellRate: l.sellRate,
          avgCostSnapshot: l.avgCostSnapshot,
          lineTotal: l.lineTotal,
          lineProfit: l.lineProfit,
        })),
    }));
    const maxSold = Math.max(
      origLine?.sellRate ?? 0,
      getProductMaxSellingPrice(hydratedForMax, { id: prod.id, sellPrice: prod.sellPrice })
    );
    const enteredRate = input.returnUnitAmount ?? maxSold;
    if (maxSold > 0 && enteredRate > maxSold) {
      return {
        ok: false as const,
        status: 400 as const,
        error: `Recheck amount: Rs ${enteredRate.toLocaleString()} exceeds max sold price (Rs ${maxSold.toLocaleString()}).`,
      };
    }

    const refundCredit = Math.round(enteredRate * input.qty);
    let targetReturnProductId = prod.id;
    if (input.condition === 'Leak / Claim' && !/\b(scrap|leak)\b/i.test(prod.name)) {
      const scrapName = `${prod.name} Scrap / Leak`;
      const allProds = await tx.select({ id: products.id, brand: products.brand, name: products.name, sku: products.sku }).from(products);
      const existingScrap = allProds.find(
        (p) =>
          p.brand.toLowerCase() === prod.brand.toLowerCase() &&
          p.name.toLowerCase() === scrapName.toLowerCase()
      );
      if (existingScrap) {
        targetReturnProductId = existingScrap.id;
      } else {
        targetReturnProductId = makeServerId('p');
        const usedSkus = new Set(allProds.map((p) => p.sku.toUpperCase()));
        await tx.insert(products).values({
          id: targetReturnProductId,
          sku: generateSmartSku(prod.brand, scrapName, usedSkus),
          brand: prod.brand,
          name: scrapName,
          category: 'Scrap',
          size: prod.size,
          rows: prod.rows,
          unitMode: prod.unitMode,
          avgCost: 0,
          sellPrice: 0,
          kgPerPc: prod.kgPerPc,
          reorderPoint: 0,
        });
      }
    }

    const stockRes = await tx.execute(
      sql`SELECT id, qty FROM godam_stock WHERE product_id = ${targetReturnProductId} AND godam_id = ${input.godam} FOR UPDATE`
    );
    const existingRow = stockRes.rows[0] as { id: string; qty: number } | undefined;
    if (existingRow) {
      await tx
        .update(godamStock)
        .set({ qty: Number(existingRow.qty) + input.qty, updatedAt: new Date() })
        .where(eq(godamStock.id, existingRow.id));
    } else {
      await tx.insert(godamStock).values({
        id: `${targetReturnProductId}-${input.godam}`,
        productId: targetReturnProductId,
        godamId: input.godam,
        qty: input.qty,
      });
    }

    const refundMethod = input.refundMethod ?? 'Ledger';
    const ledId = makeServerId('RET');
    const resolvedPartyName =
      inv?.customerName ??
      (cust.isWalking && input.walkInName?.trim()
        ? `${cust.name} — ${input.walkInName.trim()}`
        : cust.name);
    await tx.insert(ledgerEntries).values({
      id: ledId,
      date: input.date,
      partyId: cust.id,
      partyName: resolvedPartyName,
      partyType: cust.isWalking ? 'Walking' : 'Customer',
      entryType: 'Return',
      method: refundMethod,
      debit: 0,
      credit: refundCredit,
      note: `Return ${input.qty}x ${prod.name} (${input.condition}) · ${inv ? inv.id : 'Direct'}${input.note ? ` · ${input.note}` : ''}`,
      deviceName: input.deviceName,
    });

    await emitOwnerAlert(tx, {
      category: 'device_activity',
      severity: 'info',
      deviceName: input.deviceName,
      actorRole: input.actorRole,
      actorName: input.actorName,
      title: `Return ${inv ? inv.id : cust.name} · ${prod.name}`,
      detail: `${input.qty} pcs (${input.condition}) · ${refundMethod} Rs ${refundCredit.toLocaleString()}`,
      refId: ledId,
    });

    return { ok: true as const, refundCredit, id: ledId };
  });
}
