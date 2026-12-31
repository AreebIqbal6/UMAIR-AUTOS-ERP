import { saveBlobAsFile } from './saveFile';

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Sanitizes a value for Excel/CSV cells to prevent DDE / CSV formula injection
 * when workbooks are opened in Microsoft Excel or LibreOffice Calc.
 */
export function sanitizeSpreadsheetCell(val: unknown): string | number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  const str = String(val ?? '').replace(/\0/g, '');
  if (str.length === 0) return '';
  if (FORMULA_PREFIX_RE.test(str) || FORMULA_PREFIX_RE.test(str.trimStart())) {
    return `'${str}`;
  }
  return str;
}

/**
 * Applies formula-injection neutralization and RFC-4180 CSV quoting.
 */
export function escapeCsvField(val: unknown): string {
  const safe = sanitizeSpreadsheetCell(val);
  if (typeof safe === 'number') return String(safe);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Triggers a client Blob file download and defers object URL revocation
 * so Safari/iOS WebKit does not abort reading the blob mid-click.
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  void saveBlobAsFile(blob, filename);
}
