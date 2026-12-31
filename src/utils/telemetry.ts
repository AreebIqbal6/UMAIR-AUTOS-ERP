import { CURRENT_APP_VERSION } from './versionEnforcer';

export type TelemetrySource = 'boundary' | 'window' | 'promise' | 'api';

export interface TelemetryEvent {
  id: string;
  ts: string;
  source: TelemetrySource;
  message: string;
  route: string;
  version: string;
}

const STORAGE_KEY = 'umair_erp_telemetry_v1';
const MAX_EVENTS = 50;
let initialized = false;
let memoryBuffer: TelemetryEvent[] = [];

function redactSensitive(raw: string): string {
  return raw
    .replace(/([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '[email]')
    .replace(/(password|token|secret|key|cookie)=([^&\s]+)/gi, '$1=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 320);
}

function readBuffer(): TelemetryEvent[] {
  if (typeof window === 'undefined') return memoryBuffer;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return memoryBuffer;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TelemetryEvent[]) : memoryBuffer;
  } catch {
    return memoryBuffer;
  }
}

function writeBuffer(events: TelemetryEvent[]): void {
  const trimmed = events.slice(-MAX_EVENTS);
  memoryBuffer = trimmed;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function sendOptionalRemoteBeacon(event: TelemetryEvent): void {
  try {
    const dsn = import.meta.env?.VITE_SENTRY_DSN as string | undefined;
    if (!dsn || !dsn.startsWith('https://')) return;
    const parsed = new URL(dsn);
    const projectId = parsed.pathname.replace(/^\/+/, '');
    if (!projectId) return;
    const envelopeUrl = `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`;
    const header = JSON.stringify({ sent_at: event.ts, dsn });
    const itemHeader = JSON.stringify({ type: 'event' });
    const payload = JSON.stringify({
      event_id: event.id.replace(/[^a-f0-9]/gi, '').padEnd(32, '0').slice(0, 32),
      timestamp: event.ts,
      level: 'error',
      release: `umair-autos-erp@${event.version}`,
      message: `${event.source}: ${event.message}`,
      tags: { route: event.route, source: event.source },
    });
    void fetch(envelopeUrl, {
      method: 'POST',
      keepalive: true,
      body: `${header}\n${itemHeader}\n${payload}`,
    }).catch(() => {});
  } catch {
    // never let telemetry throw
  }
}

export function captureClientError(
  source: TelemetrySource,
  err: unknown,
  routeOverride?: string
): TelemetryEvent {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Unexpected runtime error';
  const event: TelemetryEvent = {
    id: `err-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toISOString(),
    source,
    message: redactSensitive(rawMessage),
    route:
      routeOverride ||
      (typeof window !== 'undefined' ? window.location.pathname : '/'),
    version: CURRENT_APP_VERSION,
  };
  const next = [...readBuffer(), event];
  writeBuffer(next);
  sendOptionalRemoteBeacon(event);
  return event;
}

export function getClientTelemetryEvents(): TelemetryEvent[] {
  return readBuffer();
}

export function clearClientTelemetryEvents(): void {
  writeBuffer([]);
}

export function initGlobalErrorTelemetry(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('error', (event) => {
    captureClientError('window', event.error ?? event.message);
  });

  window.addEventListener('unhandledrejection', (event) => {
    captureClientError('promise', event.reason);
  });
}

export function buildSanitizedDiagnosticsBundle(input: {
  runtime: string;
  apiHealth: {
    ok: boolean;
    mode: string;
    schemaReady?: boolean;
    dbLatencyMs?: number;
  } | null;
  trialBalance: {
    isBalanced: boolean;
    journalCount: number;
    totalDebits: number;
    totalCredits: number;
    imbalance: number;
  };
  booksLockedUntil: string | null;
  counts: {
    products: number;
    invoices: number;
    customers: number;
    warehouses: number;
  };
}): string {
  const bundle = {
    system: 'Umair Autos ERP Diagnostics',
    generatedAt: new Date().toISOString(),
    version: CURRENT_APP_VERSION,
    runtime: input.runtime,
    apiHealth: input.apiHealth,
    booksLockedUntil: input.booksLockedUntil,
    accountingIntegrity: input.trialBalance,
    counts: input.counts,
    recentClientErrors: getClientTelemetryEvents().slice(-20),
  };
  return JSON.stringify(bundle, null, 2);
}
