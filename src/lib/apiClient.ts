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

export async function fetchApiHealth(): Promise<ApiHealthStatus> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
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
    | '/api/erp/warehouses',
  payload: Record<string, unknown>,
  idempotencyKey?: string
): Promise<{ ok: boolean; status: number }> {
  const res = await fetch(endpoint, {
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
    const res = await fetch('/api/auth/get-session', {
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
    const res = await fetch('/api/erp/bootstrap', {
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
