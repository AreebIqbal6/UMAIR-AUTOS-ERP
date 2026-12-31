import { getCloudApiBaseUrl, isTauriDesktop } from '../utils/updater';

const DEVICE_STORAGE_KEY = 'umair_autos_device_terminal_name';
const DEFAULT_DEVICE_NAME = 'Madina Plaza Counter PC';

export function resolveApiUrl(path: string): string {
  if (!path.startsWith('/')) return path;
  if (isTauriDesktop()) {
    return `${getCloudApiBaseUrl()}${path}`;
  }
  return path;
}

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
  schemaReady?: boolean;
  version?: string;
  dbLatencyMs?: number;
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
    const res = await fetchWithTimeout(resolveApiUrl('/api/health'), { cache: 'no-store' }, 4_000);
    if (!res.ok) throw new Error('Health probe unavailable');
    const data = (await res.json()) as ApiHealthStatus;
    return data;
  } catch {
    return {
      ok: true,
      mode: 'standalone-local',
      timestamp: new Date().toISOString(),
    };
  }
}

export async function postErpMutation(
  endpoint: string,
  payload: Record<string, unknown> | unknown[],
  idempotencyKey?: string
): Promise<{ ok: boolean; status: number; error?: string }> {
  const res = await fetchWithTimeout(resolveApiUrl(endpoint), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Name': getRegisteredDeviceName(),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  let error: string | undefined;
  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as { error?: string } | null;
    if (typeof json?.error === 'string' && json.error.trim()) {
      error = json.error;
    }
  }
  return { ok: res.ok, status: res.status, error };
}

export async function fetchAuthSession(): Promise<{
  email: string | null;
  role: string | null;
}> {
  try {
    const res = await fetchWithTimeout(resolveApiUrl('/api/auth/get-session'), {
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
    const res = await fetchWithTimeout(resolveApiUrl('/api/erp/bootstrap'), {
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
