const DEVICE_STORAGE_KEY = 'umair_autos_device_terminal_name';
const DEFAULT_DEVICE_NAME = 'Madina Plaza Counter PC';

export function getRegisteredDeviceName(): string {
  try {
    const raw = localStorage.getItem(DEVICE_STORAGE_KEY);
    const cleaned = (raw ?? '').trim();
    return cleaned || DEFAULT_DEVICE_NAME;
  } catch {
    return DEFAULT_DEVICE_NAME;
  }
}

export function setRegisteredDeviceName(name: string): string {
  const sanitized = name.replace(/[^a-zA-Z0-9 ._\-/()]/g, '').trim().slice(0, 48);
  const finalName = sanitized || DEFAULT_DEVICE_NAME;
  try {
    localStorage.setItem(DEVICE_STORAGE_KEY, finalName);
  } catch {
    // ignore storage restriction
  }
  return finalName;
}

export interface ApiHealthStatus {
  ok: boolean;
  mode: 'neon-postgres' | 'standalone-local';
  timestamp: string;
}

const REQUEST_TIMEOUT_MS = 10_000;

async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function fetchApiHealth(): Promise<ApiHealthStatus> {
  if (typeof process !== 'undefined' && process.env?.VITEST) {
    return {
      ok: true,
      mode: 'standalone-local',
      timestamp: new Date().toISOString(),
    };
  }
  try {
    const res = await fetchWithTimeout('/api/health', { cache: 'no-store' }, 4_000);
    if (!res.ok) throw new Error('Health probe unavailable');
    return (await res.json()) as ApiHealthStatus;
  } catch {
    return {
      ok: true,
      mode: 'standalone-local',
      timestamp: new Date().toISOString(),
    };
  }
}

export async function postErpMutation(
  endpoint:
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
    | '/api/erp/permissions',
  payload: Record<string, unknown>,
  idempotencyKey?: string
): Promise<{ ok: boolean; status: number }> {
  const res = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Name': getRegisteredDeviceName(),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  return { ok: res.ok, status: res.status };
}

export async function fetchAuthSession(): Promise<{
  email: string | null;
  role: string | null;
}> {
  try {
    const res = await fetchWithTimeout('/api/auth/get-session', {
      cache: 'no-store',
      credentials: 'include',
    });
    if (!res.ok) return { email: null, role: null };
    const data = (await res.json()) as { user?: { email?: string; role?: string } } | null;
    return {
      email: data?.user?.email ?? null,
      role: data?.user?.role ?? null,
    };
  } catch {
    return { email: null, role: null };
  }
}

export async function fetchCloudBootstrap(): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchWithTimeout('/api/erp/bootstrap', {
      cache: 'no-store',
      credentials: 'include',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { ok?: boolean; data?: Record<string, unknown> };
    return json.ok && json.data ? json.data : null;
  } catch {
    return null;
  }
}
