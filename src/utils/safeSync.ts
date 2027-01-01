import { idbGet, idbSet } from './idbStorage';
import {
  fetchApiHealth,
  getRegisteredDeviceName,
  postErpMutation,
  resetBootstrapEtagCache,
} from '../lib/apiClient';
import { broadcastSecurityEvent } from './authSecurity';

export interface OfflineSyncMutation {
  id: string;
  kind:
    | 'INVOICE'
    | 'POST_DRAFT_INVOICE'
    | 'VOID_INVOICE'
    | 'STOCK_INTAKE'
    | 'TRANSFER_GODAM'
    | 'VOID_TRANSFER'
    | 'PAYMENT'
    | 'EXPENSE'
    | 'VOID_EXPENSE'
    | 'SHIFT_CLOSE'
    | 'ADD_WAREHOUSE'
    | 'REMOVE_WAREHOUSE'
    | 'ADD_BRAND'
    | 'ADD_CUSTOMER'
    | 'ADD_SUPPLIER'
    | 'UPDATE_SUPPLIER'
    | 'DELETE_SUPPLIER'
    | 'ADD_PRODUCT'
    | 'UPDATE_PRODUCT'
    | 'ARCHIVE_PRODUCT'
    | 'UPDATE_PRICING'
    | 'RECEIVE_BATCH'
    | 'CREATE_APPROVAL'
    | 'APPROVAL_DECIDE'
    | 'APPROVAL_UNDO'
    | 'ALERT_READ'
    | 'ALERTS_READ_ALL'
    | 'LEDGER_ADJUSTMENT'
    | 'INVOICE_RETURN'
    | 'SUPPLIER_PAYMENT'
    | 'OPENING_STOCK'
    | 'OPENING_BALANCES'
    | 'SAVE_SETTINGS'
    | 'UPSERT_BANK_ACCOUNT'
    | 'DELETE_BANK_ACCOUNT'
    | 'DEVICE_REQUEST'
    | 'DEVICE_DECIDE'
    | 'DELETE_DEVICE'
    | 'PROFILE_PERMISSIONS';
  summary: string;
  payload: Record<string, unknown> | unknown[];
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

export type SyncConflict = {
  id: string;
  summary: string;
  reason: string;
};

export type SyncFlushResult = {
  flushed: number;
  remaining: number;
  status: 'synced' | 'offline' | 'local-only';
  droppedConflicts?: SyncConflict[];
  authExpired?: boolean;
};

let activeFlushPromise: Promise<SyncFlushResult> | null = null;
let autoFlushTimer: ReturnType<typeof setTimeout> | null = null;
let syncFlushListener: ((res: SyncFlushResult) => void) | null = null;

export function registerSyncFlushListener(cb: ((res: SyncFlushResult) => void) | null): void {
  syncFlushListener = cb;
}

function scheduleAutoSyncFlush(delayMs = 250): void {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (autoFlushTimer) clearTimeout(autoFlushTimer);
  autoFlushTimer = setTimeout(() => {
    autoFlushTimer = null;
    void flushSyncQueue().then((res) => {
      syncFlushListener?.(res);
    });
  }, delayMs);
}

export async function getPendingSyncQueue(): Promise<OfflineSyncMutation[]> {
  return idbGet<OfflineSyncMutation[]>(SYNC_QUEUE_KEY, []);
}

export async function enqueueSyncMutation(
  kind: OfflineSyncMutation['kind'],
  summary: string,
  payload: Record<string, unknown> | unknown[]
): Promise<number> {
  const count = await withQueueLock(async () => {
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
  scheduleAutoSyncFlush();
  return count;
}

export async function clearSyncQueue(): Promise<void> {
  return withQueueLock(async () => {
    await idbSet<OfflineSyncMutation[]>(SYNC_QUEUE_KEY, []);
  });
}

export const KIND_ENDPOINT_MAP: Record<OfflineSyncMutation['kind'], string> = {
  INVOICE: '/api/erp/invoices',
  POST_DRAFT_INVOICE: '/api/erp/invoices/post',
  VOID_INVOICE: '/api/erp/invoices/void',
  STOCK_INTAKE: '/api/erp/intake',
  TRANSFER_GODAM: '/api/erp/transfer',
  VOID_TRANSFER: '/api/erp/transfers/void',
  PAYMENT: '/api/erp/payments',
  EXPENSE: '/api/erp/expenses',
  VOID_EXPENSE: '/api/erp/expenses/void',
  SHIFT_CLOSE: '/api/erp/shifts',
  ADD_WAREHOUSE: '/api/erp/warehouses',
  REMOVE_WAREHOUSE: '/api/erp/warehouses/remove',
  ADD_BRAND: '/api/erp/brands',
  ADD_CUSTOMER: '/api/erp/customers',
  ADD_SUPPLIER: '/api/erp/suppliers',
  UPDATE_SUPPLIER: '/api/erp/suppliers/update',
  DELETE_SUPPLIER: '/api/erp/suppliers/delete',
  ADD_PRODUCT: '/api/erp/products',
  UPDATE_PRODUCT: '/api/erp/products/update',
  ARCHIVE_PRODUCT: '/api/erp/products/archive',
  UPDATE_PRICING: '/api/erp/pricing',
  RECEIVE_BATCH: '/api/erp/receiving-batches',
  CREATE_APPROVAL: '/api/erp/approvals',
  APPROVAL_DECIDE: '/api/erp/approvals/decide',
  APPROVAL_UNDO: '/api/erp/approvals/undo',
  ALERT_READ: '/api/erp/alerts/read',
  ALERTS_READ_ALL: '/api/erp/alerts/read-all',
  LEDGER_ADJUSTMENT: '/api/erp/ledger-adjustments',
  INVOICE_RETURN: '/api/erp/returns',
  SUPPLIER_PAYMENT: '/api/erp/supplier-payments',
  OPENING_STOCK: '/api/erp/opening-stock',
  OPENING_BALANCES: '/api/erp/opening-balances',
  SAVE_SETTINGS: '/api/erp/settings',
  UPSERT_BANK_ACCOUNT: '/api/erp/bank-accounts',
  DELETE_BANK_ACCOUNT: '/api/erp/bank-accounts/delete',
  DEVICE_REQUEST: '/api/erp/devices/request',
  DEVICE_DECIDE: '/api/erp/devices/decide',
  DELETE_DEVICE: '/api/erp/devices/delete',
  PROFILE_PERMISSIONS: '/api/erp/permissions',
};

async function performFlush(): Promise<SyncFlushResult> {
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
  let authExpired = false;
  const completedIds = new Set<string>();
  const droppedConflicts: SyncConflict[] = [];
  const failureUpdates = new Map<string, { retryCount: number; lastError: string }>();

  for (const item of snapshot) {
    const endpoint = KIND_ENDPOINT_MAP[item.kind];
    if (!endpoint) continue;
    try {
      const res = await postErpMutation(endpoint, item.payload, item.id);
      if (res.ok) {
        flushed++;
        completedIds.add(item.id);
        continue;
      }
      if (res.status === 401) {
        authExpired = true;
      }
      // Drop deterministic 4xx conflicts/rejections (400/403/404/409) so stale queued mutations
      // never freeze cloud sync or drift balances across Admin 1 / Admin 2 / Accountant / Cashier.
      if (res.status === 400 || res.status === 403 || res.status === 404 || res.status === 409) {
        completedIds.add(item.id);
        droppedConflicts.push({
          id: item.id,
          summary: item.summary,
          reason: res.error || `Rejected by server (HTTP ${res.status})`,
        });
        continue;
      }
      // Transient 401/429/5xx are retained for retry
      failureUpdates.set(item.id, {
        retryCount: (item.retryCount ?? 0) + 1,
        lastError: res.error || `HTTP ${res.status}`,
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
      .filter((item) => !completedIds.has(item.id))
      .map((item) => {
        const fail = failureUpdates.get(item.id);
        return fail ? { ...item, ...fail } : item;
      });
    await idbSet(SYNC_QUEUE_KEY, updated);
    return updated.length;
  });

  if (flushed > 0 || droppedConflicts.length > 0) {
    resetBootstrapEtagCache();
    broadcastSecurityEvent({
      type: 'STATE_MUTATED',
      deviceName: getRegisteredDeviceName(),
      ts: Date.now(),
    });
  }

  return {
    flushed,
    remaining: remainingCount,
    status: 'synced',
    droppedConflicts,
    ...(authExpired ? { authExpired: true } : {}),
  };
}

export async function flushSyncQueue(): Promise<SyncFlushResult> {
  if (activeFlushPromise) return activeFlushPromise;
  activeFlushPromise = performFlush().finally(() => {
    activeFlushPromise = null;
  });
  return activeFlushPromise;
}
