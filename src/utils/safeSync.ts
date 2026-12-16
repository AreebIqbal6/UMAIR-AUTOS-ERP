import { idbGet, idbSet } from './idbStorage';
import { fetchApiHealth, postErpMutation } from '../lib/apiClient';

export interface OfflineSyncMutation {
  id: string;
  kind:
    | 'INVOICE'
    | 'STOCK_INTAKE'
    | 'TRANSFER_GODAM'
    | 'PAYMENT'
    | 'EXPENSE'
    | 'SHIFT_CLOSE'
    | 'ADD_WAREHOUSE'
    | 'ADD_BRAND'
    | 'ADD_CUSTOMER'
    | 'ADD_PRODUCT'
    | 'UPDATE_PRICING'
    | 'RECEIVE_BATCH'
    | 'CREATE_APPROVAL'
    | 'LEDGER_ADJUSTMENT'
    | 'INVOICE_RETURN'
    | 'DEVICE_REQUEST'
    | 'PROFILE_PERMISSIONS';
  summary: string;
  payload: Record<string, unknown>;
  createdAt: string;
  retryCount?: number;
  lastError?: string;
}

const SYNC_QUEUE_KEY = 'maxim_offline_sync_queue_v1';

// Sequential mutex lock serializes all read-modify-write IDB queue operations so
// concurrent mutations created mid-flush are never overwritten.
let queueLock: Promise<unknown> = Promise.resolve();
function withQueueLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = queueLock.then(fn, fn);
  queueLock = next.catch(() => undefined);
  return next;
}

let activeFlushPromise: Promise<{
  flushed: number;
  remaining: number;
  status: 'synced' | 'offline' | 'local-only';
}> | null = null;

export async function getPendingSyncQueue(): Promise<OfflineSyncMutation[]> {
  return idbGet<OfflineSyncMutation[]>(SYNC_QUEUE_KEY, []);
}

export async function enqueueSyncMutation(
  kind: OfflineSyncMutation['kind'],
  summary: string,
  payload: Record<string, unknown>
): Promise<number> {
  return withQueueLock(async () => {
    const queue = await getPendingSyncQueue();
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `sync-${crypto.randomUUID()}`
        : `sync-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const next: OfflineSyncMutation[] = [
      ...queue,
      {
        id,
        kind,
        summary,
        payload,
        createdAt: new Date().toISOString(),
        retryCount: 0,
      },
    ];
    await idbSet(SYNC_QUEUE_KEY, next);
    return next.length;
  });
}

export async function clearSyncQueue(): Promise<void> {
  return withQueueLock(async () => {
    await idbSet<OfflineSyncMutation[]>(SYNC_QUEUE_KEY, []);
  });
}

const KIND_ENDPOINT_MAP: Record<
  OfflineSyncMutation['kind'],
  | '/api/erp/invoices'
  | '/api/erp/intake'
  | '/api/erp/transfer'
  | '/api/erp/payments'
  | '/api/erp/expenses'
  | '/api/erp/shifts'
  | '/api/erp/warehouses'
  | '/api/erp/brands'
  | '/api/erp/customers'
  | '/api/erp/products'
  | '/api/erp/pricing'
  | '/api/erp/receiving-batches'
  | '/api/erp/approvals'
  | '/api/erp/ledger-adjustments'
  | '/api/erp/returns'
  | '/api/erp/devices/request'
  | '/api/erp/permissions'
> = {
  INVOICE: '/api/erp/invoices',
  STOCK_INTAKE: '/api/erp/intake',
  TRANSFER_GODAM: '/api/erp/transfer',
  PAYMENT: '/api/erp/payments',
  EXPENSE: '/api/erp/expenses',
  SHIFT_CLOSE: '/api/erp/shifts',
  ADD_WAREHOUSE: '/api/erp/warehouses',
  ADD_BRAND: '/api/erp/brands',
  ADD_CUSTOMER: '/api/erp/customers',
  ADD_PRODUCT: '/api/erp/products',
  UPDATE_PRICING: '/api/erp/pricing',
  RECEIVE_BATCH: '/api/erp/receiving-batches',
  CREATE_APPROVAL: '/api/erp/approvals',
  LEDGER_ADJUSTMENT: '/api/erp/ledger-adjustments',
  INVOICE_RETURN: '/api/erp/returns',
  DEVICE_REQUEST: '/api/erp/devices/request',
  PROFILE_PERMISSIONS: '/api/erp/permissions',
};

async function performFlush(): Promise<{
  flushed: number;
  remaining: number;
  status: 'synced' | 'offline' | 'local-only';
}> {
  const snapshot = await getPendingSyncQueue();
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { flushed: 0, remaining: snapshot.length, status: 'offline' };
  }

  const health = await fetchApiHealth();
  if (health.mode !== 'neon-postgres') {
    return { flushed: 0, remaining: snapshot.length, status: 'local-only' };
  }
  if (snapshot.length === 0) {
    return { flushed: 0, remaining: 0, status: 'synced' };
  }

  let flushed = 0;
  const succeededIds = new Set<string>();
  const failureUpdates = new Map<string, { retryCount: number; lastError: string }>();

  for (const item of snapshot) {
    const endpoint = KIND_ENDPOINT_MAP[item.kind];
    if (!endpoint) continue;
    try {
      const res = await postErpMutation(endpoint, item.payload, item.id);
      if (res.ok) {
        flushed++;
        succeededIds.add(item.id);
        continue;
      }
      // 4xx conflicts/validation failures other than 401/429 are retained with lastError
      failureUpdates.set(item.id, {
        retryCount: (item.retryCount ?? 0) + 1,
        lastError: `HTTP ${res.status}`,
      });
    } catch (err) {
      failureUpdates.set(item.id, {
        retryCount: (item.retryCount ?? 0) + 1,
        lastError: err instanceof Error ? err.message : 'Network error',
      });
    }
  }

  // Merge strictly under lock so mutations added mid-flush are never dropped
  const remainingCount = await withQueueLock(async () => {
    const latest = await getPendingSyncQueue();
    const updated = latest
      .filter((item) => !succeededIds.has(item.id))
      .map((item) => {
        const fail = failureUpdates.get(item.id);
        return fail ? { ...item, ...fail } : item;
      });
    await idbSet(SYNC_QUEUE_KEY, updated);
    return updated.length;
  });

  return { flushed, remaining: remainingCount, status: 'synced' };
}

export async function flushSyncQueue(): Promise<{
  flushed: number;
  remaining: number;
  status: 'synced' | 'offline' | 'local-only';
}> {
  if (activeFlushPromise) return activeFlushPromise;
  activeFlushPromise = performFlush().finally(() => {
    activeFlushPromise = null;
  });
  return activeFlushPromise;
}
