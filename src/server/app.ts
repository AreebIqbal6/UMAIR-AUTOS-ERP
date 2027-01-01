import { createHash, randomUUID } from 'node:crypto';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { ensureErpSchema, ensureOperatorAccounts, isSchemaReady } from '../db/ensureSchema.js';
import { type ErpDatabase, getDb, isDatabaseConfigured } from '../db/index.js';
import { getAuth } from '../db/auth.js';
import {
  account,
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
  ownerAlerts,
  products,
  profilePermissions,
  session,
  shifts,
  shopSettings,
  suppliers,
  user,
  warehouses,
} from '../db/schema.js';
import { computeCashDrawerSummary, computeCustomerBalance } from '../engine/ledger.js';
import { formatLockedPeriodError, isDateLocked } from '../engine/doubleEntry.js';
import { generateSmartSku, getBrandInitialCode } from '../data/inventoryCatalog.js';
import {
  BankAccountSchema,
  BulkUpdatePricingSchema,
  CreateApprovalSchema,
  CreateBrandSchema,
  CreateCustomerSchema,
  CreateInvoiceSchema,
  CreateProductSchema,
  CreateReceivingBatchSchema,
  CreateSupplierSchema,
  CreateWarehouseSchema,
  RemoveWarehouseSchema,
  DecideApprovalSchema,
  DecideDeviceSchema,
  ExpenseEntrySchema,
  FullErpBackupSchema,
  LedgerAdjustmentSchema,
  LedgerEntry,
  OpeningBalanceSchema,
  OpeningStockUpdateSchema,
  PaymentEntrySchema,
  ProcessReturnSchema,
  RequestDeviceAccessSchema,
  ShiftClosingSchema,
  ShopSettingsSchema,
  StockIntakeSchema,
  SupplierPaymentSchema,
  TransferStockSchema,
  UpdateProfilePermissionsSchema,
  UpdateSupplierSchema,
  UpdateUserPasswordSchema,
  VoidDocumentSchema,
} from '../schemas/erpSchemas.js';
import { getKarachiTodayIso } from '../utils/date.js';
import {
  emitOwnerAlert,
  type RequestActorContext,
  requireAuthenticatedOperator,
  requireRoles,
} from './middleware/deviceContext.js';
import {
  createObservabilityMiddleware,
  getRequestId,
  logStructuredEvent,
} from './middleware/observability.js';
import {
  getAllowedOrigins,
  isTrustedRequestOrigin,
  rateLimit,
  requireTrustedOrigin,
  sanitizeIdempotencyId,
  TAURI_ORIGINS,
  timingSafeBearerMatch,
} from './middleware/security.js';
export { isTrustedRequestOrigin };
import {
  fetchBootstrapSnapshot,
  logServerAudit,
  txAddStockIntake,
  txCreateInvoice,
  txLedgerAdjustment,
  txPostDraftInvoice,
  txProcessReturn,
  txReceiveBatchInvoice,
  txScanOverdueInvoices,
  txTransferGodam,
  txVoidExpense,
  txVoidInvoice,
  txVoidTransfer,
} from './services/erpTransactions.js';

type AppVariables = {
  actor: RequestActorContext;
  db: ErpDatabase;
  reqId: string;
};

type AppContext = Context<{ Variables: AppVariables }>;

async function parseBody<T>(req: Request, schema: z.ZodType<T>) {
  try {
    const raw = await req.json();
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false as const,
        error: parsed.error.issues[0]?.message ?? 'Invalid request payload',
      };
    }
    return { ok: true as const, data: parsed.data };
  } catch {
    return { ok: false as const, error: 'Malformed JSON body' };
  }
}

export function createErpApp() {
  const app = new Hono<{ Variables: AppVariables }>().basePath('/api');

  app.use('/*', createObservabilityMiddleware());

  app.onError((err, c) => {
    const reqId = getRequestId(c);
    logStructuredEvent({
      ts: new Date().toISOString(),
      level: 'error',
      reqId,
      method: c.req.method,
      path: c.req.path,
      status: 500,
      durationMs: 0,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return c.json({ ok: false, error: 'Internal server error', requestId: reqId }, 500);
  });

  const standardBodyLimit = bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) => c.json({ ok: false, error: 'Request payload too large (1 MB max)' }, 413),
  });
  const imageUploadBodyLimit = bodyLimit({
    maxSize: 7 * 1024 * 1024,
    onError: (c) => c.json({ ok: false, error: 'Image upload too large (5 MB max)' }, 413),
  });

  app.use('/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    c.header('Pragma', 'no-cache');
  });

  app.use('/*', async (c, next) => {
    if (c.req.path === '/api/erp/brands/extract-image') {
      return imageUploadBodyLimit(c, next);
    }
    return standardBodyLimit(c, next);
  });

  app.use(
    '/*',
    cors({
      origin: (origin) => {
        if (!origin) return '';
        return getAllowedOrigins().includes(origin) ? origin : '';
      },
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: [
        'Content-Type',
        'Authorization',
        'X-Device-Name',
        'Idempotency-Key',
        'X-Request-Id',
        'If-None-Match',
      ],
      exposeHeaders: ['X-Request-Id', 'set-auth-token', 'ETag'],
      credentials: true,
    })
  );

  // Health & DB readiness probe (triggers idempotent schema self-healing when DB is connected)
  app.get('/health', async (c) => {
    const dbConfigured = isDatabaseConfigured();
    let schemaReady = !dbConfigured;
    let dbLatencyMs: number | undefined;
    if (dbConfigured) {
      const db = getDb();
      if (db) {
        const started = Date.now();
        try {
          await ensureErpSchema(db);
          await ensureOperatorAccounts(db).catch((err) => {
            logStructuredEvent({
              ts: new Date().toISOString(),
              level: 'warn',
              reqId: getRequestId(c),
              method: 'GET',
              path: '/api/health',
              status: 200,
              durationMs: Date.now() - started,
              error: `Account ensure skipped: ${err instanceof Error ? err.message : 'unknown'}`,
            });
          });
          schemaReady = isSchemaReady();
          dbLatencyMs = Date.now() - started;
        } catch (err) {
          const causeMsg =
            err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : '';
          logStructuredEvent({
            ts: new Date().toISOString(),
            level: 'error',
            reqId: getRequestId(c),
            method: 'GET',
            path: '/api/health',
            status: 503,
            durationMs: Date.now() - started,
            error: `${err instanceof Error ? err.message : 'Schema check failed'}${causeMsg}`,
          });
          return c.json(
            {
              ok: false,
              service: 'umair-autos-erp',
              mode: 'neon-postgres',
              schemaReady: false,
              timestamp: new Date().toISOString(),
            },
            503
          );
        }
      }
    }
    return c.json({
      ok: true,
      service: 'umair-autos-erp',
      mode: dbConfigured ? 'neon-postgres' : 'standalone-local',
      schemaReady,
      ...(dbLatencyMs !== undefined ? { dbLatencyMs } : {}),
      timestamp: new Date().toISOString(),
    });
  });

  // Better Auth handler (tightened login rate limit: 15 req / 60s)
  app.use('/auth/*', rateLimit(15, 60_000));
  app.all('/auth/*', async (c) => {
    const db = getDb();
    if (db) {
      await ensureErpSchema(db).catch(() => {});
      await ensureOperatorAccounts(db).catch(() => {});
    }
    const auth = getAuth();
    if (!auth) {
      return c.json(
        { ok: false, error: 'Better Auth requires DATABASE_URL & BETTER_AUTH_SECRET.' },
        503
      );
    }
    const authRes = await auth.handler(c.req.raw);
    const reqOrigin = c.req.header('origin') ?? '';
    if (TAURI_ORIGINS.includes(reqOrigin)) {
      const headers = new Headers(authRes.headers);
      const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
      const rawCookies =
        typeof getSetCookie === 'function'
          ? getSetCookie.call(headers)
          : headers.get('set-cookie')
            ? [headers.get('set-cookie')!]
            : [];
      if (rawCookies.length > 0) {
        headers.delete('set-cookie');
        for (const cookie of rawCookies) {
          let rewritten = cookie.replace(/;\s*SameSite=Lax/gi, '; SameSite=None; Partitioned');
          if (!/;\s*Secure\b/i.test(rewritten)) {
            rewritten += '; Secure';
          }
          headers.append('set-cookie', rewritten);
        }
      }
      return new Response(authRes.body, {
        status: authRes.status,
        statusText: authRes.statusText,
        headers,
      });
    }
    return authRes;
  });

  // Cron trigger for overdue due-date scan (timing-safe CRON_SECRET verification)
  app.post('/cron/overdue-scan', async (c) => {
    const secret = process.env.CRON_SECRET;
    const authHeader = c.req.header('authorization');
    if (!timingSafeBearerMatch(authHeader, secret)) {
      return c.json({ ok: false, error: 'Unauthorized cron trigger' }, 401);
    }
    const db = getDb();
    if (!db) {
      return c.json({ ok: false, error: 'Database not configured' }, 503);
    }
    const today = getKarachiTodayIso();
    const scannedAlerts = await txScanOverdueInvoices(db, today);
    return c.json({ ok: true, date: today, alertsGenerated: scannedAlerts });
  });

  // Protected ERP API namespace (origin-guarded, rate limited + authenticated)
  const erp = new Hono<{ Variables: AppVariables }>();
  erp.use('*', rateLimit(300, 60_000));
  erp.use('*', requireTrustedOrigin());
  erp.use('*', requireAuthenticatedOperator);

  erp.get('/bootstrap', async (c) => {
    const db = c.get('db');
    const actor = c.get('actor');
    const snapshot = await fetchBootstrapSnapshot(db, actor.role);
    const body = JSON.stringify({ ok: true, data: snapshot });
    const etag = `W/"${createHash('sha256').update(body).digest('hex').slice(0, 20)}"`;
    c.header('ETag', etag);
    const ifNoneMatch = c.req.header('if-none-match');
    if (ifNoneMatch && ifNoneMatch.trim() === etag) {
      return c.body(null, 304);
    }
    return c.body(body, 200, { 'Content-Type': 'application/json; charset=utf-8' });
  });

  erp.post('/invoices', requireRoles('admin1', 'admin2', 'counter'), async (c) => {
    const parsed = await parseBody(c.req.raw, CreateInvoiceSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const actor = c.get('actor');
    const result = await txCreateInvoice(db, {
      ...parsed.data,
      paymentMethod: parsed.data.paymentMethod as 'Cash' | 'Bank' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa' | 'Credit',
      deviceName: actor.deviceName,
      actorRole: actor.role,
      actorName: actor.userName,
      idempotencyKey: c.req.header('idempotency-key'),
    });

    if (!result.ok) {
      return c.json(result, result.status);
    }
    return c.json(result, 201);
  });

  erp.post('/invoices/post', requireRoles('admin1', 'admin2', 'counter'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { invoiceId?: string } | null;
    if (!raw?.invoiceId) {
      return c.json({ ok: false, error: 'Invoice ID is required' }, 400);
    }
    const actor = c.get('actor');
    const result = await txPostDraftInvoice(c.get('db'), {
      invoiceId: raw.invoiceId,
      deviceName: actor.deviceName,
      actorRole: actor.role,
      actorName: actor.userName,
    });
    if (!result.ok) return c.json(result, result.status);
    return c.json(result, 200);
  });

  erp.post('/invoices/void', requireRoles('admin1'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { invoiceId?: string; reason?: unknown } | null;
    const parsed = VoidDocumentSchema.safeParse({ reason: raw?.reason });
    if (!raw?.invoiceId || !parsed.success) {
      return c.json({ ok: false, error: 'Invoice ID and reason are required' }, 400);
    }
    const actor = c.get('actor');
    const result = await txVoidInvoice(c.get('db'), {
      invoiceId: raw.invoiceId,
      reason: parsed.data.reason,
      deviceName: actor.deviceName,
      actorRole: actor.role,
      actorName: actor.userName,
    });
    if (!result.ok) return c.json(result, result.status);
    return c.json(result, 200);
  });

  erp.post('/intake', requireRoles('admin1', 'admin2'), async (c) => {
    const parsed = await parseBody(c.req.raw, StockIntakeSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const actor = c.get('actor');
    const result = await txAddStockIntake(db, {
      ...parsed.data,
      deviceName: actor.deviceName,
      actorRole: actor.role,
      actorName: actor.userName,
    });
    if (!result.ok) return c.json(result, result.status);
    return c.json(result, 200);
  });

  erp.post('/transfer', requireRoles('admin1', 'admin2'), async (c) => {
    const parsed = await parseBody(c.req.raw, TransferStockSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const actor = c.get('actor');
    const result = await txTransferGodam(db, {
      ...parsed.data,
      deviceName: actor.deviceName,
      actorRole: actor.role,
      actorName: actor.userName,
    });
    if (!result.ok) return c.json(result, result.status);
    return c.json(result, 200);
  });

  erp.post('/transfers/void', requireRoles('admin1'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { transferId?: string; reason?: unknown } | null;
    const parsed = VoidDocumentSchema.safeParse({ reason: raw?.reason });
    if (!raw?.transferId || !parsed.success) {
      return c.json({ ok: false, error: 'Transfer ID and reason are required' }, 400);
    }
    const actor = c.get('actor');
    const result = await txVoidTransfer(c.get('db'), {
      transferId: raw.transferId,
      reason: parsed.data.reason,
      deviceName: actor.deviceName,
      actorRole: actor.role,
      actorName: actor.userName,
    });
    if (!result.ok) return c.json(result, result.status);
    return c.json(result, 200);
  });

  erp.post('/payments', requireRoles('admin1', 'admin2', 'accountant', 'counter'), async (c) => {
    const parsed = await parseBody(c.req.raw, PaymentEntrySchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, parsed.data.customerId));
    if (!customer) return c.json({ ok: false, error: 'Customer not found' }, 404);

    const actor = c.get('actor');
    const idemKey = c.req.header('idempotency-key') || null;
    const baseMethod: 'Cash' | 'Bank' = parsed.data.method === 'Cash' ? 'Cash' : 'Bank';
    if (actor.role === 'counter' && baseMethod !== 'Cash') {
      return c.json({ ok: false, error: 'Cashier can record Cash receipts only.' }, 403);
    }

    const result = await db.transaction(async (tx) => {
      // Lock customer row first so simultaneous Office + Counter payments serialize cleanly
      await tx.execute(sql`SELECT id FROM customers WHERE id = ${customer.id} FOR UPDATE`);

      if (idemKey) {
        const dup = await tx
          .select({ id: ledgerEntries.id })
          .from(ledgerEntries)
          .where(eq(ledgerEntries.idempotencyKey, idemKey));
        if (dup[0]) {
          return { ok: true as const, id: dup[0].id, deduplicated: true };
        }
      }

      const [openRow] = await tx
        .select({ booksLockedUntil: openingSettings.booksLockedUntil })
        .from(openingSettings)
        .where(eq(openingSettings.id, 'default'));
      if (isDateLocked(parsed.data.date, openRow?.booksLockedUntil)) {
        return {
          ok: false as const,
          status: 409 as const,
          error: formatLockedPeriodError(openRow!.booksLockedUntil!),
        };
      }

      if (parsed.data.invoiceId) {
        const invRes = await tx.execute(
          sql`SELECT id, subtotal, paid_amount, status FROM invoices WHERE id = ${parsed.data.invoiceId} FOR UPDATE`
        );
        const inv = invRes.rows[0] as
          | { id: string; subtotal: number; paid_amount: number; status: string }
          | undefined;
        if (!inv || inv.status === 'void' || inv.status === 'draft') {
          return { ok: false as const, status: 404 as const, error: 'Valid posted invoice not found' };
        }
        const remaining = Math.max(0, Number(inv.subtotal) - Number(inv.paid_amount));
        if (parsed.data.amount > remaining) {
          return {
            ok: false as const,
            status: 409 as const,
            error: `Overpayment blocked: Rs ${parsed.data.amount.toLocaleString()} exceeds due Rs ${remaining.toLocaleString()}.`,
          };
        }
        await tx
          .update(invoices)
          .set({
            paidAmount: Number(inv.paid_amount) + parsed.data.amount,
            version: sql`${invoices.version} + 1`,
          })
          .where(eq(invoices.id, inv.id));
      } else if (parsed.data.entryType === 'Payment') {
        const custLedger = await tx
          .select()
          .from(ledgerEntries)
          .where(eq(ledgerEntries.partyId, customer.id));
        const bal = computeCustomerBalance(
          {
            id: customer.id,
            name: customer.name,
            city: customer.city,
            phone: customer.phone ?? undefined,
            isWalking: customer.isWalking,
            openingReceivable: customer.openingReceivable,
          },
          custLedger.map((l) => ({
            id: l.id,
            date: l.date,
            partyId: l.partyId,
            partyName: l.partyName,
            partyType: l.partyType as LedgerEntry['partyType'],
            entryType: l.entryType as LedgerEntry['entryType'],
            method: l.method as LedgerEntry['method'],
            bankAccountId: l.bankAccountId ?? undefined,
            debit: l.debit,
            credit: l.credit,
            note: l.note,
          }))
        );
        if (parsed.data.amount > bal.netReceivable) {
          return {
            ok: false as const,
            status: 409 as const,
            error: `Overpayment blocked: Rs ${parsed.data.amount.toLocaleString()} exceeds balance due Rs ${bal.netReceivable.toLocaleString()}.`,
          };
        }
      }

      await tx.execute(sql`SELECT pg_advisory_xact_lock(7042103)`);
      const maxRes = await tx.execute(
        sql`SELECT COALESCE(MAX(NULLIF(regexp_replace(id, '[^0-9]', '', 'g'), '')::int), 0) AS max_num FROM ledger_entries WHERE id LIKE 'PAY-%'`
      );
      const entryId = `PAY-${String(Number((maxRes.rows[0] as { max_num?: number })?.max_num ?? 0) + 1).padStart(4, '0')}`;

      await tx.insert(ledgerEntries).values({
        id: entryId,
        date: parsed.data.date,
        partyId: customer.id,
        partyName: customer.name,
        partyType: customer.isWalking ? 'Walking' : 'Customer',
        entryType: parsed.data.entryType,
        method: baseMethod,
        bankAccountId: baseMethod === 'Bank' ? (parsed.data.bankAccountId ?? null) : null,
        debit: 0,
        credit: parsed.data.amount,
        note: parsed.data.note || `${parsed.data.entryType} via ${parsed.data.method}`,
        idempotencyKey: idemKey,
        deviceName: actor.deviceName,
      });

      await emitOwnerAlert(tx, {
        category: 'device_activity',
        severity: 'info',
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
        title: `Payment received · ${customer.name}`,
        detail: `Rs ${parsed.data.amount.toLocaleString()} (${parsed.data.method})`,
        refId: entryId,
        idempotencyKey: `pay:${entryId}`,
      });
      return { ok: true as const, id: entryId };
    });

    if (!result.ok) return c.json({ ok: false, error: result.error }, result.status);
    return c.json(result, 201);
  });

  erp.post('/expenses', requireRoles('admin1', 'admin2', 'accountant', 'counter'), async (c) => {
    const parsed = await parseBody(c.req.raw, ExpenseEntrySchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    const actor = c.get('actor');
    const isCash = parsed.data.method === 'Cash';
    if (actor.role === 'counter' && !isCash) {
      return c.json({ ok: false, error: 'Cashier can record Cash expenses only.' }, 403);
    }
    if (!isCash && !parsed.data.bankAccountId) {
      return c.json({ ok: false, error: 'Select a bank/wallet account for non-cash expenses.' }, 400);
    }
    const idemKey = c.req.header('idempotency-key') || null;

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7042104)`);
      if (idemKey) {
        const dup = await tx
          .select({ id: expenses.id })
          .from(expenses)
          .where(eq(expenses.idempotencyKey, idemKey));
        if (dup[0]) return { ok: true as const, id: dup[0].id, deduplicated: true };
      }
      const [openRow] = await tx
        .select({ booksLockedUntil: openingSettings.booksLockedUntil })
        .from(openingSettings)
        .where(eq(openingSettings.id, 'default'));
      if (isDateLocked(parsed.data.date, openRow?.booksLockedUntil)) {
        return {
          ok: false as const,
          status: 409 as const,
          error: formatLockedPeriodError(openRow!.booksLockedUntil!),
        };
      }
      const maxRes = await tx.execute(
        sql`SELECT COALESCE(MAX(NULLIF(regexp_replace(id, '[^0-9]', '', 'g'), '')::int), 0) AS max_num FROM expenses WHERE id LIKE 'EXP-%'`
      );
      const id = `EXP-${String(Number((maxRes.rows[0] as { max_num?: number })?.max_num ?? 0) + 1).padStart(4, '0')}`;
      await tx.insert(expenses).values({
        id,
        date: parsed.data.date,
        title: parsed.data.title,
        category: parsed.data.category,
        amount: parsed.data.amount,
        method: isCash ? 'Cash' : 'Bank',
        paymentLabel: isCash ? 'Cash' : parsed.data.method === 'Bank' ? 'Bank Transfer' : parsed.data.method,
        bankAccountId: isCash ? null : (parsed.data.bankAccountId ?? null),
        status: 'posted',
        idempotencyKey: idemKey,
        deviceName: actor.deviceName,
      });
      await emitOwnerAlert(tx, {
        category: 'device_activity',
        severity: 'info',
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
        title: `Expense entered · ${parsed.data.title}`,
        detail: `Rs ${parsed.data.amount.toLocaleString()} (${parsed.data.category})`,
        refId: id,
        idempotencyKey: `exp:${id}`,
      });
      return { ok: true as const, id };
    });

    if (!result.ok) return c.json({ ok: false, error: result.error }, result.status);
    return c.json(result, 201);
  });

  erp.post('/expenses/void', requireRoles('admin1'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { expenseId?: string; reason?: unknown } | null;
    const parsed = VoidDocumentSchema.safeParse({ reason: raw?.reason });
    if (!raw?.expenseId || !parsed.success) {
      return c.json({ ok: false, error: 'Expense ID and reason are required' }, 400);
    }
    const actor = c.get('actor');
    const result = await txVoidExpense(c.get('db'), {
      expenseId: raw.expenseId,
      reason: parsed.data.reason,
      deviceName: actor.deviceName,
      actorRole: actor.role,
      actorName: actor.userName,
    });
    if (!result.ok) return c.json(result, result.status);
    return c.json(result, 200);
  });

  erp.post('/shifts', requireRoles('admin1', 'admin2', 'accountant', 'counter'), async (c) => {
    const parsed = await parseBody(c.req.raw, ShiftClosingSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const actor = c.get('actor');
    const shiftId = sanitizeIdempotencyId('shf', c.req.header('idempotency-key'));
    const existing = await db.select().from(shifts).where(eq(shifts.id, shiftId));
    if (existing[0]) {
      return c.json({ ok: true, id: shiftId, deduplicated: true }, 200);
    }

    const [openingRows, ledgerRows, expenseRows] = await Promise.all([
      db.select().from(openingSettings).where(eq(openingSettings.id, 'default')),
      db.select().from(ledgerEntries),
      db.select().from(expenses),
    ]);
    const opening = openingRows[0] ?? { openingCash: 185000, openingBank: 420000 };
    const drawerSummary = computeCashDrawerSummary(
      opening.openingCash,
      opening.openingBank,
      ledgerRows.map((l) => ({
        id: l.id,
        date: l.date,
        partyId: l.partyId,
        partyName: l.partyName,
        partyType: l.partyType as LedgerEntry['partyType'],
        entryType: l.entryType as LedgerEntry['entryType'],
        method: l.method as LedgerEntry['method'],
        bankAccountId: l.bankAccountId ?? undefined,
        debit: l.debit,
        credit: l.credit,
        note: l.note,
      })),
      expenseRows.map((e) => ({
        id: e.id,
        date: e.date,
        title: e.title,
        category: e.category as
          | 'Factory Labor'
          | 'Electricity & Fuel'
          | 'Freight & Cartage'
          | 'Materials & Consumables'
          | 'Rent & Overhead',
        amount: e.amount,
        method: e.method as 'Cash' | 'Bank',
        status: (e.status === 'void' ? 'void' : 'posted') as 'posted' | 'void',
      }))
    );
    const variance = parsed.data.countedCash - drawerSummary.cashInDrawer;

    await db.transaction(async (tx) => {
      await tx.insert(shifts).values({
        id: shiftId,
        date: parsed.data.date,
        operatorName: parsed.data.operatorName,
        expectedCash: drawerSummary.cashInDrawer,
        countedCash: parsed.data.countedCash,
        variance,
        bankTotal: drawerSummary.bankBalance,
        note: parsed.data.note || 'Synced counter shift closing',
        deviceName: actor.deviceName,
      });

      await emitOwnerAlert(tx, {
        category: 'device_activity',
        severity: 'info',
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
        title: `Shift closed · ${parsed.data.operatorName}`,
        detail: `Counted Rs ${parsed.data.countedCash.toLocaleString()}`,
        refId: shiftId,
        idempotencyKey: `shf:${shiftId}`,
      });
    });

    return c.json({ ok: true, id: shiftId }, 201);
  });

  erp.post('/opening-stock', requireRoles('admin1'), async (c) => {
    const parsed = await parseBody(c.req.raw, OpeningStockUpdateSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const actor = c.get('actor');
    const [prod] = await db
      .select()
      .from(products)
      .where(eq(products.id, parsed.data.productId));
    if (!prod) return c.json({ ok: false, error: 'Product not found' }, 404);

    await db.transaction(async (tx) => {
      await tx
        .update(products)
        .set({ avgCost: parsed.data.avgCost, updatedAt: new Date() })
        .where(eq(products.id, parsed.data.productId));

      await tx
        .insert(godamStock)
        .values({
          id: `${parsed.data.productId}-${parsed.data.godam}`,
          productId: parsed.data.productId,
          godamId: parsed.data.godam,
          qty: parsed.data.qty,
        })
        .onConflictDoUpdate({
          target: [godamStock.productId, godamStock.godamId],
          set: { qty: parsed.data.qty, updatedAt: new Date() },
        });

      await emitOwnerAlert(tx, {
        category: 'device_activity',
        severity: 'info',
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
        title: `Opening stock updated (${parsed.data.godam})`,
        detail: `${prod.brand} ${prod.name}: ${parsed.data.qty} pcs @ Rs ${parsed.data.avgCost.toLocaleString()}`,
        refId: prod.id,
      });
    });

    return c.json({ ok: true }, 200);
  });

  erp.post('/warehouses', requireRoles('admin1', 'admin2'), async (c) => {
    const parsed = await parseBody(c.req.raw, CreateWarehouseSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const actor = c.get('actor');
    const code = parsed.data.code.toUpperCase();
    const cols = parsed.data.capacityBins >= 200 ? 20 : 15;

    await db.transaction(async (tx) => {
      await tx
        .insert(warehouses)
        .values({
          id: code,
          code,
          name: parsed.data.name,
          subtitle: parsed.data.subtitle || `Karachi Warehouse · ${parsed.data.name}`,
          accentColor: parsed.data.accentColor || '#0f2a4d',
          capacityBins: parsed.data.capacityBins,
          cols,
        })
        .onConflictDoUpdate({
          target: warehouses.id,
          set: {
            name: parsed.data.name,
            subtitle: parsed.data.subtitle || `Karachi Warehouse · ${parsed.data.name}`,
            capacityBins: parsed.data.capacityBins,
            cols,
          },
        });

      await emitOwnerAlert(tx, {
        category: 'device_activity',
        severity: 'info',
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
        title: `Warehouse registered · ${code}`,
        detail: `${parsed.data.name} (${parsed.data.capacityBins} bays)`,
        refId: code,
      });
    });

    return c.json({ ok: true, id: code }, 201);
  });

  erp.post('/warehouses/remove', requireRoles('admin1'), async (c) => {
    const parsed = await parseBody(c.req.raw, RemoveWarehouseSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    const actor = c.get('actor');
    const targetId = parsed.data.id.toUpperCase();
    const transferToId = parsed.data.transferToId?.toUpperCase();

    const result = await db.transaction(async (tx) => {
      const allWh = await tx
        .select()
        .from(warehouses)
        .orderBy(asc(warehouses.id));
      const targetWh = allWh.find((w) => w.id.toUpperCase() === targetId);
      if (!targetWh) {
        return { ok: false as const, status: 404 as const, error: `Godown ${targetId} not found` };
      }
      if (allWh.length <= 1) {
        return { ok: false as const, status: 400 as const, error: 'Cannot remove the last remaining godown.' };
      }

      const lockedRows = await tx
        .select()
        .from(godamStock)
        .where(eq(godamStock.godamId, targetWh.id))
        .for('update');
      const positiveRows = lockedRows.filter((r) => r.qty > 0);
      const totalUnits = positiveRows.reduce((s, r) => s + r.qty, 0);

      if (totalUnits > 0) {
        if (!transferToId || transferToId === targetWh.id) {
          return {
            ok: false as const,
            status: 400 as const,
            error: `Godown ${targetWh.code} holds ${totalUnits} pcs. Choose another godown to move stock before removing.`,
          };
        }
        const destWh = allWh.find((w) => w.id.toUpperCase() === transferToId);
        if (!destWh) {
          return { ok: false as const, status: 400 as const, error: `Destination godown ${transferToId} not found.` };
        }
        const sortedRows = [...positiveRows].sort((a, b) => a.productId.localeCompare(b.productId));
        for (const row of sortedRows) {
          const [existingDest] = await tx
            .select()
            .from(godamStock)
            .where(and(eq(godamStock.productId, row.productId), eq(godamStock.godamId, destWh.id)))
            .for('update');
          if (existingDest) {
            await tx
              .update(godamStock)
              .set({ qty: existingDest.qty + row.qty })
              .where(eq(godamStock.id, existingDest.id));
          } else {
            await tx.insert(godamStock).values({
              id: `${row.productId}-${destWh.id}`,
              productId: row.productId,
              godamId: destWh.id,
              qty: row.qty,
            });
          }
        }
      }

      await tx.delete(godamStock).where(eq(godamStock.godamId, targetWh.id));
      await tx.delete(warehouses).where(eq(warehouses.id, targetWh.id));

      await emitOwnerAlert(tx, {
        category: 'device_activity',
        severity: 'warning',
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
        title: `Godown removed · ${targetWh.code}`,
        detail:
          totalUnits > 0 && transferToId
            ? `${targetWh.name} deleted · ${totalUnits} pcs moved to ${transferToId}`
            : `${targetWh.name} deleted (empty)`,
        refId: targetWh.code,
      });

      return {
        ok: true as const,
        status: 200 as const,
        id: targetWh.id,
        transferredUnits: totalUnits,
        transferToId: totalUnits > 0 ? transferToId : undefined,
      };
    });

    if (!result.ok) {
      return c.json({ ok: false, error: result.error }, result.status);
    }
    return c.json(
      {
        ok: true,
        id: result.id,
        transferredUnits: result.transferredUnits,
        transferToId: result.transferToId,
      },
      200
    );
  });

  erp.post('/brands', requireRoles('admin1', 'admin2'), async (c) => {
    const parsed = await parseBody(c.req.raw, CreateBrandSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const existingBrands = await db.select({ code: brands.code }).from(brands);
    const usedCodes = new Set(existingBrands.map((b) => b.code.toUpperCase()).filter(Boolean));
    const code = parsed.data.code?.trim().toUpperCase() || getBrandInitialCode(parsed.data.name, usedCodes);
    const finRowConfigJson = JSON.stringify(parsed.data.finRowConfig ?? {});
    const id = `br-${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    await db
      .insert(brands)
      .values({
        id,
        name: parsed.data.name,
        code,
        finTypes: JSON.stringify(parsed.data.finTypes ?? ['ZigZag']),
        minRows: parsed.data.minRows ?? 2,
        maxRows: parsed.data.maxRows ?? 8,
        finRowConfig: finRowConfigJson,
        sizes: JSON.stringify(parsed.data.sizes ?? []),
      })
      .onConflictDoUpdate({
        target: brands.id,
        set: {
          code,
          finTypes: JSON.stringify(parsed.data.finTypes ?? ['ZigZag']),
          minRows: parsed.data.minRows ?? 2,
          maxRows: parsed.data.maxRows ?? 8,
          finRowConfig: finRowConfigJson,
          sizes: JSON.stringify(parsed.data.sizes ?? []),
        },
      });
    return c.json({ ok: true, id, name: parsed.data.name, code }, 201);
  });

  erp.post('/brands/extract-image', requireRoles('admin1', 'admin2'), async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      imageBase64?: string;
      mimeType?: string;
    } | null;
    if (!body?.imageBase64 || !body?.mimeType) {
      return c.json({ ok: false, error: 'Upload a valid PNG, JPEG, or WebP image.' }, 400);
    }
    const allowed = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (!allowed.has(body.mimeType)) {
      return c.json({ ok: false, error: 'Only PNG, JPEG, or WebP images are supported.' }, 400);
    }
    const bytes = Buffer.from(body.imageBase64, 'base64');
    if (bytes.length === 0 || bytes.length > 5 * 1024 * 1024) {
      return c.json({ ok: false, error: 'Image must be under 5 MB.' }, 400);
    }
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isWebp =
      bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
      bytes.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!isPng && !isJpg && !isWebp) {
      return c.json({ ok: false, error: 'Invalid image file signature (magic bytes).' }, 400);
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    if (!geminiKey) {
      return c.json({
        ok: false,
        fallback: true,
        error:
          'Server AI vision key is not configured. Enter or paste the brand sizes/items below to auto-extract.',
      });
    }

    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: 'Extract radiator brand and product list from this image as strict JSON: {"brandName": string, "code": string, "finTypes": ("ZigZag"|"Flat Fin")[], "sizes": string[], "products": [{"name": string, "size": string, "rows": string, "category": string}]}. Return JSON only.',
                },
                { inline_data: { mime_type: body.mimeType, data: body.imageBase64 } },
              ],
            },
          ],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      }
    );
    if (!resp.ok) {
      return c.json({ ok: false, error: 'Image extraction service unavailable.' }, 502);
    }
    const payload = (await resp.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    try {
      const extracted = JSON.parse(rawText) as Record<string, unknown>;
      return c.json({ ok: true, extracted });
    } catch {
      return c.json({ ok: false, error: 'Could not parse structured brand data from image.' }, 422);
    }
  });

  erp.post('/customers', requireRoles('admin1', 'admin2', 'accountant', 'counter'), async (c) => {
    const parsed = await parseBody(c.req.raw, CreateCustomerSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    const actor = c.get('actor');
    if (actor.role === 'counter' && (parsed.data.openingReceivable ?? 0) > 0) {
      return c.json({ ok: false, error: 'Only Admin 1 / Admin 2 / Accountant can set opening balances.' }, 403);
    }

    const customerId = parsed.data.id || sanitizeIdempotencyId('c', c.req.header('idempotency-key'));
    await db
      .insert(customers)
      .values({
        id: customerId,
        name: parsed.data.name,
        city: parsed.data.city || 'Local',
        phone: parsed.data.phone ?? null,
        isWalking: false,
        openingReceivable: parsed.data.openingReceivable,
      })
      .onConflictDoNothing();
    return c.json({ ok: true, id: customerId }, 201);
  });

  erp.post('/products', requireRoles('admin1', 'admin2'), async (c) => {
    const parsed = await parseBody(c.req.raw, CreateProductSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const existingRows = await db.select({ sku: products.sku }).from(products);
    const usedSkus = new Set(existingRows.map((r) => r.sku.toUpperCase()));
    const d = parsed.data;
    const resolvedName =
      d.name?.trim() || [d.size, d.rows, d.finType].filter(Boolean).join(' ') || d.size;
    const finalSku = d.sku ? d.sku.toUpperCase() : generateSmartSku(d.brand, resolvedName, usedSkus);
    if (d.sku && usedSkus.has(finalSku)) {
      return c.json({ ok: false, error: `SKU ${finalSku} already exists` }, 409);
    }

    const productId = d.id || sanitizeIdempotencyId('p', c.req.header('idempotency-key'));
    await db.transaction(async (tx) => {
      await tx
        .insert(products)
        .values({
          id: productId,
          sku: finalSku,
          brand: d.brand,
          name: resolvedName,
          category: d.category,
          size: d.size,
          rows: d.rows ?? null,
          finType: d.finType ?? null,
          unitMode: d.unitMode,
          avgCost: d.avgCost,
          sellPrice: d.sellPrice,
          kgPerPc: String(d.kgPerPc),
          reorderPoint: d.reorderPoint,
        })
        .onConflictDoNothing();

      if (d.initialQty > 0) {
        await tx
          .insert(godamStock)
          .values({
            id: `${productId}-${d.initialGodam}`,
            productId,
            godamId: d.initialGodam,
            qty: d.initialQty,
          })
          .onConflictDoUpdate({
            target: [godamStock.productId, godamStock.godamId],
            set: { qty: d.initialQty, updatedAt: new Date() },
          });
      }

      const brandId = `br-${d.brand.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      await tx.insert(brands).values({ id: brandId, name: d.brand }).onConflictDoNothing();
    });

    return c.json({ ok: true, id: productId, sku: finalSku }, 201);
  });

  erp.post('/products/update', requireRoles('admin1', 'admin2'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as {
      productId?: string;
      name?: string;
      size?: string;
      rows?: string;
      reorderPoint?: number;
      avgCost?: number;
      sellPrice?: number;
    } | null;
    if (!raw?.productId || !raw.name?.trim() || !raw.size?.trim()) {
      return c.json({ ok: false, error: 'Product ID, name, and size are required' }, 400);
    }
    const db = c.get('db');
    await db
      .update(products)
      .set({
        name: raw.name.trim(),
        size: raw.size.trim(),
        rows: raw.rows?.trim() || null,
        reorderPoint: Math.max(0, Math.round(Number(raw.reorderPoint) || 0)),
        avgCost: Math.max(0, Math.round(Number(raw.avgCost) || 0)),
        sellPrice: Math.max(0, Math.round(Number(raw.sellPrice) || 0)),
        updatedAt: new Date(),
      })
      .where(eq(products.id, raw.productId));
    return c.json({ ok: true, id: raw.productId });
  });

  erp.post('/products/archive', requireRoles('admin1', 'admin2'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as {
      productId?: string;
      archived?: boolean;
    } | null;
    if (!raw?.productId) {
      return c.json({ ok: false, error: 'Product ID is required' }, 400);
    }
    await c
      .get('db')
      .update(products)
      .set({ archivedAt: raw.archived ? new Date() : null, updatedAt: new Date() })
      .where(eq(products.id, raw.productId));
    return c.json({ ok: true, id: raw.productId });
  });

  erp.post('/pricing', requireRoles('admin1', 'admin2'), async (c) => {
    const parsed = await parseBody(c.req.raw, BulkUpdatePricingSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    await db.transaction(async (tx) => {
      for (const u of parsed.data) {
        await tx
          .update(products)
          .set({ avgCost: u.avgCost, sellPrice: u.sellPrice, updatedAt: new Date() })
          .where(eq(products.id, u.productId));
      }
    });

    return c.json({ ok: true, updated: parsed.data.length }, 200);
  });

  erp.post(
    '/receiving-batches',
    requireRoles('admin1', 'admin2'),
    async (c) => {
      const parsed = await parseBody(c.req.raw, CreateReceivingBatchSchema);
      if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
      const db = getDb();
      if (!db) return c.json({ ok: false, error: 'Database unavailable' }, 503);

      const actor = c.get('actor');
      const result = await txReceiveBatchInvoice(db, {
        ...parsed.data,
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
      });
      if (!result.ok) return c.json(result, result.status);
      return c.json(result, 201);
    }
  );

  erp.post('/approvals', async (c) => {
    const parsed = await parseBody(c.req.raw, CreateApprovalSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const actor = c.get('actor');
    const d = parsed.data;
    const approvalId = d.id || sanitizeIdempotencyId('apr', c.req.header('idempotency-key'));
    const prefixMap = {
      'Price Change': 'PRC',
      Discount: 'DSC',
      Expense: 'EXP',
      'Write-off': 'WRF',
      Transfer: 'TRF',
    } as const;
    const refCode = d.refCode || `${prefixMap[d.type]}-${String(Date.now()).slice(-4)}`;

    await db.transaction(async (tx) => {
      await tx
        .insert(approvals)
        .values({
          id: approvalId,
          refCode,
          type: d.type,
          title: d.title,
          numericAmount: d.numericAmount,
          amountLabel: d.amountLabel,
          targetPartyOrGodam: d.targetPartyOrGodam,
          reason: d.reason,
          requestedBy: d.requestedBy,
          requesterRole: actor.role,
          requestedAtLabel: 'Just now',
          createdDate: getKarachiTodayIso(),
          status: 'pending',
          productId: d.productId ?? null,
          godam: d.godam ?? null,
          toGodam: d.toGodam ?? null,
          qty: d.qty ?? null,
          previousCost: d.previousCost ?? null,
          previousSellPrice: d.previousSellPrice ?? null,
          requestedCost: d.requestedCost ?? null,
          requestedSellPrice: d.requestedSellPrice ?? null,
          expenseCategory: d.expenseCategory ?? null,
        })
        .onConflictDoNothing();

      await emitOwnerAlert(tx, {
        category: 'approval',
        severity: 'warning',
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
        title: `Approval requested: ${d.type}`,
        detail: `${d.title} (${d.amountLabel})`,
        refId: approvalId,
      });

      await logServerAudit(tx, {
        actorName: actor.userName,
        actorRole: actor.role,
        deviceName: actor.deviceName,
        action: 'create',
        entityType: 'approval',
        entityId: refCode,
        summary: `Requested ${refCode}: ${d.title}`,
      });
    });

    return c.json({ ok: true, id: approvalId, refCode }, 201);
  });

  const handleApprovalDecision = async (
    c: AppContext,
    approvalId: string,
    decision: 'approved' | 'rejected'
  ) => {
    const db = c.get('db');

    const [item] = await db.select().from(approvals).where(eq(approvals.id, approvalId));
    if (!item) return c.json({ ok: false, error: 'Approval request not found' }, 404);
    if (item.status !== 'pending') {
      return c.json({ ok: false, error: 'Approval already decided' }, 409);
    }

    const today = getKarachiTodayIso();
    const actor = c.get('actor');
    await db.transaction(async (tx) => {
      if (decision === 'approved' && item.type === 'Price Change' && item.productId) {
        const patch: { avgCost?: number; sellPrice?: number; updatedAt: Date } = {
          updatedAt: new Date(),
        };
        if (item.requestedCost != null) patch.avgCost = item.requestedCost;
        if (item.requestedSellPrice != null) patch.sellPrice = item.requestedSellPrice;
        await tx.update(products).set(patch).where(eq(products.id, item.productId));
      } else if (decision === 'approved' && item.type === 'Expense') {
        await tx
          .insert(expenses)
          .values({
            id: `ex-apr-${item.id}`,
            date: today,
            title: item.title,
            category: item.expenseCategory ?? 'Materials & Consumables',
            amount: item.numericAmount,
            method: item.targetPartyOrGodam === 'Bank' ? 'Bank' : 'Cash',
            deviceName: actor.deviceName,
          })
          .onConflictDoNothing();
      }
      await tx
        .update(approvals)
        .set({ status: decision, decidedAt: today })
        .where(eq(approvals.id, approvalId));

      await logServerAudit(tx, {
        actorName: actor.userName,
        actorRole: actor.role,
        deviceName: actor.deviceName,
        action: decision === 'approved' ? 'approve' : 'reject',
        entityType: 'approval',
        entityId: item.refCode,
        summary: `${decision === 'approved' ? 'Approved' : 'Rejected'} ${item.refCode}: ${item.title}`,
      });
    });

    return c.json({ ok: true, status: decision }, 200);
  };

  erp.post('/approvals/:id/decide', requireRoles('admin1'), async (c) => {
    const parsed = await parseBody(c.req.raw, DecideApprovalSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    return handleApprovalDecision(c, c.req.param('id') ?? '', parsed.data.decision);
  });

  erp.post('/approvals/decide', requireRoles('admin1'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { id?: string; decision?: unknown } | null;
    const parsed = DecideApprovalSchema.safeParse({ decision: raw?.decision });
    if (!raw?.id || !parsed.success) {
      return c.json({ ok: false, error: 'Invalid approval decision payload' }, 400);
    }
    return handleApprovalDecision(c, raw.id, parsed.data.decision);
  });

  erp.post('/approvals/undo', requireRoles('admin1'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { id?: string } | null;
    const approvalId = typeof raw?.id === 'string' ? raw.id.trim() : '';
    if (!approvalId) {
      return c.json({ ok: false, error: 'Missing approval ID' }, 400);
    }
    const db = c.get('db');
    const actor = c.get('actor');
    const [item] = await db.select().from(approvals).where(eq(approvals.id, approvalId));
    if (!item) return c.json({ ok: false, error: 'Approval request not found' }, 404);
    if (item.status === 'pending') {
      return c.json({ ok: true, status: 'pending' }, 200);
    }

    await db.transaction(async (tx) => {
      if (item.status === 'approved') {
        if (item.type === 'Price Change' && item.productId) {
          const patch: { avgCost?: number; sellPrice?: number; updatedAt: Date } = {
            updatedAt: new Date(),
          };
          if (item.previousCost != null) patch.avgCost = item.previousCost;
          if (item.previousSellPrice != null) patch.sellPrice = item.previousSellPrice;
          await tx.update(products).set(patch).where(eq(products.id, item.productId));
        } else if (item.type === 'Expense') {
          await tx.delete(expenses).where(eq(expenses.id, `ex-apr-${item.id}`));
        }
      }
      await tx
        .update(approvals)
        .set({ status: 'pending', decidedAt: null })
        .where(eq(approvals.id, approvalId));

      await logServerAudit(tx, {
        actorName: actor.userName,
        actorRole: actor.role,
        deviceName: actor.deviceName,
        action: 'edit',
        entityType: 'approval',
        entityId: item.refCode,
        summary: `Reopened ${item.refCode}`,
      });
    });

    return c.json({ ok: true, status: 'pending' }, 200);
  });

  erp.post('/alerts/read', requireRoles('admin1', 'admin2'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { id?: string } | null;
    const alertId = typeof raw?.id === 'string' ? raw.id.trim() : '';
    if (!alertId) return c.json({ ok: false, error: 'Missing alert ID' }, 400);
    const db = c.get('db');
    await db.update(ownerAlerts).set({ read: true }).where(eq(ownerAlerts.id, alertId));
    return c.json({ ok: true });
  });

  erp.post('/alerts/read-all', requireRoles('admin1', 'admin2'), async (c) => {
    const db = c.get('db');
    await db.update(ownerAlerts).set({ read: true });
    return c.json({ ok: true });
  });

  erp.post('/alerts/:id/read', requireRoles('admin1', 'admin2'), async (c) => {
    const db = c.get('db');
    const alertId = c.req.param('id') ?? '';
    if (!alertId) return c.json({ ok: false, error: 'Missing alert ID' }, 400);
    await db.update(ownerAlerts).set({ read: true }).where(eq(ownerAlerts.id, alertId));
    return c.json({ ok: true });
  });

  erp.get('/backup/export', requireRoles('admin1'), async (c) => {
    const db = c.get('db');
    const snapshot = await fetchBootstrapSnapshot(db, c.get('actor').role);
    return c.json({
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      source: 'cloud-database',
      ...snapshot,
    });
  });

  erp.post('/backup/restore', requireRoles('admin1'), async (c) => {
    const parsed = await parseBody(c.req.raw, FullErpBackupSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    const actor = c.get('actor');
    const d = parsed.data;

    await db.transaction(async (tx) => {
      if (d.openingCash !== undefined || d.openingBank !== undefined || d.openingPayable !== undefined || d.startDate) {
        await tx
          .insert(openingSettings)
          .values({
            id: 'default',
            openingCash: Math.round(d.openingCash ?? 185000),
            openingBank: Math.round(d.openingBank ?? 420000),
            openingPayable: Math.round(d.openingPayable ?? 115000),
            startDate: d.startDate ?? '2026-11-01',
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: openingSettings.id,
            set: {
              ...(d.openingCash !== undefined ? { openingCash: Math.round(d.openingCash) } : {}),
              ...(d.openingBank !== undefined ? { openingBank: Math.round(d.openingBank) } : {}),
              ...(d.openingPayable !== undefined ? { openingPayable: Math.round(d.openingPayable) } : {}),
              ...(d.startDate ? { startDate: d.startDate } : {}),
              updatedAt: new Date(),
            },
          });
      }

      if (d.warehouses?.length) {
        for (const w of d.warehouses) {
          await tx
            .insert(warehouses)
            .values({
              id: w.id,
              code: w.code,
              name: w.name,
              subtitle: w.subtitle,
              accentColor: w.accentColor,
              capacityBins: w.capacityBins,
              cols: w.cols,
            })
            .onConflictDoUpdate({
              target: warehouses.id,
              set: {
                code: w.code,
                name: w.name,
                subtitle: w.subtitle,
                accentColor: w.accentColor,
                capacityBins: w.capacityBins,
                cols: w.cols,
              },
            });
        }
      }

      for (const p of d.products) {
        await tx
          .insert(products)
          .values({
            id: p.id,
            sku: p.sku,
            brand: p.brand,
            name: p.name,
            category: p.category,
            size: p.size,
            rows: p.rows ?? null,
            unitMode: p.unitMode,
            avgCost: Math.round(p.avgCost),
            sellPrice: Math.round(p.sellPrice),
            kgPerPc: String(p.kgPerPc),
            reorderPoint: p.reorderPoint,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: products.id,
            set: {
              sku: p.sku,
              brand: p.brand,
              name: p.name,
              category: p.category,
              size: p.size,
              rows: p.rows ?? null,
              unitMode: p.unitMode,
              avgCost: Math.round(p.avgCost),
              sellPrice: Math.round(p.sellPrice),
              kgPerPc: String(p.kgPerPc),
              reorderPoint: p.reorderPoint,
              updatedAt: new Date(),
            },
          });
        for (const [gid, qty] of Object.entries(p.stockByGodam)) {
          await tx
            .insert(godamStock)
            .values({
              id: `${p.id}-${gid}`,
              productId: p.id,
              godamId: gid,
              qty: Math.max(0, Math.round(qty)),
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [godamStock.productId, godamStock.godamId],
              set: { qty: Math.max(0, Math.round(qty)), updatedAt: new Date() },
            });
        }
      }

      for (const cust of d.customers) {
        await tx
          .insert(customers)
          .values({
            id: cust.id,
            name: cust.name,
            city: cust.city,
            phone: cust.phone ?? null,
            isWalking: cust.isWalking,
            openingReceivable: Math.round(cust.openingReceivable),
          })
          .onConflictDoUpdate({
            target: customers.id,
            set: {
              name: cust.name,
              city: cust.city,
              phone: cust.phone ?? null,
              isWalking: cust.isWalking,
              openingReceivable: Math.round(cust.openingReceivable),
            },
          });
      }

      for (const sup of d.suppliers) {
        await tx
          .insert(suppliers)
          .values({
            id: sup.id,
            vendorName: sup.vendorName,
            city: sup.city,
            phone: sup.phone ?? null,
            totalBilled: Math.round(sup.totalBilled),
            totalPaid: Math.round(sup.totalPaid),
            note: sup.note,
          })
          .onConflictDoUpdate({
            target: suppliers.id,
            set: {
              vendorName: sup.vendorName,
              city: sup.city,
              phone: sup.phone ?? null,
              totalBilled: Math.round(sup.totalBilled),
              totalPaid: Math.round(sup.totalPaid),
              note: sup.note,
            },
          });
      }

      for (const inv of d.invoices) {
        await tx
          .insert(invoices)
          .values({
            id: inv.id,
            date: inv.date,
            dueDate: inv.dueDate ?? null,
            customerId: inv.customerId,
            customerName: inv.customerName,
            walkInName: inv.walkInName ?? null,
            comment: inv.comment ?? null,
            isWalking: inv.isWalking,
            paymentMethod: inv.paymentMethod,
            paidAmount: Math.round(inv.paidAmount),
            subtotal: Math.round(inv.subtotal),
            totalProfit: Math.round(inv.totalProfit),
            deviceName: inv.deviceName ?? actor.deviceName,
          })
          .onConflictDoNothing();
        for (let idx = 0; idx < inv.lines.length; idx++) {
          const l = inv.lines[idx];
          await tx
            .insert(invoiceLines)
            .values({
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
              sellRate: Math.round(l.sellRate),
              avgCostSnapshot: Math.round(l.avgCostSnapshot),
              lineTotal: Math.round(l.lineTotal),
              lineProfit: Math.round(l.lineProfit),
            })
            .onConflictDoNothing();
        }
      }

      for (const le of d.ledgerEntries) {
        await tx
          .insert(ledgerEntries)
          .values({
            id: le.id,
            date: le.date,
            partyId: le.partyId,
            partyName: le.partyName,
            partyType: le.partyType,
            entryType: le.entryType,
            method: le.method,
            debit: Math.round(le.debit),
            credit: Math.round(le.credit),
            note: le.note,
            deviceName: actor.deviceName,
          })
          .onConflictDoNothing();
      }

      for (const ex of d.expenses) {
        if (ex.amount <= 0) continue;
        await tx
          .insert(expenses)
          .values({
            id: ex.id,
            date: ex.date,
            title: ex.title,
            category: ex.category,
            amount: Math.round(ex.amount),
            method: ex.method,
            deviceName: actor.deviceName,
          })
          .onConflictDoNothing();
      }

      for (const sh of d.shifts) {
        await tx
          .insert(shifts)
          .values({
            id: sh.id,
            date: sh.date,
            operatorName: sh.operatorName,
            expectedCash: Math.round(sh.expectedCash),
            countedCash: Math.round(sh.countedCash),
            variance: Math.round(sh.variance),
            bankTotal: Math.round(sh.bankTotal),
            note: sh.note,
            deviceName: actor.deviceName,
          })
          .onConflictDoNothing();
      }

      await logServerAudit(tx, {
        actorName: actor.userName,
        actorRole: actor.role,
        deviceName: actor.deviceName,
        action: 'settings',
        entityType: 'backup',
        entityId: 'restore',
        summary: `Restored backup (${d.products.length} items, ${d.invoices.length} bills, ${d.customers.length} customers)`,
      });
    });

    return c.json({ ok: true, message: 'Cloud backup restored cleanly.' }, 200);
  });

  erp.post('/users/password', requireRoles('admin1'), async (c) => {
    const parsed = await parseBody(c.req.raw, UpdateUserPasswordSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    const actor = c.get('actor');
    const { targetRole, currentAdminPassword, newPassword } = parsed.data;

    const [adminUser] = await db.select().from(user).where(eq(user.id, actor.userId));
    if (!adminUser) return c.json({ ok: false, error: 'Admin account not found' }, 404);
    const [adminCred] = await db
      .select()
      .from(account)
      .where(and(eq(account.userId, adminUser.id), eq(account.providerId, 'credential')));
    const valid = adminCred?.password
      ? await verifyPassword({ hash: adminCred.password, password: currentAdminPassword }).catch(
          () => false
        )
      : false;
    if (!valid) {
      return c.json({ ok: false, error: 'Current Admin 1 password is incorrect.' }, 401);
    }

    const [targetUser] = await db.select().from(user).where(eq(user.role, targetRole));
    if (!targetUser) {
      return c.json({ ok: false, error: `No user account found for role ${targetRole}` }, 404);
    }
    const newHash = await hashPassword(newPassword);
    await db.transaction(async (tx) => {
      await tx
        .update(account)
        .set({ password: newHash, updatedAt: new Date() })
        .where(and(eq(account.userId, targetUser.id), eq(account.providerId, 'credential')));
      if (targetRole !== 'admin1') {
        await tx.delete(session).where(eq(session.userId, targetUser.id));
      }
      await logServerAudit(tx, {
        actorName: actor.userName,
        actorRole: actor.role,
        deviceName: actor.deviceName,
        action: 'settings',
        entityType: 'settings',
        entityId: targetRole,
        summary: `Updated login password for ${targetRole}`,
      });
    });

    return c.json({ ok: true, message: `Updated password for ${targetUser.name}.` }, 200);
  });

  erp.post('/ledger-adjustments', requireRoles('admin1', 'admin2', 'accountant'), async (c) => {
    const parsed = await parseBody(c.req.raw, LedgerAdjustmentSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    const actor = c.get('actor');
    const result = await txLedgerAdjustment(db, {
      ...parsed.data,
      method: parsed.data.method === 'Cash' ? 'Cash' : 'Bank',
      deviceName: actor.deviceName,
      actorRole: actor.role,
      actorName: actor.userName,
    });
    if (!result.ok) return c.json(result, result.status);
    return c.json(result, 201);
  });

  erp.post('/returns', requireRoles('admin1'), async (c) => {
    const parsed = await parseBody(c.req.raw, ProcessReturnSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    const actor = c.get('actor');
    const result = await txProcessReturn(db, {
      invoiceId: parsed.data.invoiceId,
      customerId: parsed.data.customerId,
      walkInName: parsed.data.walkInName,
      productId: parsed.data.productId,
      godam: parsed.data.godam,
      qty: parsed.data.qty,
      returnUnitAmount: parsed.data.returnUnitAmount,
      refundMethod: parsed.data.refundMethod,
      condition: parsed.data.isLeak ? 'Leak / Claim' : 'Fresh',
      note: parsed.data.reason,
      date: parsed.data.date ?? getKarachiTodayIso(),
      deviceName: actor.deviceName,
      actorRole: actor.role,
      actorName: actor.userName,
    });
    if (!result.ok) return c.json(result, result.status);
    return c.json(result, 201);
  });

  erp.get('/devices', requireRoles('admin1'), async (c) => {
    const db = c.get('db');
    const rows = await db.select().from(deviceTerminals);
    return c.json({
      ok: true,
      devices: rows.map((d) => ({
        id: d.id,
        deviceName: d.deviceName,
        fingerprint: d.fingerprint ?? d.id,
        browserInfo: d.browserInfo ?? 'Web Terminal',
        requestedRole: d.assignedRole,
        requestedBy: d.requestedBy ?? d.lastActorName,
        requestedAt: d.lastSeenAt.toISOString(),
        lastSeenAt: d.lastSeenAt.toISOString(),
        status: d.status,
        approvedBy: d.approvedBy ?? undefined,
        approvedAt: d.approvedAt ? d.approvedAt.toISOString().slice(0, 10) : undefined,
      })),
    });
  });

  erp.post('/devices/request', async (c) => {
    const parsed = await parseBody(c.req.raw, RequestDeviceAccessSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const id = parsed.data.id || `DEV-${randomUUID().slice(0, 8)}`;
    await db
      .insert(deviceTerminals)
      .values({
        id,
        deviceName: parsed.data.deviceName,
        assignedRole: parsed.data.requestedRole,
        lastActorName: parsed.data.requestedBy,
        isActive: false,
        fingerprint: parsed.data.fingerprint,
        browserInfo: parsed.data.browserInfo,
        status: 'pending',
        requestedBy: parsed.data.requestedBy,
      })
      .onConflictDoNothing();
    return c.json({ ok: true, id, status: 'pending' }, 201);
  });

  const handleDeviceDecision = async (
    c: AppContext,
    deviceId: string,
    nextStatus: 'active' | 'revoked'
  ) => {
    const db = c.get('db');
    const [existing] = await db
      .select()
      .from(deviceTerminals)
      .where(eq(deviceTerminals.id, deviceId));
    if (!existing) return c.json({ ok: false, error: 'Device not found' }, 404);
    const actor = c.get('actor');
    await db
      .update(deviceTerminals)
      .set({
        status: nextStatus,
        isActive: nextStatus === 'active',
        approvedBy: actor.userName,
        approvedAt: new Date(),
      })
      .where(eq(deviceTerminals.id, deviceId));
    return c.json({ ok: true, status: nextStatus });
  };

  erp.post('/devices/:id/decide', requireRoles('admin1'), async (c) => {
    const parsed = await parseBody(c.req.raw, DecideDeviceSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    return handleDeviceDecision(c, c.req.param('id') ?? '', parsed.data.status);
  });

  erp.post('/devices/decide', requireRoles('admin1'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { deviceId?: string; status?: unknown } | null;
    const parsed = DecideDeviceSchema.safeParse({ status: raw?.status });
    if (!raw?.deviceId || !parsed.success) {
      return c.json({ ok: false, error: 'Invalid device decision payload' }, 400);
    }
    return handleDeviceDecision(c, raw.deviceId, parsed.data.status);
  });

  const handleDeleteDevice = async (
    c: AppContext,
    deviceId: string
  ) => {
    const db = c.get('db');
    const [existing] = await db
      .select()
      .from(deviceTerminals)
      .where(eq(deviceTerminals.id, deviceId));
    if (!existing) return c.json({ ok: false, error: 'Device not found' }, 404);
    const actor = c.get('actor');
    await db.transaction(async (tx) => {
      await tx.delete(deviceTerminals).where(eq(deviceTerminals.id, deviceId));
      await emitOwnerAlert(tx, {
        category: 'approval',
        severity: 'warning',
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
        title: `Device removed · ${existing.deviceName}`,
        detail: 'Deleted permanently by Owner / Admin',
        refId: deviceId,
      });
    });
    return c.json({ ok: true, deletedId: deviceId });
  };

  erp.delete('/devices/:id', requireRoles('admin1'), async (c) => {
    return handleDeleteDevice(c, c.req.param('id') ?? '');
  });

  erp.post('/devices/delete', requireRoles('admin1'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { deviceId?: string } | null;
    if (!raw?.deviceId) return c.json({ ok: false, error: 'Missing deviceId' }, 400);
    return handleDeleteDevice(c, raw.deviceId);
  });

  const handlePermissionsUpdate = async (c: AppContext) => {
    const parsed = await parseBody(c.req.raw, UpdateProfilePermissionsSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const canViewProfit = Boolean(
      parsed.data.viewProfitAndCost ?? parsed.data.canViewProfit ?? false
    );
    const modulesJson = JSON.stringify(parsed.data.modules);
    await db
      .insert(profilePermissions)
      .values({
        role: parsed.data.role,
        modulesJson,
        canViewProfit,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: profilePermissions.role,
        set: {
          modulesJson,
          canViewProfit,
          updatedAt: new Date(),
        },
      });
    return c.json({ ok: true });
  };

  erp.patch('/permissions', requireRoles('admin1'), handlePermissionsUpdate);
  erp.post('/permissions', requireRoles('admin1'), handlePermissionsUpdate);

  erp.post('/opening-balances', requireRoles('admin1'), async (c) => {
    const parsed = await parseBody(c.req.raw, OpeningBalanceSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');

    const actor = c.get('actor');
    const d = parsed.data;
    await db.transaction(async (tx) => {
      await tx
        .insert(openingSettings)
        .values({
          id: 'default',
          openingCash: d.openingCash,
          openingBank: d.openingBank,
          openingPayable: d.openingPayable,
          startDate: d.startDate,
          ...(d.booksLockedUntil !== undefined ? { booksLockedUntil: d.booksLockedUntil } : {}),
        })
        .onConflictDoUpdate({
          target: openingSettings.id,
          set: {
            openingCash: d.openingCash,
            openingBank: d.openingBank,
            openingPayable: d.openingPayable,
            startDate: d.startDate,
            ...(d.booksLockedUntil !== undefined ? { booksLockedUntil: d.booksLockedUntil } : {}),
          },
        });
      await emitOwnerAlert(tx, {
        category: 'device_activity',
        severity: 'info',
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
        title: 'Opening balances updated',
        detail: `Cash Rs ${d.openingCash.toLocaleString()} · Bank Rs ${d.openingBank.toLocaleString()}`,
        refId: 'default',
      });
    });
    return c.json({ ok: true }, 200);
  });

  erp.post('/suppliers', requireRoles('admin1', 'admin2', 'accountant'), async (c) => {
    const parsed = await parseBody(c.req.raw, CreateSupplierSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    const actor = c.get('actor');
    const d = parsed.data;
    const supId = d.id || sanitizeIdempotencyId('sup', c.req.header('idempotency-key'));
    await db.transaction(async (tx) => {
      await tx
        .insert(suppliers)
        .values({
          id: supId,
          vendorName: d.vendorName,
          city: d.city || 'Karachi',
          phone: d.phone ?? null,
          totalBilled: d.openingPayable,
          totalPaid: 0,
          note: d.note || '',
        })
        .onConflictDoNothing();
      if (d.openingPayable > 0) {
        await tx
          .insert(ledgerEntries)
          .values({
            id: `lg-sup-op-${supId}`,
            date: getKarachiTodayIso(),
            partyId: supId,
            partyName: d.vendorName,
            partyType: 'Supplier',
            entryType: 'Opening',
            method: 'Ledger',
            debit: 0,
            credit: d.openingPayable,
            note: d.note || 'Opening supplier payable balance',
            deviceName: actor.deviceName,
          })
          .onConflictDoNothing();
      }
      await emitOwnerAlert(tx, {
        category: 'device_activity',
        severity: 'info',
        deviceName: actor.deviceName,
        actorRole: actor.role,
        actorName: actor.userName,
        title: `Supplier added · ${d.vendorName}`,
        detail: `${d.city || 'Karachi'}${d.openingPayable > 0 ? ` · Opening Rs ${d.openingPayable.toLocaleString()}` : ''}`,
        refId: supId,
      });
    });
    return c.json({ ok: true, id: supId }, 201);
  });

  erp.post('/suppliers/update', requireRoles('admin1', 'admin2', 'accountant'), async (c) => {
    const parsed = await parseBody(c.req.raw, UpdateSupplierSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    await db
      .update(suppliers)
      .set({
        vendorName: parsed.data.vendorName,
        city: parsed.data.city,
        phone: parsed.data.phone ?? null,
        note: parsed.data.note ?? '',
      })
      .where(eq(suppliers.id, parsed.data.id));
    return c.json({ ok: true, id: parsed.data.id });
  });

  erp.post('/suppliers/delete', requireRoles('admin1', 'admin2', 'accountant'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { id?: string } | null;
    if (!raw?.id) return c.json({ ok: false, error: 'Supplier ID required' }, 400);
    await c.get('db').update(suppliers).set({ deletedAt: new Date() }).where(eq(suppliers.id, raw.id));
    return c.json({ ok: true, id: raw.id });
  });

  erp.post('/settings', requireRoles('admin1'), async (c) => {
    const parsed = await parseBody(c.req.raw, ShopSettingsSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    await db
      .insert(shopSettings)
      .values({ id: 'default', ...parsed.data, updatedAt: new Date() })
      .onConflictDoUpdate({ target: shopSettings.id, set: { ...parsed.data, updatedAt: new Date() } });
    const actor = c.get('actor');
    await logServerAudit(db, {
      actorName: actor.userName,
      actorRole: actor.role,
      deviceName: actor.deviceName,
      action: 'settings',
      entityType: 'settings',
      entityId: 'default',
      summary: `Updated shop settings (${parsed.data.receiptFormat})`,
    });
    return c.json({ ok: true });
  });

  erp.post('/bank-accounts', requireRoles('admin1'), async (c) => {
    const parsed = await parseBody(c.req.raw, BankAccountSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    const id = parsed.data.id || sanitizeIdempotencyId('ba', undefined);
    await db
      .insert(bankAccounts)
      .values({ id, ...parsed.data })
      .onConflictDoUpdate({ target: bankAccounts.id, set: { ...parsed.data } });
    return c.json({ ok: true, id });
  });

  erp.post('/bank-accounts/delete', requireRoles('admin1'), async (c) => {
    const raw = (await c.req.json().catch(() => null)) as { id?: string } | null;
    if (!raw?.id) return c.json({ ok: false, error: 'Account ID required' }, 400);
    await c.get('db').delete(bankAccounts).where(eq(bankAccounts.id, raw.id));
    return c.json({ ok: true });
  });

  erp.get('/audit', requireRoles('admin1', 'admin2'), async (c) => {
    const rows = await c.get('db').select().from(auditLogs).limit(200);
    return c.json({ ok: true, logs: rows });
  });

  erp.post('/supplier-payments', requireRoles('admin1', 'admin2', 'accountant'), async (c) => {
    const parsed = await parseBody(c.req.raw, SupplierPaymentSchema);
    if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
    const db = c.get('db');
    const actor = c.get('actor');
    const d = parsed.data;
    const baseMethod: 'Cash' | 'Bank' = d.method === 'Cash' ? 'Cash' : 'Bank';
    const idemKey = c.req.header('idempotency-key') || null;
    const result = await db.transaction(async (tx) => {
      const supRes = await tx.execute(
        sql`SELECT id, vendor_name, total_billed, total_paid FROM suppliers WHERE id = ${d.supplierId} FOR UPDATE`
      );
      const sup = supRes.rows[0] as
        | { id: string; vendor_name: string; total_billed: number; total_paid: number }
        | undefined;
      if (!sup) return { ok: false as const, status: 404 as const, error: 'Supplier not found' };
      if (idemKey) {
        const dup = await tx
          .select({ id: ledgerEntries.id })
          .from(ledgerEntries)
          .where(eq(ledgerEntries.idempotencyKey, idemKey));
        if (dup[0]) return { ok: true as const, id: dup[0].id, deduplicated: true };
      }
      const [openRow] = await tx
        .select({ booksLockedUntil: openingSettings.booksLockedUntil })
        .from(openingSettings)
        .where(eq(openingSettings.id, 'default'));
      if (isDateLocked(d.date, openRow?.booksLockedUntil)) {
        return {
          ok: false as const,
          status: 409 as const,
          error: formatLockedPeriodError(openRow!.booksLockedUntil!),
        };
      }
      const payable = Math.max(0, Number(sup.total_billed) - Number(sup.total_paid));
      if (d.amount > payable) {
        return {
          ok: false as const,
          status: 409 as const,
          error: `Overpayment blocked: Rs ${d.amount.toLocaleString()} exceeds payable Rs ${payable.toLocaleString()}.`,
        };
      }
      const ledId = sanitizeIdempotencyId('SPY', idemKey ?? undefined);
      await tx
        .update(suppliers)
        .set({ totalPaid: Number(sup.total_paid) + d.amount })
        .where(eq(suppliers.id, sup.id));
      await tx
        .insert(ledgerEntries)
        .values({
          id: ledId,
          date: d.date,
          partyId: sup.id,
          partyName: sup.vendor_name,
          partyType: 'Supplier',
          entryType: 'Payable',
          method: baseMethod,
          bankAccountId: baseMethod === 'Bank' ? (d.bankAccountId ?? null) : null,
          debit: d.amount,
          credit: 0,
          note: d.note || `Supplier payment via ${d.method}`,
          idempotencyKey: idemKey,
          deviceName: actor.deviceName,
        })
        .onConflictDoNothing();
      return { ok: true as const, id: ledId };
    });
    if (!result.ok) return c.json({ ok: false, error: result.error }, result.status);
    return c.json(result, 201);
  });

  app.route('/erp', erp);
  return app;
}

export const erpApp = createErpApp();
