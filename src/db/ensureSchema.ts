import { betterAuth } from 'better-auth';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { and, eq, sql } from 'drizzle-orm';
import type { ErpDatabase } from './index.js';
import * as schema from './schema.js';

let schemaReady = false;
let inFlightPromise: Promise<void> | null = null;
let accountsEnsured = false;
let accountsPromise: Promise<void> | null = null;

export function isSchemaReady(): boolean {
  return schemaReady;
}

export function resetSchemaReadyForTest(): void {
  schemaReady = false;
  inFlightPromise = null;
  accountsEnsured = false;
  accountsPromise = null;
}

const ENSURE_STATEMENTS: string[] = [
  // 1. Better Auth Core Tables
  `CREATE TABLE IF NOT EXISTS "user" (
    "id" text PRIMARY KEY NOT NULL,
    "name" text NOT NULL,
    "email" text NOT NULL UNIQUE,
    "email_verified" boolean NOT NULL DEFAULT false,
    "image" text,
    "role" text NOT NULL DEFAULT 'counter',
    "created_at" timestamp NOT NULL DEFAULT now(),
    "updated_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "session" (
    "id" text PRIMARY KEY NOT NULL,
    "expires_at" timestamp NOT NULL,
    "token" text NOT NULL UNIQUE,
    "created_at" timestamp NOT NULL DEFAULT now(),
    "updated_at" timestamp NOT NULL DEFAULT now(),
    "ip_address" text,
    "user_agent" text,
    "device_name" text,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "account" (
    "id" text PRIMARY KEY NOT NULL,
    "account_id" text NOT NULL,
    "provider_id" text NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "access_token" text,
    "refresh_token" text,
    "id_token" text,
    "access_token_expires_at" timestamp,
    "refresh_token_expires_at" timestamp,
    "scope" text,
    "password" text,
    "created_at" timestamp NOT NULL DEFAULT now(),
    "updated_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "verification" (
    "id" text PRIMARY KEY NOT NULL,
    "identifier" text NOT NULL,
    "value" text NOT NULL,
    "expires_at" timestamp NOT NULL,
    "created_at" timestamp DEFAULT now(),
    "updated_at" timestamp DEFAULT now()
  )`,

  // 2. Terminals & Owner Alerts
  `CREATE TABLE IF NOT EXISTS "device_terminals" (
    "id" text PRIMARY KEY NOT NULL,
    "device_name" text NOT NULL,
    "assigned_role" text NOT NULL DEFAULT 'counter',
    "last_actor_name" text NOT NULL DEFAULT 'System',
    "last_seen_at" timestamp NOT NULL DEFAULT now(),
    "is_active" boolean NOT NULL DEFAULT true,
    "fingerprint" text,
    "browser_info" text,
    "status" text NOT NULL DEFAULT 'active',
    "requested_by" text,
    "approved_by" text,
    "approved_at" timestamp
  )`,
  `CREATE TABLE IF NOT EXISTS "owner_alerts" (
    "id" text PRIMARY KEY NOT NULL,
    "created_at" timestamp NOT NULL DEFAULT now(),
    "category" text NOT NULL,
    "severity" text NOT NULL DEFAULT 'info',
    "device_name" text NOT NULL,
    "actor_role" text NOT NULL,
    "title" text NOT NULL,
    "detail" text NOT NULL,
    "ref_id" text,
    "idempotency_key" text,
    "read" boolean NOT NULL DEFAULT false
  )`,

  // 3. Catalog & Stock Matrix
  `CREATE TABLE IF NOT EXISTS "warehouses" (
    "id" text PRIMARY KEY NOT NULL,
    "code" text NOT NULL UNIQUE,
    "name" text NOT NULL,
    "subtitle" text NOT NULL DEFAULT '',
    "accent_color" text NOT NULL DEFAULT '#181b20',
    "capacity_bins" integer NOT NULL DEFAULT 120,
    "cols" integer NOT NULL DEFAULT 15,
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "brands" (
    "id" text PRIMARY KEY NOT NULL,
    "name" text NOT NULL UNIQUE,
    "code" text NOT NULL DEFAULT '',
    "fin_types" text NOT NULL DEFAULT '["ZigZag"]',
    "min_rows" integer NOT NULL DEFAULT 2,
    "max_rows" integer NOT NULL DEFAULT 8,
    "fin_row_config" text NOT NULL DEFAULT '{}',
    "sizes" text NOT NULL DEFAULT '[]',
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "products" (
    "id" text PRIMARY KEY NOT NULL,
    "sku" text NOT NULL UNIQUE,
    "brand" text NOT NULL,
    "name" text NOT NULL,
    "category" text NOT NULL,
    "size" text NOT NULL,
    "rows" text,
    "fin_type" text,
    "unit_mode" text NOT NULL DEFAULT 'pc',
    "avg_cost" integer NOT NULL DEFAULT 0 CHECK ("avg_cost" >= 0),
    "sell_price" integer NOT NULL DEFAULT 0 CHECK ("sell_price" >= 0),
    "kg_per_pc" numeric(10, 2) NOT NULL DEFAULT '1',
    "reorder_point" integer NOT NULL DEFAULT 5,
    "archived_at" timestamp,
    "updated_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "godam_stock" (
    "id" text PRIMARY KEY NOT NULL,
    "product_id" text NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
    "godam_id" text NOT NULL,
    "qty" integer NOT NULL DEFAULT 0 CHECK ("qty" >= 0),
    "updated_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "stock_batches" (
    "id" text PRIMARY KEY NOT NULL,
    "product_id" text NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
    "date" text NOT NULL,
    "godam_id" text NOT NULL,
    "qty" integer NOT NULL,
    "unit_cost" integer NOT NULL,
    "device_name" text NOT NULL DEFAULT 'Madina Plaza Counter PC',
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,

  // 4. Customers, Suppliers & Receiving Batches
  `CREATE TABLE IF NOT EXISTS "customers" (
    "id" text PRIMARY KEY NOT NULL,
    "name" text NOT NULL,
    "city" text NOT NULL,
    "phone" text,
    "is_walking" boolean NOT NULL DEFAULT false,
    "opening_receivable" integer NOT NULL DEFAULT 0,
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "suppliers" (
    "id" text PRIMARY KEY NOT NULL,
    "vendor_name" text NOT NULL,
    "city" text NOT NULL,
    "phone" text,
    "total_billed" integer NOT NULL DEFAULT 0,
    "total_paid" integer NOT NULL DEFAULT 0,
    "note" text NOT NULL DEFAULT '',
    "deleted_at" timestamp
  )`,
  `CREATE TABLE IF NOT EXISTS "receiving_batches" (
    "id" text PRIMARY KEY NOT NULL,
    "date" text NOT NULL,
    "supplier_id" text,
    "supplier_name" text NOT NULL,
    "godam_id" text NOT NULL,
    "reference_no" text,
    "note" text,
    "total_qty" integer NOT NULL CHECK ("total_qty" >= 0),
    "total_cost" integer NOT NULL CHECK ("total_cost" >= 0),
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "receiving_batch_lines" (
    "id" text PRIMARY KEY NOT NULL,
    "batch_id" text NOT NULL REFERENCES "receiving_batches"("id") ON DELETE CASCADE,
    "product_id" text NOT NULL REFERENCES "products"("id"),
    "sku" text NOT NULL,
    "brand" text NOT NULL,
    "product_name" text NOT NULL,
    "size" text NOT NULL,
    "qty" integer NOT NULL,
    "unit_cost" integer NOT NULL,
    "line_total" integer NOT NULL
  )`,

  // 5. Invoices, Ledgers, Expenses, Shifts, Approvals & Settings
  `CREATE TABLE IF NOT EXISTS "invoices" (
    "id" text PRIMARY KEY NOT NULL,
    "date" text NOT NULL,
    "due_date" text,
    "customer_id" text NOT NULL REFERENCES "customers"("id"),
    "customer_name" text NOT NULL,
    "walk_in_name" text,
    "comment" text,
    "is_walking" boolean NOT NULL DEFAULT false,
    "status" text NOT NULL DEFAULT 'posted',
    "voided_at" timestamp,
    "void_reason" text,
    "voided_by" text,
    "payment_method" text NOT NULL,
    "bank_account_id" text,
    "paid_amount" integer NOT NULL DEFAULT 0 CHECK ("paid_amount" >= 0),
    "subtotal" integer NOT NULL CHECK ("subtotal" >= 0),
    "total_profit" integer NOT NULL,
    "version" integer NOT NULL DEFAULT 1,
    "device_name" text NOT NULL DEFAULT 'Madina Plaza Counter PC',
    "idempotency_key" text,
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "invoice_lines" (
    "id" text PRIMARY KEY NOT NULL,
    "invoice_id" text NOT NULL REFERENCES "invoices"("id") ON DELETE CASCADE,
    "product_id" text NOT NULL REFERENCES "products"("id"),
    "product_name" text NOT NULL,
    "brand" text NOT NULL,
    "size" text NOT NULL,
    "godam_id" text NOT NULL,
    "unit_mode" text NOT NULL,
    "qty" integer NOT NULL CHECK ("qty" > 0),
    "weight_kg" numeric(12, 2) NOT NULL DEFAULT '0',
    "sell_rate" integer NOT NULL CHECK ("sell_rate" >= 0),
    "avg_cost_snapshot" integer NOT NULL,
    "line_total" integer NOT NULL,
    "line_profit" integer NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "ledger_entries" (
    "id" text PRIMARY KEY NOT NULL,
    "date" text NOT NULL,
    "party_id" text NOT NULL,
    "party_name" text NOT NULL,
    "party_type" text NOT NULL,
    "entry_type" text NOT NULL,
    "method" text NOT NULL,
    "bank_account_id" text,
    "debit" integer NOT NULL DEFAULT 0 CHECK ("debit" >= 0),
    "credit" integer NOT NULL DEFAULT 0 CHECK ("credit" >= 0),
    "note" text NOT NULL DEFAULT '',
    "idempotency_key" text,
    "device_name" text NOT NULL DEFAULT 'Madina Plaza Counter PC',
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "expenses" (
    "id" text PRIMARY KEY NOT NULL,
    "date" text NOT NULL,
    "title" text NOT NULL,
    "category" text NOT NULL,
    "amount" integer NOT NULL CHECK ("amount" > 0),
    "method" text NOT NULL,
    "payment_label" text NOT NULL DEFAULT 'Cash',
    "bank_account_id" text,
    "status" text NOT NULL DEFAULT 'posted',
    "voided_at" timestamp,
    "void_reason" text,
    "voided_by" text,
    "idempotency_key" text,
    "device_name" text NOT NULL DEFAULT 'Madina Plaza Counter PC',
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "shifts" (
    "id" text PRIMARY KEY NOT NULL,
    "date" text NOT NULL,
    "operator_name" text NOT NULL,
    "expected_cash" integer NOT NULL,
    "counted_cash" integer NOT NULL,
    "variance" integer NOT NULL,
    "bank_total" integer NOT NULL,
    "note" text NOT NULL DEFAULT '',
    "idempotency_key" text,
    "device_name" text NOT NULL DEFAULT 'Madina Plaza Counter PC'
  )`,
  `CREATE TABLE IF NOT EXISTS "approvals" (
    "id" text PRIMARY KEY NOT NULL,
    "ref_code" text NOT NULL UNIQUE,
    "type" text NOT NULL,
    "title" text NOT NULL,
    "numeric_amount" integer NOT NULL,
    "amount_label" text NOT NULL,
    "target_party_or_godam" text NOT NULL,
    "reason" text NOT NULL,
    "requested_by" text NOT NULL,
    "requester_role" text NOT NULL,
    "requested_at_label" text NOT NULL,
    "created_date" text NOT NULL,
    "status" text NOT NULL DEFAULT 'pending',
    "decided_at" text,
    "product_id" text,
    "godam" text,
    "to_godam" text,
    "qty" integer,
    "previous_cost" integer,
    "previous_sell_price" integer,
    "requested_cost" integer,
    "requested_sell_price" integer,
    "expense_category" text
  )`,
  `CREATE TABLE IF NOT EXISTS "opening_settings" (
    "id" text PRIMARY KEY NOT NULL DEFAULT 'default',
    "opening_cash" integer NOT NULL DEFAULT 185000,
    "opening_bank" integer NOT NULL DEFAULT 420000,
    "opening_payable" integer NOT NULL DEFAULT 115000,
    "start_date" text NOT NULL DEFAULT '2026-11-01',
    "books_locked_until" text,
    "updated_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "profile_permissions" (
    "role" text PRIMARY KEY NOT NULL,
    "modules_json" text NOT NULL,
    "can_view_profit" boolean NOT NULL DEFAULT false,
    "updated_at" timestamp NOT NULL DEFAULT now()
  )`,

  // 6. v2+ Bank Accounts, Shop Settings, Transfers & Audit Logs
  `CREATE TABLE IF NOT EXISTS "bank_accounts" (
    "id" text PRIMARY KEY NOT NULL,
    "name" text NOT NULL,
    "bank_name" text NOT NULL,
    "account_no" text NOT NULL,
    "type" text NOT NULL DEFAULT 'Bank Transfer',
    "opening_balance" integer NOT NULL DEFAULT 0,
    "is_active" boolean NOT NULL DEFAULT true,
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "shop_settings" (
    "id" text PRIMARY KEY NOT NULL DEFAULT 'default',
    "shop_name" text NOT NULL DEFAULT 'Umair Autos',
    "tagline" text NOT NULL DEFAULT 'Wholesale Radiator Dealer',
    "address" text NOT NULL DEFAULT 'Madina Plaza, Shop # G-11, M.A. Jinnah Road, Karachi',
    "phone" text NOT NULL DEFAULT '+92 333 3018956',
    "secondary_phone" text NOT NULL DEFAULT '+92 334 3978359',
    "ntn" text NOT NULL DEFAULT '',
    "strn" text NOT NULL DEFAULT '',
    "email" text NOT NULL DEFAULT 'sheikh_umair1993@hotmail.com',
    "logo_url" text NOT NULL DEFAULT '/brand/umair-autos-logo.png',
    "receipt_format" text NOT NULL DEFAULT '80mm',
    "invoice_prefix" text NOT NULL DEFAULT 'INV',
    "updated_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "stock_transfers" (
    "id" text PRIMARY KEY NOT NULL,
    "date" text NOT NULL,
    "product_id" text NOT NULL REFERENCES "products"("id"),
    "sku" text NOT NULL,
    "product_name" text NOT NULL,
    "from_godam" text NOT NULL,
    "to_godam" text NOT NULL,
    "qty" integer NOT NULL CHECK ("qty" > 0),
    "status" text NOT NULL DEFAULT 'posted',
    "void_reason" text,
    "voided_at" timestamp,
    "actor_name" text NOT NULL DEFAULT 'Operator',
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" text PRIMARY KEY NOT NULL,
    "created_at" timestamp NOT NULL DEFAULT now(),
    "actor_name" text NOT NULL,
    "actor_role" text NOT NULL,
    "device_name" text NOT NULL,
    "action" text NOT NULL,
    "entity_type" text NOT NULL,
    "entity_id" text NOT NULL,
    "summary" text NOT NULL
  )`,

  // 7. v2.1 Double-Entry Journal & Distributed Serverless Rate Limits
  `CREATE TABLE IF NOT EXISTS "journal_entries" (
    "id" text PRIMARY KEY NOT NULL,
    "date" text NOT NULL,
    "ref_type" text NOT NULL,
    "ref_id" text NOT NULL,
    "memo" text NOT NULL DEFAULT '',
    "total_debit" integer NOT NULL,
    "total_credit" integer NOT NULL,
    "created_by" text NOT NULL DEFAULT 'System',
    "created_at" timestamp NOT NULL DEFAULT now(),
    CHECK ("total_debit" = "total_credit" AND "total_debit" >= 0)
  )`,
  `CREATE TABLE IF NOT EXISTS "journal_lines" (
    "id" text PRIMARY KEY NOT NULL,
    "entry_id" text NOT NULL REFERENCES "journal_entries"("id") ON DELETE CASCADE,
    "account_code" text NOT NULL,
    "account_name" text NOT NULL,
    "debit" integer NOT NULL DEFAULT 0 CHECK ("debit" >= 0),
    "credit" integer NOT NULL DEFAULT 0 CHECK ("credit" >= 0)
  )`,
  `CREATE TABLE IF NOT EXISTS "api_rate_limits" (
    "bucket_key" text PRIMARY KEY NOT NULL,
    "count" integer NOT NULL DEFAULT 1,
    "reset_at" timestamp NOT NULL
  )`,

  // Idempotent column upgrades for legacy v1 live Neon databases
  `ALTER TABLE "device_terminals" ADD COLUMN IF NOT EXISTS "fingerprint" text`,
  `ALTER TABLE "device_terminals" ADD COLUMN IF NOT EXISTS "browser_info" text`,
  `ALTER TABLE "device_terminals" ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'active'`,
  `ALTER TABLE "device_terminals" ADD COLUMN IF NOT EXISTS "requested_by" text`,
  `ALTER TABLE "device_terminals" ADD COLUMN IF NOT EXISTS "approved_by" text`,
  `ALTER TABLE "device_terminals" ADD COLUMN IF NOT EXISTS "approved_at" timestamp`,

  `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "archived_at" timestamp`,
  `ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp`,

  `ALTER TABLE "owner_alerts" ADD COLUMN IF NOT EXISTS "idempotency_key" text`,

  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'posted'`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "voided_at" timestamp`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "void_reason" text`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "voided_by" text`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "bank_account_id" text`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 1`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "idempotency_key" text`,
  `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "device_name" text NOT NULL DEFAULT 'Madina Plaza Counter PC'`,

  `ALTER TABLE "ledger_entries" ADD COLUMN IF NOT EXISTS "bank_account_id" text`,
  `ALTER TABLE "ledger_entries" ADD COLUMN IF NOT EXISTS "idempotency_key" text`,
  `ALTER TABLE "ledger_entries" ADD COLUMN IF NOT EXISTS "device_name" text NOT NULL DEFAULT 'Madina Plaza Counter PC'`,
  `ALTER TABLE "ledger_entries" ADD COLUMN IF NOT EXISTS "created_at" timestamp NOT NULL DEFAULT now()`,

  `ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "payment_label" text NOT NULL DEFAULT 'Cash'`,
  `ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "bank_account_id" text`,
  `ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'posted'`,
  `ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "voided_at" timestamp`,
  `ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "void_reason" text`,
  `ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "voided_by" text`,
  `ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "idempotency_key" text`,
  `ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "device_name" text NOT NULL DEFAULT 'Madina Plaza Counter PC'`,
  `ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "created_at" timestamp NOT NULL DEFAULT now()`,

  `ALTER TABLE "shifts" ADD COLUMN IF NOT EXISTS "idempotency_key" text`,
  `ALTER TABLE "shifts" ADD COLUMN IF NOT EXISTS "device_name" text NOT NULL DEFAULT 'Madina Plaza Counter PC'`,

  `ALTER TABLE "opening_settings" ADD COLUMN IF NOT EXISTS "books_locked_until" text`,

  // Key query indexes (unique idempotency indexes guarded against legacy duplicate rows without dropping data)
  `CREATE UNIQUE INDEX IF NOT EXISTS "device_terminals_name_idx" ON "device_terminals" ("device_name")`,
  `DO $$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS "owner_alerts_idem_idx" ON "owner_alerts" ("idempotency_key"); EXCEPTION WHEN unique_violation THEN NULL; END $$`,
  `CREATE INDEX IF NOT EXISTS "owner_alerts_created_idx" ON "owner_alerts" ("created_at")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "godam_stock_product_godam_idx" ON "godam_stock" ("product_id", "godam_id")`,
  `CREATE INDEX IF NOT EXISTS "invoices_date_idx" ON "invoices" ("date")`,
  `CREATE INDEX IF NOT EXISTS "invoices_customer_date_idx" ON "invoices" ("customer_id", "date")`,
  `CREATE INDEX IF NOT EXISTS "invoices_due_date_idx" ON "invoices" ("due_date")`,
  `DO $$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS "invoices_idempotency_idx" ON "invoices" ("idempotency_key"); EXCEPTION WHEN unique_violation THEN NULL; END $$`,
  `CREATE INDEX IF NOT EXISTS "ledger_customer_idx" ON "ledger_entries" ("party_id", "date")`,
  `DO $$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS "ledger_idempotency_idx" ON "ledger_entries" ("idempotency_key"); EXCEPTION WHEN unique_violation THEN NULL; END $$`,
  `CREATE INDEX IF NOT EXISTS "expenses_date_idx" ON "expenses" ("date")`,
  `DO $$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS "expenses_idempotency_idx" ON "expenses" ("idempotency_key"); EXCEPTION WHEN unique_violation THEN NULL; END $$`,
  `DO $$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS "shifts_idempotency_idx" ON "shifts" ("idempotency_key"); EXCEPTION WHEN unique_violation THEN NULL; END $$`,
  `CREATE INDEX IF NOT EXISTS "stock_transfers_date_idx" ON "stock_transfers" ("date")`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_created_idx" ON "audit_logs" ("created_at")`,
  `CREATE INDEX IF NOT EXISTS "journal_entries_date_idx" ON "journal_entries" ("date")`,
  `CREATE INDEX IF NOT EXISTS "journal_lines_entry_idx" ON "journal_lines" ("entry_id")`,

  // Default singleton settings rows
  `INSERT INTO "opening_settings" ("id") VALUES ('default') ON CONFLICT ("id") DO NOTHING`,
  `INSERT INTO "shop_settings" ("id") VALUES ('default') ON CONFLICT ("id") DO NOTHING`,
];

/**
 * Self-healing, idempotent schema initializer safe for Vercel serverless cold starts
 * and real PostgreSQL 17 CI integration runs. Never drops or truncates existing data.
 */
export async function ensureErpSchema(db: ErpDatabase): Promise<void> {
  if (schemaReady) return;
  if (inFlightPromise) return inFlightPromise;

  inFlightPromise = (async () => {
    try {
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7042999)`);
        for (const stmt of ENSURE_STATEMENTS) {
          await tx.execute(sql.raw(stmt));
        }
      });
      schemaReady = true;
    } catch (err) {
      inFlightPromise = null;
      throw err;
    }
  })();

  return inFlightPromise;
}

/**
 * Normalizes legacy role names (`admin_1`, `admin`, `admin_2`, `cashier`) in the live `"user"`
 * table to the 4 canonical roles (`admin1`, `admin2`, `accountant`, `counter`) and ensures the
 * dedicated Cashier account (`counter@umairautos.pk`) exists. Safe & idempotent per cold start.
 */
export async function ensureOperatorAccounts(db: ErpDatabase): Promise<void> {
  if (accountsEnsured) return;
  if (accountsPromise) return accountsPromise;

  accountsPromise = (async () => {
    try {
      await db.execute(
        sql`UPDATE "user" SET "role" = 'admin1' WHERE "role" IN ('admin_1', 'admin', 'owner')`
      );
      await db.execute(
        sql`UPDATE "user" SET "role" = 'admin2' WHERE "role" IN ('admin_2', 'co_admin', 'partner')`
      );
      await db.execute(
        sql`UPDATE "user" SET "role" = 'counter' WHERE "role" IN ('cashier', 'billing_clerk')`
      );
      await db.execute(
        sql`UPDATE "user" SET "role" = 'admin1' WHERE LOWER("email") = 'admin1@umairautos.pk' AND "role" <> 'admin1'`
      );
      await db.execute(
        sql`UPDATE "user" SET "role" = 'admin2' WHERE LOWER("email") = 'admin2@umairautos.pk' AND "role" <> 'admin2'`
      );
      await db.execute(
        sql`UPDATE "user" SET "role" = 'accountant' WHERE LOWER("email") = 'accountant@umairautos.pk' AND "role" <> 'accountant'`
      );

      const defaultPassword = process.env.SEED_DEFAULT_PASSWORD ?? 'umair123';
      const targetAccounts = [
        { email: 'admin1@umairautos.pk', name: 'Admin 1 (Owner)', role: 'admin1' },
        { email: 'admin2@umairautos.pk', name: 'Admin 2 (Office)', role: 'admin2' },
        { email: 'accountant@umairautos.pk', name: 'Accountant', role: 'accountant' },
        { email: 'counter@umairautos.pk', name: 'Cashier / Counter', role: 'counter' },
      ];

      const internalAuth = betterAuth({
        appName: 'Umair Autos ERP (Karachi)',
        secret: process.env.BETTER_AUTH_SECRET || 'internal-seed-only-secret-32-chars',
        database: drizzleAdapter(db, { provider: 'pg', schema }),
        emailAndPassword: { enabled: true, disableSignUp: false },
        user: {
          additionalFields: {
            role: { type: 'string', required: false, defaultValue: 'counter', input: false },
          },
        },
      });

      const targetHash = await hashPassword(defaultPassword);

      for (const acc of targetAccounts) {
        let [existingUser] = await db
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(eq(schema.user.email, acc.email));

        if (!existingUser) {
          await internalAuth.api.signUpEmail({
            body: {
              email: acc.email,
              password: defaultPassword,
              name: acc.name,
            },
          });
          [existingUser] = await db
            .select({ id: schema.user.id })
            .from(schema.user)
            .where(eq(schema.user.email, acc.email));
        }

        await db
          .update(schema.user)
          .set({ role: acc.role, name: acc.name })
          .where(eq(schema.user.email, acc.email));

        if (existingUser) {
          const [cred] = await db
            .select({ id: schema.account.id, password: schema.account.password })
            .from(schema.account)
            .where(
              and(
                eq(schema.account.userId, existingUser.id),
                eq(schema.account.providerId, 'credential')
              )
            );
          if (cred) {
            const matches = cred.password
              ? await verifyPassword({ hash: cred.password, password: defaultPassword }).catch(() => false)
              : false;
            if (!matches) {
              await db
                .update(schema.account)
                .set({ password: targetHash })
                .where(eq(schema.account.id, cred.id));
            }
          }
        }
      }

      accountsEnsured = true;
    } catch (err) {
      accountsPromise = null;
      throw err;
    }
  })();

  return accountsPromise;
}
