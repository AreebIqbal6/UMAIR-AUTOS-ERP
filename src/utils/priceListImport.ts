import type { Product } from '../schemas/erpSchemas';
import { normalizeSearchText } from '../engine/inventory';
import { escapeCsvField } from './exportSafe';

export interface PriceImportRow {
  sku?: string;
  brand?: string;
  name?: string;
  avgCost?: number;
  sellPrice?: number;
}

export interface PriceImportMatchResult {
  matched: Record<string, { avgCost: number; sellPrice: number }>;
  matchedCount: number;
  skippedCount: number;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parsePositiveNum(raw: unknown): number | undefined {
  if (raw == null || raw === '') return undefined;
  const cleaned = String(raw).replace(/,/g, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : undefined;
}

function mapRawGridToRows(grid: unknown[][]): PriceImportRow[] {
  if (grid.length < 2) return [];
  const headers = grid[0].map((h) => String(h ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''));

  const skuIdx = headers.findIndex((h) => h === 'sku' || h === 'skucode' || h === 'code');
  const brandIdx = headers.findIndex((h) => h === 'brand' || h === 'make');
  const nameIdx = headers.findIndex((h) => h === 'name' || h === 'item' || h === 'productname' || h === 'itemname');
  const costIdx = headers.findIndex((h) => h === 'avgcost' || h === 'cost' || h === 'purchaserate' || h === 'costrate');
  const sellIdx = headers.findIndex((h) => h === 'sellprice' || h === 'sellrate' || h === 'sell' || h === 'rate' || h === 'price');

  if (sellIdx === -1 && costIdx === -1) return [];

  const rows: PriceImportRow[] = [];
  for (let r = 1; r < grid.length; r += 1) {
    const row = grid[r];
    if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;

    rows.push({
      sku: skuIdx >= 0 ? String(row[skuIdx] ?? '').trim() : undefined,
      brand: brandIdx >= 0 ? String(row[brandIdx] ?? '').trim() : undefined,
      name: nameIdx >= 0 ? String(row[nameIdx] ?? '').trim() : undefined,
      avgCost: costIdx >= 0 ? parsePositiveNum(row[costIdx]) : undefined,
      sellPrice: sellIdx >= 0 ? parsePositiveNum(row[sellIdx]) : undefined,
    });
  }
  return rows;
}

export function parseCsvPriceList(csvText: string): PriceImportRow[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  const grid = lines.map((l) => parseCsvLine(l));
  return mapRawGridToRows(grid);
}

export function matchPriceListRows(
  rows: readonly PriceImportRow[],
  products: readonly Product[]
): PriceImportMatchResult {
  const bySku = new Map<string, Product>();
  const byBrandName = new Map<string, Product>();

  for (const p of products) {
    bySku.set(p.sku.trim().toLowerCase(), p);
    byBrandName.set(normalizeSearchText(`${p.brand} ${p.name}`), p);
  }

  const matched: Record<string, { avgCost: number; sellPrice: number }> = {};
  let matchedCount = 0;
  let skippedCount = 0;

  for (const row of rows) {
    let target: Product | undefined;
    if (row.sku) {
      target = bySku.get(row.sku.trim().toLowerCase());
    }
    if (!target && row.brand && row.name) {
      target = byBrandName.get(normalizeSearchText(`${row.brand} ${row.name}`));
    }
    if (!target) {
      skippedCount += 1;
      continue;
    }

    const nextCost = row.avgCost !== undefined && row.avgCost >= 0 ? row.avgCost : target.avgCost;
    const nextSell =
      row.sellPrice !== undefined && row.sellPrice > 0 ? row.sellPrice : target.sellPrice;

    if (nextCost === target.avgCost && nextSell === target.sellPrice) {
      skippedCount += 1;
      continue;
    }

    matched[target.id] = { avgCost: nextCost, sellPrice: nextSell };
    matchedCount += 1;
  }

  return { matched, matchedCount, skippedCount };
}

export const MAX_PRICE_FILE_BYTES = 5 * 1024 * 1024;

export function hasZipMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export async function parsePriceListFile(
  file: File,
  products: readonly Product[]
): Promise<PriceImportMatchResult> {
  if (file.size > MAX_PRICE_FILE_BYTES) {
    throw new Error('Price list file exceeds the 5 MB safety limit');
  }

  const lower = file.name.toLowerCase();
  if (lower.endsWith('.csv') || file.type === 'text/csv') {
    const text = await file.text();
    return matchPriceListRows(parseCsvPriceList(text), products);
  }

  if (lower.endsWith('.xlsx')) {
    const buffer = await file.arrayBuffer();
    if (!hasZipMagicBytes(new Uint8Array(buffer.slice(0, 4)))) {
      throw new Error('Invalid .xlsx file signature — upload a genuine Excel workbook or CSV');
    }
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    if (!ws) return { matched: {}, matchedCount: 0, skippedCount: 0 };

    const grid: unknown[][] = [];
    ws.eachRow((row) => {
      const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
      grid.push(vals);
    });
    return matchPriceListRows(mapRawGridToRows(grid), products);
  }

  throw new Error('Upload a valid .xlsx or .csv price list file');
}

export function buildPriceListCsvTemplate(
  products: readonly Product[],
  includeCost: boolean
): string {
  const headers = includeCost
    ? ['SKU', 'Brand', 'Name', 'AvgCost', 'SellPrice']
    : ['SKU', 'Brand', 'Name', 'SellPrice'];
  const lines = [headers.join(',')];

  for (const p of products) {
    const row = includeCost
      ? [p.sku, p.brand, p.name, p.avgCost, p.sellPrice]
      : [p.sku, p.brand, p.name, p.sellPrice];
    lines.push(row.map((cell) => escapeCsvField(cell)).join(','));
  }
  return lines.join('\n');
}
