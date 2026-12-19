import type { OperatorRole } from '../schemas/erpSchemas';

const CHANNEL_NAME = 'umair_autos_security_channel_v1';

export type SecurityBroadcastMessage =
  | { type: 'ROLE_CHANGED'; role: OperatorRole; deviceName: string; ts: number }
  | { type: 'SESSION_REVOKED'; reason: string; ts: number }
  | { type: 'STATE_MUTATED'; deviceName: string; ts: number };

let channel: BroadcastChannel | null = null;
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    channel = new BroadcastChannel(CHANNEL_NAME);
  }
} catch {
  // BroadcastChannel unavailable in restricted contexts
}

export function broadcastSecurityEvent(msg: SecurityBroadcastMessage): void {
  try {
    channel?.postMessage(msg);
  } catch {
    // ignore channel closure
  }
}

export function subscribeCrossTabSecurity(
  handlers: {
    onRoleChanged?: (role: OperatorRole, deviceName: string) => void;
    onSessionRevoked?: (reason: string) => void;
    onRemoteStateMutation?: (deviceName: string) => void;
  }
): () => void {
  const onMsg = (ev: MessageEvent<SecurityBroadcastMessage>) => {
    const data = ev.data;
    if (!data) return;
    if (data.type === 'ROLE_CHANGED') handlers.onRoleChanged?.(data.role, data.deviceName);
    else if (data.type === 'SESSION_REVOKED') handlers.onSessionRevoked?.(data.reason);
    else if (data.type === 'STATE_MUTATED') handlers.onRemoteStateMutation?.(data.deviceName);
  };

  channel?.addEventListener('message', onMsg);
  return () => {
    channel?.removeEventListener('message', onMsg);
  };
}

/**
 * Deterministic SHA-256 hash for local profile passwords (uses SubtleCrypto when available).
 */
export async function hashProfilePassword(raw: string): Promise<string> {
  const input = `umair-autos-v6:${raw}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic FNV-1a hex for non-secure test environments
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function getOrCreateDeviceFingerprint(): {
  id: string;
  fingerprint: string;
  browserInfo: string;
} {
  const fpKey = 'umair_autos_device_fp_v1';
  let fingerprint = '';
  try {
    fingerprint = localStorage.getItem(fpKey) || '';
    if (!fingerprint) {
      fingerprint =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `fp-${crypto.randomUUID().slice(0, 12)}`
          : `fp-${Date.now().toString(36)}`;
      localStorage.setItem(fpKey, fingerprint);
    }
  } catch {
    fingerprint = 'fp-plaza-main';
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'Desktop';
  const browser = /Edg/i.test(ua)
    ? 'Edge'
    : /Chrome/i.test(ua)
      ? 'Chrome'
      : /Firefox/i.test(ua)
        ? 'Firefox'
        : /Safari/i.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Mac/i.test(ua)
      ? 'macOS'
      : /Android/i.test(ua)
        ? 'Android'
        : /Linux/i.test(ua)
          ? 'Linux'
          : 'Device';
  return {
    id: `dev-${fingerprint}`,
    fingerprint,
    browserInfo: `${browser} · ${os}`,
  };
}
