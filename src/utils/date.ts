export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns today's calendar date in Asia/Karachi (PKT, UTC+5) formatted as YYYY-MM-DD
 * so counter billing never drifts to yesterday between 00:00 and 04:59 AM PKT.
 */
export function getKarachiTodayIso(now: Date = new Date()): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    if (ISO_DATE_REGEX.test(formatted)) {
      return formatted;
    }
  } catch {
    // Fallback below if Intl timeZone support is restricted
  }
  const pkt = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  const y = pkt.getUTCFullYear();
  const m = String(pkt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(pkt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats a UTC ISO timestamp for display in Asia/Karachi (PKT).
 */
export function formatKarachiDateTime(isoUtc: string): string {
  const dt = new Date(isoUtc);
  if (Number.isNaN(dt.getTime())) return isoUtc;
  try {
    return new Intl.DateTimeFormat('en-PK', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
  } catch {
    const pkt = new Date(dt.getTime() + 5 * 60 * 60 * 1000);
    return `${pkt.toISOString().slice(0, 16).replace('T', ' ')} PKT`;
  }
}

/**
 * Adds a whole number of calendar days to an ISO YYYY-MM-DD date using UTC arithmetic.
 */
export function addDaysToIso(isoDate: string, days: number): string {
  const baseMs = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(baseMs)) return isoDate;
  const shifted = new Date(baseMs + days * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Whole calendar days elapsed between two ISO YYYY-MM-DD dates (later - earlier).
 */
export function diffDaysIso(laterIso: string, earlierIso: string): number {
  const t1 = Date.parse(`${laterIso}T00:00:00Z`);
  const t2 = Date.parse(`${earlierIso}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 0;
  return Math.max(0, Math.round((t1 - t2) / 86_400_000));
}

/**
 * Returns the YYYY-MM month prefix in Asia/Karachi (PKT).
 */
export function getKarachiMonthPrefix(now: Date = new Date()): string {
  return getKarachiTodayIso(now).slice(0, 7);
}
