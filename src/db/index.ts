import { Pool } from '@neondatabase/serverless';
import { drizzle, type NeonDatabase } from 'drizzle-orm/neon-serverless';
import * as schema from './schema.js';

export type ErpDatabase = NeonDatabase<typeof schema>;

let cachedPool: Pool | null = null;
let cachedDb: ErpDatabase | null = null;

/**
 * Resolves the Neon / PostgreSQL connection URL (supports both DATABASE_URL and Vercel Marketplace POSTGRES_URL).
 */
export function resolveDatabaseUrl(): string | undefined {
  if (typeof process === 'undefined') return undefined;
  const raw = process.env?.DATABASE_URL || process.env?.POSTGRES_URL;
  const trimmed = raw?.trim();
  return trimmed || undefined;
}

/**
 * Checks whether Neon Serverless Postgres is configured in runtime environment.
 */
export function isDatabaseConfigured(): boolean {
  return Boolean(resolveDatabaseUrl());
}

/**
 * Lazily returns a singleton Drizzle instance backed by @neondatabase/serverless Pool
 * so full ACID Postgres transactions (db.transaction) work without crashing unconfigured builds.
 */
export function getDb(): ErpDatabase | null {
  const url = resolveDatabaseUrl();
  if (!url) return null;

  if (!cachedDb) {
    cachedPool = new Pool({ connectionString: url });
    cachedDb = drizzle(cachedPool, { schema });
  }
  return cachedDb;
}

export async function closeDb(): Promise<void> {
  if (cachedPool) {
    await cachedPool.end();
    cachedPool = null;
    cachedDb = null;
  }
}
