export const WALKING_CUSTOMER_LABEL = 'Walking Customer (Cash)';

/**
 * Safely formats any numeric value (including undefined/null/NaN from stripped or legacy payloads).
 */
export function fmtNum(value: unknown, locale = 'en-US'): string {
  const n = typeof value === 'number' ? value : Number(value);
  return (Number.isFinite(n) ? n : 0).toLocaleString(locale);
}

/**
 * Formats integer PKR amount consistently with comma separators (e.g. "Rs 28,111,000").
 */
export function formatPkr(amount: unknown): string {
  const n = typeof amount === 'number' ? amount : Number(amount);
  const safe = Number.isFinite(n) ? Math.round(n) : 0;
  if (safe < 0) return `-Rs ${Math.abs(safe).toLocaleString('en-US')}`;
  return `Rs ${safe.toLocaleString('en-US')}`;
}

/**
 * Formats grammatically correct singular/plural label (e.g. "1 bill" / "3 bills", "1 pc" / "5 pcs").
 */
export function pluralize(count: number, singular: string, plural?: string): string {
  const safe = Math.abs(count);
  const word = safe === 1 ? singular : (plural ?? `${singular}s`);
  return `${count} ${word}`;
}

/**
 * Normalizes radiator row strings so "3", "3R", "3 Row", or "3 RowR" all display cleanly as "3 Row".
 */
export function formatRowsLabel(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/(\d+)/);
  if (match) return `${match[1]} Row`;
  return trimmed.replace(/\s*RowR$/i, ' Row').replace(/\s*R$/i, ' Row');
}

/**
 * Maps legacy or modern payment method labels to their cash-vs-bank bucket.
 */
export function isCashMethod(method?: string | null): boolean {
  return (method ?? '').trim().toLowerCase() === 'cash';
}

export function isBankOrDigitalMethod(method?: string | null): boolean {
  const m = (method ?? '').trim().toLowerCase();
  return m === 'bank' || m === 'bank transfer' || m === 'jazzcash' || m === 'easypaisa';
}

export function normalizeBaseMethod(method?: string | null): 'Cash' | 'Bank' {
  return isCashMethod(method) ? 'Cash' : 'Bank';
}

/**
 * Formats a compact, user-friendly payment method display label.
 */
export function formatPaymentMethod(method: string): string {
  if (method === 'Bank') return 'Bank Transfer';
  return method;
}

/**
 * Compresses raw UUID voucher IDs (e.g. "LG-P-5152A8D1-D6DC-..." -> "LG-5152A8")
 * while leaving short sequential numbers ("INV-1050", "EXP-0001") untouched.
 */
export function formatVoucherId(raw?: string | null): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  const uuidMatch = trimmed.match(/^([A-Z]{2,4})-(?:[A-Z]+-)?([0-9A-Fa-f]{6})[0-9A-Fa-f-]{14,}$/);
  if (uuidMatch) {
    return `${uuidMatch[1].toUpperCase()}-${uuidMatch[2].toUpperCase()}`;
  }
  return trimmed;
}
