import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { Context, Next } from 'hono';
import { sql } from 'drizzle-orm';
import { getDb, isDatabaseConfigured } from '../../db/index.js';
import { ensureErpSchema, isSchemaReady } from '../../db/ensureSchema.js';

const RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>();
const STATE_CHANGING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

export const TAURI_ORIGINS = [
  'http://tauri.localhost',
  'https://tauri.localhost',
  'tauri://localhost',
];

export function getAllowedOrigins(): string[] {
  return [
    'http://localhost:5173',
    'http://localhost:4173',
    'https://umairautoserp.vercel.app',
    ...TAURI_ORIGINS,
    ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
  ];
}

export function isTrustedRequestOrigin(
  method: string,
  headers: { origin?: string; referer?: string; secFetchSite?: string }
): { ok: true } | { ok: false; error: string } {
  if (!STATE_CHANGING_METHODS.has(method)) return { ok: true };
  // Desktop Tauri WebView2 sends Sec-Fetch-Site: cross-site from tauri.localhost to the cloud API.
  if (headers.origin && TAURI_ORIGINS.includes(headers.origin)) {
    return { ok: true };
  }
  if (headers.secFetchSite === 'cross-site') {
    return { ok: false, error: 'Cross-site request blocked' };
  }
  const allowed = getAllowedOrigins();
  if (headers.origin) {
    return allowed.includes(headers.origin)
      ? { ok: true }
      : { ok: false, error: 'Untrusted request origin' };
  }
  if (headers.referer) {
    try {
      return allowed.includes(new URL(headers.referer).origin)
        ? { ok: true }
        : { ok: false, error: 'Untrusted request referer' };
    } catch {
      return { ok: false, error: 'Invalid request referer' };
    }
  }
  return { ok: true };
}

export function requireTrustedOrigin() {
  return async (c: Context, next: Next) => {
    const check = isTrustedRequestOrigin(c.req.method, {
      origin: c.req.header('origin'),
      referer: c.req.header('referer'),
      secFetchSite: c.req.header('sec-fetch-site'),
    });
    if (!check.ok) {
      return c.json({ ok: false, error: check.error }, 403);
    }
    return next();
  };
}

function resolveClientIp(c: Context): string {
  const vercelIp = c.req.header('x-vercel-forwarded-for')?.split(',').pop()?.trim();
  const realIp = c.req.header('x-real-ip')?.trim();
  const xffTail = c.req.header('x-forwarded-for')?.split(',').pop()?.trim();
  return vercelIp || realIp || xffTail || 'local';
}

function checkMemoryRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retrySec: number } {
  const now = Date.now();
  const existing = RATE_BUCKETS.get(key);
  if (!existing || existing.resetAt <= now) {
    RATE_BUCKETS.set(key, { count: 1, resetAt: now + windowMs });
    if (RATE_BUCKETS.size > 2000) {
      for (const [k, v] of RATE_BUCKETS.entries()) {
        if (v.resetAt <= now) RATE_BUCKETS.delete(k);
      }
    }
    return { allowed: true, retrySec: 0 };
  }
  if (existing.count >= maxRequests) {
    return { allowed: false, retrySec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  existing.count += 1;
  return { allowed: true, retrySec: 0 };
}

/**
 * Distributed serverless sliding-window rate limiter backed by Neon Postgres (`api_rate_limits`),
 * with automatic bounded in-memory fallback when running standalone or during unit tests.
 */
export function rateLimit(maxRequests: number, windowMs: number) {
  return async (c: Context, next: Next) => {
    const clientIp = resolveClientIp(c);
    const scope = c.req.path.startsWith('/api/auth') ? 'auth' : 'erp';
    const key = `${scope}:${clientIp}`;

    if (isDatabaseConfigured()) {
      const db = getDb();
      if (db) {
        try {
          if (!isSchemaReady()) {
            await ensureErpSchema(db);
          }
          const nextResetIso = new Date(Date.now() + windowMs).toISOString();
          const res = await db.execute(sql`
            INSERT INTO "api_rate_limits" ("bucket_key", "count", "reset_at")
            VALUES (${key}, 1, ${nextResetIso}::timestamp)
            ON CONFLICT ("bucket_key") DO UPDATE SET
              "count" = CASE
                WHEN "api_rate_limits"."reset_at" <= now() THEN 1
                ELSE "api_rate_limits"."count" + 1
              END,
              "reset_at" = CASE
                WHEN "api_rate_limits"."reset_at" <= now() THEN ${nextResetIso}::timestamp
                ELSE "api_rate_limits"."reset_at"
              END
            RETURNING "count", "reset_at"
          `);
          const row = res.rows[0] as { count?: number | string; reset_at?: string | Date } | undefined;
          const count = Number(row?.count ?? 1);
          if (count > maxRequests) {
            const resetMs = row?.reset_at ? new Date(row.reset_at).getTime() : Date.now() + windowMs;
            const retrySec = Math.max(1, Math.ceil((resetMs - Date.now()) / 1000));
            c.header('Retry-After', String(retrySec));
            return c.json({ ok: false, error: 'Too many requests. Please slow down.' }, 429);
          }
          return next();
        } catch {
          // Graceful fallback to local memory bucket if transient DB error occurs
        }
      }
    }

    const mem = checkMemoryRateLimit(key, maxRequests, windowMs);
    if (!mem.allowed) {
      c.header('Retry-After', String(mem.retrySec));
      return c.json({ ok: false, error: 'Too many requests. Please slow down.' }, 429);
    }
    return next();
  };
}

export function timingSafeBearerMatch(
  authHeader: string | undefined,
  secret: string | undefined
): boolean {
  if (!authHeader || !secret) return false;
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function sanitizeIdempotencyId(prefix: string, rawKey: string | undefined): string {
  const cleaned = (rawKey ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned ? `${prefix}-${cleaned}` : `${prefix}-${randomUUID()}`;
}
