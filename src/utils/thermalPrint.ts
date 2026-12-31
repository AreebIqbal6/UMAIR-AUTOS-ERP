import type { Invoice, ShopSettings } from '../schemas/erpSchemas';
import { amountToWordsPkr } from './currency';
import { isTauriDesktop } from './updater';

const PRINTER_STORAGE_KEY = 'umair_autos_lan_printer_v1';
const LINE_WIDTH = 42;

export interface LanPrinterConfig {
  ip: string;
  port: number;
}

const DEFAULT_PRINTER: LanPrinterConfig = {
  ip: '',
  port: 9100,
};

/**
 * Matches RFC-1918 private IPv4 ranges and loopback (blocks public IPs & 169.254.169.254).
 */
export function isPrivateLanIpv4(raw: string): boolean {
  const parts = raw.trim().split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 127) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function getLanPrinterConfig(): LanPrinterConfig {
  try {
    const raw = localStorage.getItem(PRINTER_STORAGE_KEY);
    if (!raw) return DEFAULT_PRINTER;
    const parsed = JSON.parse(raw) as Partial<LanPrinterConfig>;
    const ip = typeof parsed.ip === 'string' && isPrivateLanIpv4(parsed.ip) ? parsed.ip.trim() : '';
    const port =
      typeof parsed.port === 'number' && Number.isInteger(parsed.port) && parsed.port >= 1 && parsed.port <= 65535
        ? parsed.port
        : 9100;
    return { ip, port };
  } catch {
    return DEFAULT_PRINTER;
  }
}

export function saveLanPrinterConfig(
  input: LanPrinterConfig
): { ok: true; config: LanPrinterConfig } | { ok: false; error: string } {
  const ip = input.ip.trim();
  const port = Math.trunc(Number(input.port));
  if (!isPrivateLanIpv4(ip)) {
    return {
      ok: false,
      error: 'Enter a private LAN IPv4 address (e.g. 192.168.1.100 or 127.0.0.1).',
    };
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: 'TCP port must be between 1 and 65535 (usually 9100).' };
  }
  const config: LanPrinterConfig = { ip, port };
  try {
    localStorage.setItem(PRINTER_STORAGE_KEY, JSON.stringify(config));
  } catch {
    return { ok: false, error: 'Could not save printer settings on this device.' };
  }
  return { ok: true, config };
}

function padTwoCol(left: string, right: string, width = LINE_WIDTH): string {
  const maxLeft = Math.max(4, width - right.length - 1);
  const clipped = left.slice(0, maxLeft);
  const spaces = Math.max(1, width - clipped.length - right.length);
  return `${clipped}${' '.repeat(spaces)}${right}`;
}

/**
 * Formats a clean 42-column 80mm thermal receipt with zero internal warehouse or cost leaks.
 */
export function buildEscPosReceiptLines(
  invoice: Invoice,
  shopSettings: Pick<ShopSettings, 'shopName' | 'address' | 'phone' | 'secondaryPhone'>
): string[] {
  const sep = '-'.repeat(LINE_WIDTH);
  const lines: string[] = [
    shopSettings.shopName.toUpperCase(),
    shopSettings.address,
    shopSettings.secondaryPhone
      ? `Ph: ${shopSettings.phone} / ${shopSettings.secondaryPhone}`
      : `Ph: ${shopSettings.phone}`,
    sep,
    padTwoCol(`Bill: ${invoice.id}`, invoice.date),
    `Party: ${invoice.walkInName?.trim() ? `${invoice.walkInName.trim()} (Walk-In)` : invoice.customerName}`,
    `Mode: ${invoice.paymentMethod}`,
    sep,
    padTwoCol('ITEM', 'AMOUNT'),
  ];

  let totalPieces = 0;
  for (const line of invoice.lines) {
    totalPieces += line.qty;
    const label = `${line.brand} ${line.productName}`;
    lines.push(label.slice(0, LINE_WIDTH));
    const detail =
      line.unitMode === 'kg'
        ? `  ${line.qty} pc (${line.weightKg} kg) x ${line.sellRate.toLocaleString()}`
        : `  ${line.qty} pc x ${line.sellRate.toLocaleString()}`;
    lines.push(padTwoCol(detail, `Rs ${line.lineTotal.toLocaleString()}`));
  }

  lines.push(sep);
  lines.push(padTwoCol('Total Pieces', `${totalPieces} pcs`));
  lines.push(padTwoCol('GRAND TOTAL', `Rs ${invoice.subtotal.toLocaleString()}`));
  if (invoice.paymentMethod === 'Credit') {
    const due = Math.max(0, invoice.subtotal - invoice.paidAmount);
    lines.push(padTwoCol('Paid', `Rs ${invoice.paidAmount.toLocaleString()}`));
    if (due > 0) lines.push(padTwoCol('Balance Due', `Rs ${due.toLocaleString()}`));
  }
  lines.push(amountToWordsPkr(invoice.subtotal));
  if (invoice.comment?.trim()) {
    lines.push(`Note: ${invoice.comment.trim()}`);
  }
  lines.push(sep);
  lines.push('Thank you for your business!');
  return lines;
}

export async function printInvoiceToLanPrinter(
  invoice: Invoice,
  shopSettings: Pick<ShopSettings, 'shopName' | 'address' | 'phone' | 'secondaryPhone'>
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  if (!isTauriDesktop()) {
    return { ok: false, error: 'Direct LAN printing is available in the installed Desktop App.' };
  }
  const cfg = getLanPrinterConfig();
  if (!cfg.ip) {
    return {
      ok: false,
      error: 'Configure your 80mm LAN printer IP in Shop Setup first.',
    };
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const lines = buildEscPosReceiptLines(invoice, shopSettings);
    await invoke('print_receipt_tcp', { ip: cfg.ip, port: cfg.port, lines });
    return { ok: true, message: `Printed ${invoice.id} to ${cfg.ip}:${cfg.port}` };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'LAN thermal printer connection failed.',
    };
  }
}
