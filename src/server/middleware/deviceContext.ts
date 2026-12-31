import type { Context, Next } from 'hono';
import { getAuth } from '../../db/auth.js';
import { ensureErpSchema } from '../../db/ensureSchema.js';
import { getDb, isDatabaseConfigured, type ErpDatabase } from '../../db/index.js';
import { deviceTerminals, ownerAlerts } from '../../db/schema.js';
import type { AlertCategory, AlertSeverity, OperatorRole } from '../../schemas/erpSchemas.js';
import { normalizeOperatorRole } from '../../schemas/erpSchemas.js';

export interface RequestActorContext {
  userId: string;
  userName: string;
  role: OperatorRole;
  deviceName: string;
}

function sanitizeDeviceName(raw: string | undefined): string {
  const cleaned = (raw ?? 'Madina Plaza Counter PC').replace(/[^a-zA-Z0-9 ._\-/()]/g, '').trim();
  return cleaned.slice(0, 48) || 'Madina Plaza Counter PC';
}

function normalizeRole(raw: unknown): OperatorRole {
  return normalizeOperatorRole(raw);
}

/**
 * Resolves the authenticated Better Auth operator session and registered terminal device name.
 * Enforces 401 when Neon Postgres auth is active and no valid session exists.
 */
export async function requireAuthenticatedOperator(
  c: Context,
  next: Next
): Promise<Response | void> {
  if (!isDatabaseConfigured()) {
    return c.json(
      { ok: false, mode: 'standalone-local', error: 'Remote database is not configured; using local vault mode.' },
      503
    );
  }

  const db = getDb();
  if (!db) {
    return c.json({ ok: false, error: 'Database unavailable' }, 503);
  }

  await ensureErpSchema(db);

  const auth = getAuth();
  if (!auth) {
    return c.json({ ok: false, error: 'Authentication service unavailable' }, 503);
  }

  const sessionRes = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!sessionRes?.session || !sessionRes?.user) {
    return c.json({ ok: false, error: 'Authentication required' }, 401);
  }

  const deviceHeader = c.req.header('x-device-name');
  const sessionDevice = (sessionRes.session as { deviceName?: string }).deviceName;
  const deviceName = sanitizeDeviceName(deviceHeader || sessionDevice || 'Registered Terminal');
  const role = normalizeRole((sessionRes.user as { role?: string }).role);

  c.set('db', db);
  c.set('actor', {
    userId: sessionRes.user.id,
    userName: sessionRes.user.name,
    role,
    deviceName,
  } satisfies RequestActorContext);

  await next();
}

/**
 * Restricts an endpoint to specific operator roles (e.g. owner or manager).
 */
export function requireRoles(...allowed: OperatorRole[]) {
  return async (c: Context, next: Next): Promise<Response | void> => {
    const actor = c.get('actor') as RequestActorContext | undefined;
    if (!actor || !allowed.includes(actor.role)) {
      return c.json(
        { ok: false, error: `Requires role: ${allowed.join(' or ')}` },
        403
      );
    }
    await next();
  };
}

/**
 * Upserts the terminal record and inserts a cross-device Owner Notification entry.
 */
export async function emitOwnerAlert(
  dbOrTx: Pick<ErpDatabase, 'insert'>,
  input: {
    category: AlertCategory;
    severity?: AlertSeverity;
    deviceName: string;
    actorRole: OperatorRole;
    actorName?: string;
    title: string;
    detail: string;
    refId?: string;
    idempotencyKey?: string;
  }
): Promise<void> {
  const now = new Date();
  const deviceId = `dev-${input.deviceName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  await dbOrTx
    .insert(deviceTerminals)
    .values({
      id: deviceId,
      deviceName: input.deviceName,
      assignedRole: input.actorRole,
      lastActorName: input.actorName ?? 'Operator',
      lastSeenAt: now,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: deviceTerminals.deviceName,
      set: {
        assignedRole: input.actorRole,
        lastActorName: input.actorName ?? 'Operator',
        lastSeenAt: now,
      },
    });

  await dbOrTx
    .insert(ownerAlerts)
    .values({
      id: `alr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: now,
      category: input.category,
      severity: input.severity ?? 'info',
      deviceName: input.deviceName,
      actorRole: input.actorRole,
      title: input.title,
      detail: input.detail,
      refId: input.refId ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      read: false,
    })
    .onConflictDoNothing();
}
