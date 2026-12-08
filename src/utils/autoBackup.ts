import { idbGet, idbSet } from './idbStorage';
import { FullErpBackupSchema } from '../schemas/erpSchemas';
import { getKarachiTodayIso } from './date';
import { triggerBlobDownload } from './exportSafe';
import type {
  Customer,
  ExpenseRecord,
  Invoice,
  LedgerEntry,
  Product,
  ReceivingBatch,
  ShiftClosing,
  SupplierPayable,
  Warehouse,
} from '../schemas/erpSchemas';

export interface BackupSnapshotRecord {
  id: string;
  createdAt: string;
  reason: string;
  invoiceCount: number;
  ledgerCount: number;
  productCount: number;
  totalValuation: number;
  sqlPreview: string;
}

const BACKUP_VAULT_KEY = 'maxim_auto_backup_vault_v1';
const DIR_HANDLE_KEYS = {
  primary: 'maxim_dir_handle_primary_v2',
  secondary: 'maxim_dir_handle_secondary_v2',
} as const;
const LINKED_DIR_NAME_KEYS = {
  primary: 'maxim_linked_backup_folder_name',
  secondary: 'maxim_linked_secondary_folder_name',
} as const;
const BACKED_UP_INVOICE_IDS_KEY = 'maxim_auto_backed_up_invoice_ids_v1';

export type BackupSlot = 'primary' | 'secondary';

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
};

type PermissionCapableHandle = FileSystemDirectoryHandle & {
  queryPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
};

const activeHandles: Partial<Record<BackupSlot, FileSystemDirectoryHandle>> = {};

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
  );
}

export function getLinkedBackupFolderName(slot: BackupSlot = 'primary'): string | null {
  try {
    return localStorage.getItem(LINKED_DIR_NAME_KEYS[slot]);
  } catch {
    return null;
  }
}

export async function linkLocalBackupDirectory(
  slot: BackupSlot = 'primary'
): Promise<{ ok: boolean; name?: string; error?: string }> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) {
    return { ok: false, error: 'Direct folder linking requires Chrome/Edge on Desktop.' };
  }
  try {
    const handle = await picker({ mode: 'readwrite' });
    activeHandles[slot] = handle;
    await idbSet(DIR_HANDLE_KEYS[slot], handle);
    localStorage.setItem(LINKED_DIR_NAME_KEYS[slot], handle.name);
    return { ok: true, name: handle.name };
  } catch {
    return { ok: false, error: 'Folder selection cancelled.' };
  }
}

async function resolveDirectoryHandle(
  slot: BackupSlot,
  allowPrompt: boolean
): Promise<FileSystemDirectoryHandle | null> {
  const handle =
    activeHandles[slot] ?? (await idbGet<FileSystemDirectoryHandle | null>(DIR_HANDLE_KEYS[slot], null));
  if (!handle) return null;

  const permHandle = handle as PermissionCapableHandle;
  try {
    if (permHandle.queryPermission) {
      const current = await permHandle.queryPermission({ mode: 'readwrite' });
      if (current === 'granted') {
        activeHandles[slot] = handle;
        return handle;
      }
      if (allowPrompt && permHandle.requestPermission) {
        const req = await permHandle.requestPermission({ mode: 'readwrite' });
        if (req === 'granted') {
          activeHandles[slot] = handle;
          return handle;
        }
      }
      return null;
    }
    activeHandles[slot] = handle;
    return handle;
  } catch {
    return null;
  }
}

function escapeSql(val: string): string {
  return val.replace(/'/g, "''");
}

export function generateInvoiceSql(invoice: Invoice): string {
  const lines = [
    `-- Umair Autos (Karachi) — Bill Backup (${invoice.id})`,
    `-- Generated: ${new Date().toISOString()}`,
    `INSERT INTO public.invoices (id, date, due_date, customer_id, customer_name, is_walking, payment_method, paid_amount, subtotal, total_profit, device_name) VALUES ('${escapeSql(invoice.id)}', '${escapeSql(invoice.date)}', ${invoice.dueDate ? `'${escapeSql(invoice.dueDate)}'` : 'NULL'}, '${escapeSql(invoice.customerId)}', '${escapeSql(invoice.customerName)}', ${invoice.isWalking}, '${escapeSql(invoice.paymentMethod)}', ${invoice.paidAmount}, ${invoice.subtotal}, ${invoice.totalProfit}, '${escapeSql(invoice.deviceName ?? 'Madina Plaza Counter PC')}');`,
  ];

  for (const line of invoice.lines) {
    lines.push(
      `INSERT INTO public.invoice_lines (invoice_id, product_id, godam_id, unit_mode, qty, weight_kg, sell_rate, avg_cost_snapshot, line_total, line_profit) VALUES ('${escapeSql(invoice.id)}', '${escapeSql(line.productId)}', '${escapeSql(line.godam)}', '${escapeSql(line.unitMode)}', ${line.qty}, ${line.weightKg}, ${line.sellRate}, ${line.avgCostSnapshot}, ${line.lineTotal}, ${line.lineProfit});`
    );
  }
  return lines.join('\n');
}

async function writeFileToDir(
  dir: FileSystemDirectoryHandle,
  filename: string,
  content: string | Uint8Array
): Promise<void> {
  const fh = await dir.getFileHandle(filename, { create: true });
  const writable = await fh.createWritable();
  await writable.write(content as unknown as BufferSource | string);
  await writable.close();
}

async function writeInvoiceArchiveToRoot(
  rootHandle: FileSystemDirectoryHandle,
  invoice: Invoice,
  pdfBytes: Uint8Array | null,
  excelBytes: Uint8Array | null
): Promise<boolean> {
  try {
    const dt = new Date(`${invoice.date}T00:00:00Z`);
    const year = String(dt.getUTCFullYear());
    const monthNames = [
      'JANUARY',
      'FEBRUARY',
      'MARCH',
      'APRIL',
      'MAY',
      'JUNE',
      'JULY',
      'AUGUST',
      'SEPTEMBER',
      'OCTOBER',
      'NOVEMBER',
      'DECEMBER',
    ];
    const month = monthNames[dt.getUTCMonth()] || 'GENERAL';
    const dayStr = invoice.date;

    const rootDir = await rootHandle.getDirectoryHandle('UMAIR_AUTOS_BACKUP', { create: true });
    const ordersDir = await rootDir.getDirectoryHandle('ORDERS', { create: true });
    const yDir = await ordersDir.getDirectoryHandle(year, { create: true });
    const mDir = await yDir.getDirectoryHandle(month, { create: true });
    const dDir = await mDir.getDirectoryHandle(dayStr, { create: true });
    const invDir = await dDir.getDirectoryHandle(invoice.id, { create: true });

    await writeFileToDir(invDir, `${invoice.id}.json`, JSON.stringify(invoice, null, 2));
    await writeFileToDir(invDir, `${invoice.id}.sql`, generateInvoiceSql(invoice));
    if (pdfBytes) await writeFileToDir(invDir, `${invoice.id}.pdf`, pdfBytes);
    if (excelBytes) await writeFileToDir(invDir, `${invoice.id}.xlsx`, excelBytes);

    return true;
  } catch {
    return false;
  }
}

async function generateInvoiceBinaryArtifacts(invoice: Invoice): Promise<{
  pdfBytes: Uint8Array | null;
  excelBytes: Uint8Array | null;
}> {
  let pdfBytes: Uint8Array | null = null;
  let excelBytes: Uint8Array | null = null;

  try {
    const { buildInvoicePdfBytes } = await import('./exportPdf');
    pdfBytes = buildInvoicePdfBytes(invoice);
  } catch {
    // non-fatal fallback if headless canvas/pdf unavailable in test env
  }

  try {
    const { buildSingleInvoiceExcelBytes } = await import('./exportExcel');
    excelBytes = await buildSingleInvoiceExcelBytes(invoice);
  } catch {
    // non-fatal fallback
  }

  return { pdfBytes, excelBytes };
}

export async function markInvoiceBackedUp(invoiceId: string): Promise<void> {
  const existing = await idbGet<string[]>(BACKED_UP_INVOICE_IDS_KEY, []);
  if (!existing.includes(invoiceId)) {
    await idbSet(BACKED_UP_INVOICE_IDS_KEY, [invoiceId, ...existing].slice(0, 5000));
  }
}

export async function sweepUnbackedInvoices(invoices: Invoice[]): Promise<number> {
  const primary = await resolveDirectoryHandle('primary', false);
  const secondary = await resolveDirectoryHandle('secondary', false);
  if (!primary && !secondary) return 0;

  const backedUp = new Set(await idbGet<string[]>(BACKED_UP_INVOICE_IDS_KEY, []));
  let swept = 0;

  for (const inv of invoices) {
    if (backedUp.has(inv.id)) continue;
    const { pdfBytes, excelBytes } = await generateInvoiceBinaryArtifacts(inv);
    let okAny = false;
    if (primary && (await writeInvoiceArchiveToRoot(primary, inv, pdfBytes, excelBytes))) {
      okAny = true;
    }
    if (secondary && (await writeInvoiceArchiveToRoot(secondary, inv, pdfBytes, excelBytes))) {
      okAny = true;
    }
    if (okAny) {
      await markInvoiceBackedUp(inv.id);
      swept += 1;
    }
  }
  return swept;
}

export async function recordRollingSnapshot(input: {
  reason: string;
  invoiceCount: number;
  ledgerCount: number;
  productCount: number;
  totalValuation: number;
  latestInvoice?: Invoice;
}): Promise<BackupSnapshotRecord> {
  const current = await idbGet<BackupSnapshotRecord[]>(BACKUP_VAULT_KEY, []);
  const entry: BackupSnapshotRecord = {
    id: `BKP-${Date.now()}`,
    createdAt: new Date().toISOString(),
    reason: input.reason,
    invoiceCount: input.invoiceCount,
    ledgerCount: input.ledgerCount,
    productCount: input.productCount,
    totalValuation: input.totalValuation,
    sqlPreview: input.latestInvoice
      ? generateInvoiceSql(input.latestInvoice)
      : `-- Snapshot (${input.reason}) @ ${new Date().toISOString()}`,
  };
  const updated = [entry, ...current].slice(0, 25);
  await idbSet(BACKUP_VAULT_KEY, updated);

  if (input.latestInvoice) {
    const primary = await resolveDirectoryHandle('primary', false);
    const secondary = await resolveDirectoryHandle('secondary', false);
    if (primary || secondary) {
      const { pdfBytes, excelBytes } = await generateInvoiceBinaryArtifacts(input.latestInvoice);
      let wrote = false;
      if (primary && (await writeInvoiceArchiveToRoot(primary, input.latestInvoice, pdfBytes, excelBytes))) {
        wrote = true;
      }
      if (secondary && (await writeInvoiceArchiveToRoot(secondary, input.latestInvoice, pdfBytes, excelBytes))) {
        wrote = true;
      }
      if (wrote) await markInvoiceBackedUp(input.latestInvoice.id);
    }
  }

  return entry;
}

export async function getBackupSnapshots(): Promise<BackupSnapshotRecord[]> {
  return idbGet<BackupSnapshotRecord[]>(BACKUP_VAULT_KEY, []);
}

export async function saveInvoiceBackupBundle(
  invoice: Invoice
): Promise<'folder' | 'download'> {
  const primary = await resolveDirectoryHandle('primary', true);
  const secondary = await resolveDirectoryHandle('secondary', true);

  if (primary || secondary) {
    const { pdfBytes, excelBytes } = await generateInvoiceBinaryArtifacts(invoice);
    let wrote = false;
    if (primary && (await writeInvoiceArchiveToRoot(primary, invoice, pdfBytes, excelBytes))) {
      wrote = true;
    }
    if (secondary && (await writeInvoiceArchiveToRoot(secondary, invoice, pdfBytes, excelBytes))) {
      wrote = true;
    }
    if (wrote) {
      await markInvoiceBackedUp(invoice.id);
      return 'folder';
    }
  }

  const sqlContent = generateInvoiceSql(invoice);
  const blob = new Blob(
    [`${sqlContent}\n\n/* JSON RECOVERY PAYLOAD\n${JSON.stringify(invoice, null, 2)}\n*/`],
    { type: 'text/sql;charset=utf-8' }
  );
  triggerBlobDownload(blob, `Umair-Autos-${invoice.id}-backup.sql`);
  return 'download';
}

export interface FullErpBackupPayload {
  system?: string;
  exportedAt?: string;
  warehouses?: Warehouse[];
  brands?: string[];
  products: Product[];
  customers: Customer[];
  suppliers: SupplierPayable[];
  invoices: Invoice[];
  ledgerEntries: LedgerEntry[];
  expenses: ExpenseRecord[];
  shifts: ShiftClosing[];
  receivingBatches?: ReceivingBatch[];
  openingCash?: number;
  openingBank?: number;
  openingPayable?: number;
  startDate?: string;
}

export function downloadFullErpJsonBackup(state: FullErpBackupPayload): void {
  const payload: FullErpBackupPayload = {
    system: 'Umair Autos — Wholesale Radiator Dealer ERP (Karachi)',
    exportedAt: new Date().toISOString(),
    ...state,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerBlobDownload(blob, `Umair-Autos-Full-Backup-${getKarachiTodayIso()}.json`);
}

export function parseFullErpJsonBackup(
  rawJson: string
): { ok: true; data: FullErpBackupPayload } | { ok: false; error: string } {
  try {
    // Strip prototype-pollution keys during JSON parsing
    const parsed = JSON.parse(rawJson, (key, value) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return undefined;
      }
      return value;
    }) as unknown;

    const validated = FullErpBackupSchema.safeParse(parsed);
    if (!validated.success) {
      return {
        ok: false,
        error: `Invalid backup file: ${validated.error.issues[0]?.message ?? 'corrupted structure.'}`,
      };
    }

    return {
      ok: true,
      data: validated.data,
    };
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }
}
