import { randomUUID } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';

export interface StructuredLogEvent {
  ts: string;
  level: 'info' | 'warn' | 'error';
  reqId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  actorRole?: string;
  error?: string;
}

const REDACT_KEYS = /password|secret|token|cookie|authorization|apikey|api_key/i;

function sanitizeRequestId(raw: string | undefined): string {
  const cleaned = (raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || randomUUID();
}

export function sanitizeLogMessage(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(password|token|secret|cookie)=([^&\s]+)/gi, '$1=[REDACTED]')
    .slice(0, 320);
}

export function logStructuredEvent(event: StructuredLogEvent): void {
  const safe: Record<string, unknown> = {
    ts: event.ts,
    level: event.level,
    reqId: event.reqId,
    method: event.method,
    path: event.path,
    status: event.status,
    durationMs: event.durationMs,
  };
  if (event.actorRole && !REDACT_KEYS.test(event.actorRole)) {
    safe.actorRole = event.actorRole;
  }
  if (event.error) {
    safe.error = sanitizeLogMessage(event.error);
  }
  const line = JSON.stringify(safe);
  if (event.level === 'error') {
    console.error(line);
  } else if (event.level === 'warn') {
    console.warn(line);
  } else if (process.env.NODE_ENV === 'production' || process.env.LOG_REQUESTS === '1') {
    process.stdout.write(`${line}\n`);
  }
}

export function getRequestId(c: Context): string {
  const existing = (c.get as (k: string) => unknown)('reqId');
  return typeof existing === 'string' && existing ? existing : 'unknown';
}

export function createObservabilityMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    const reqId = sanitizeRequestId(c.req.header('x-request-id'));
    (c.set as (k: string, v: unknown) => void)('reqId', reqId);
    c.header('X-Request-Id', reqId);

    const start = Date.now();
    await next();
    const durationMs = Date.now() - start;
    const status = c.res.status;
    const actor = (c.get as (k: string) => { role?: string } | undefined)('actor');

    logStructuredEvent({
      ts: new Date().toISOString(),
      level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
      reqId,
      method: c.req.method,
      path: c.req.path,
      status,
      durationMs,
      actorRole: actor?.role,
    });
  };
}
