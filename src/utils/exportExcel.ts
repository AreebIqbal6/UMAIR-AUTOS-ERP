import ExcelJS from 'exceljs';
import type {
  Customer,
  ExpenseRecord,
  Invoice,
  LedgerEntry,
  Product,
  SupplierPayable,
  Warehouse,
} from '../schemas/erpSchemas';
import { DEFAULT_GODAM_IDS } from '../schemas/erpSchemas';
import { getTotalStock } from '../engine/inventory';
import { computeCustomerBalance, computeSupplierBalance } from '../engine/ledger';
import { computeMonthlySummary } from '../engine/analytics';
import { getKarachiTodayIso } from './date';
import { formatRowsLabel } from './format';
import { sanitizeSpreadsheetCell, triggerBlobDownload } from './exportSafe';

/**
 * Generates and downloads a formatted multi-sheet Excel (.xlsx) ERP report.
 * Dynamically imported only on user export click to keep mobile initial bundle small.
 */
export async function exportErpWorkbookExcel(input: {
  warehouses?: Warehouse[];
  products: Product[];
  customers: Customer[];
  suppliers?: SupplierPayable[];
  invoices: Invoice[];
  ledgerEntries: LedgerEntry[];
  expenses: ExpenseRecord[];
  openingPayable: number;
}): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Umair Autos ERP (Karachi)';
  wb.created = new Date();

  const summary = computeMonthlySummary({
    invoices: input.invoices,
    products: input.products,
    customers: input.customers,
    ledgerEntries: input.ledgerEntries,
    expenses: input.expenses,
    openingPayable: input.openingPayable,
  });

  const whIds =
    input.warehouses && input.warehouses.length > 0
      ? input.warehouses.map((w) => w.id)
      : [...DEFAULT_GODAM_IDS];

  // Sheet 1: Executive Summary
  const wsSummary = wb.addWorksheet('Shop Summary');
  wsSummary.columns = [
    { header: 'Umair Autos (Karachi) — Summary Metric', key: 'metric', width: 42 },
    { header: 'Amount (PKR)', key: 'value', width: 22 },
  ];
  wsSummary.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  wsSummary.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF181B20' } };

  [
    { metric: 'Total Sales Revenue', value: summary.revenue },
    { metric: 'Gross Trading Profit', value: summary.grossProfit },
    { metric: 'Operating & Factory Expenses', value: summary.expenses },
    { metric: 'Net Monthly Profit', value: summary.netProfit },
    { metric: `Warehouse Stock Valuation (${whIds.length} Locations)`, value: summary.stockEvaluation },
    { metric: 'Customer Receivables', value: summary.totalReceivables },
  ].forEach((r) => wsSummary.addRow(r));

  // Sheet 2: Dynamic Multi-Warehouse Inventory
  const wsStock = wb.addWorksheet('Warehouse Inventory');
  wsStock.columns = [
    { header: 'SKU', key: 'sku', width: 16 },
    { header: 'Brand', key: 'brand', width: 16 },
    { header: 'Item', key: 'name', width: 32 },
    { header: 'Category', key: 'category', width: 16 },
    { header: 'Unit', key: 'unitMode', width: 8 },
    { header: 'Avg Cost', key: 'avgCost', width: 14 },
    { header: 'Sell Rate', key: 'sellPrice', width: 14 },
    ...whIds.map((id) => {
      const label = input.warehouses?.find((w) => w.id === id)?.name;
      return {
        header: label ? `${id} (${label})` : id,
        key: `wh_${id}`,
        width: 14,
      };
    }),
    { header: 'Total Stock', key: 'total', width: 12 },
  ];
  wsStock.getRow(1).font = { bold: true, color: { argb: 'FF181B20' } };
  wsStock.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEBD080' } };
  input.products.forEach((p) => {
    const whCells = Object.fromEntries(
      whIds.map((id) => [`wh_${id}`, p.stockByGodam[id] || 0])
    );
    wsStock.addRow({
      sku: sanitizeSpreadsheetCell(p.sku),
      brand: sanitizeSpreadsheetCell(p.brand),
      name: sanitizeSpreadsheetCell(p.name),
      category: sanitizeSpreadsheetCell(p.category),
      unitMode: sanitizeSpreadsheetCell(p.unitMode),
      avgCost: p.avgCost,
      sellPrice: p.sellPrice,
      ...whCells,
      total: getTotalStock(p),
    });
  });

  // Sheet 3: Invoices
  const wsInv = wb.addWorksheet('Invoices');
  wsInv.columns = [
    { header: 'Invoice #', key: 'id', width: 14 },
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Customer', key: 'customer', width: 26 },
    { header: 'Method', key: 'method', width: 12 },
    { header: 'Subtotal', key: 'subtotal', width: 16 },
    { header: 'Paid', key: 'paid', width: 16 },
    { header: 'Profit', key: 'profit', width: 16 },
  ];
  wsInv.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  wsInv.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF181B20' } };
  input.invoices.forEach((inv) =>
    wsInv.addRow({
      id: sanitizeSpreadsheetCell(inv.id),
      date: sanitizeSpreadsheetCell(inv.date),
      customer: sanitizeSpreadsheetCell(inv.customerName),
      method: sanitizeSpreadsheetCell(inv.paymentMethod),
      subtotal: inv.subtotal,
      paid: inv.paidAmount,
      profit: inv.totalProfit,
    })
  );

  // Sheet 4: Customer Khata Balances
  const wsLedgers = wb.addWorksheet('Customer Khata');
  wsLedgers.columns = [
    { header: 'Type', key: 'type', width: 14 },
    { header: 'Customer / Party', key: 'name', width: 28 },
    { header: 'City', key: 'city', width: 14 },
    { header: 'Total Billed', key: 'billed', width: 16 },
    { header: 'Total Paid', key: 'paid', width: 16 },
    { header: 'Net Balance', key: 'balance', width: 16 },
  ];
  wsLedgers.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  wsLedgers.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF181B20' } };
  input.customers.forEach((c) => {
    const bal = computeCustomerBalance(c, input.ledgerEntries);
    wsLedgers.addRow({
      type: c.isWalking ? 'Walking' : 'Receivable',
      name: sanitizeSpreadsheetCell(c.name),
      city: sanitizeSpreadsheetCell(c.city),
      billed: bal.totalBilled,
      paid: bal.totalPaid,
      balance: bal.netReceivable,
    });
  });

  if (input.suppliers && input.suppliers.length > 0) {
    const wsSup = wb.addWorksheet('Suppliers Payable');
    wsSup.columns = [
      { header: 'Supplier', key: 'name', width: 28 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'City', key: 'city', width: 14 },
      { header: 'Total Billed', key: 'billed', width: 16 },
      { header: 'Total Paid', key: 'paid', width: 16 },
      { header: 'Net Payable', key: 'payable', width: 16 },
    ];
    wsSup.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    wsSup.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF181B20' } };
    input.suppliers.forEach((s) => {
      const bal = computeSupplierBalance(s, input.ledgerEntries);
      wsSup.addRow({
        name: sanitizeSpreadsheetCell(s.vendorName),
        phone: sanitizeSpreadsheetCell(s.phone),
        city: sanitizeSpreadsheetCell(s.city),
        billed: bal.totalBilled,
        paid: bal.totalPaid,
        payable: bal.netPayable,
      });
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, `Umair-Autos-Karachi-ERP-${getKarachiTodayIso()}.xlsx`);
}

/**
 * Generates single-invoice Excel (.xlsx) bytes for silent primary + USB archive backup
 * (without internal Godam or Khata due printed on external copy).
 */
export async function buildSingleInvoiceExcelBytes(invoice: Invoice): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Umair Autos ERP (Karachi)';
  const ws = wb.addWorksheet(invoice.id);

  ws.columns = [
    { key: 'sno', width: 8 },
    { key: 'item', width: 38 },
    { key: 'size', width: 16 },
    { key: 'qty', width: 16 },
    { key: 'rate', width: 14 },
    { key: 'amount', width: 18 },
  ];

  ws.mergeCells('A1:F1');
  const title = ws.getCell('A1');
  title.value = 'UMAIR AUTOS (KARACHI) — SALES BILL';
  title.font = { bold: true, size: 13, color: { argb: 'FF181B20' } };
  title.alignment = { horizontal: 'center' };

  ws.addRow(['Bill #:', sanitizeSpreadsheetCell(invoice.id), 'Date:', invoice.date, 'Mode:', invoice.paymentMethod]);
  ws.addRow(['Customer:', sanitizeSpreadsheetCell(invoice.customerName), invoice.dueDate ? 'Due Date:' : '', invoice.dueDate ?? '', '', '']);
  ws.addRow([]);

  const hdr = ws.addRow(['S.No', 'Product & Brand', 'Size', 'Qty / Weight', 'Rate (Rs)', 'Amount (Rs)']);
  hdr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  hdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF181B20' } };

  invoice.lines.forEach((line, idx) => {
    ws.addRow([
      idx + 1,
      sanitizeSpreadsheetCell(`${line.brand} · ${line.productName}`),
      sanitizeSpreadsheetCell(line.size),
      line.unitMode === 'kg' ? `${line.qty} pc (${line.weightKg} kg)` : `${line.qty} pc`,
      line.sellRate,
      line.lineTotal,
    ]);
  });

  ws.addRow([]);
  const totalRow = ws.addRow(['', '', '', '', 'GRAND TOTAL', invoice.subtotal]);
  totalRow.font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf);
}

export async function exportBrandPriceListExcel(
  brandName: string,
  items: Product[],
  includeCost = true
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Umair Autos ERP (Karachi)';
  wb.created = new Date();

  const ws = wb.addWorksheet('Brand Rate List');
  ws.columns = [
    { header: 'Brand', key: 'brand', width: 18 },
    { header: 'SKU', key: 'sku', width: 16 },
    { header: 'Size', key: 'size', width: 16 },
    { header: 'Rows / Fin', key: 'rowsFin', width: 18 },
    ...(includeCost ? [{ header: 'Avg Cost (Rs)', key: 'avgCost', width: 16 }] : []),
    { header: 'Sell Rate (Rs)', key: 'sellRate', width: 16 },
    { header: 'Total Stock', key: 'stock', width: 14 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC41E2E' } };

  items.forEach((p) => {
    const rowsLabel = formatRowsLabel(p.rows);
    const rowsFin = [rowsLabel, p.finType || ''].filter(Boolean).join(' · ') || 'Standard';
    const row: Record<string, string | number> = {
      brand: sanitizeSpreadsheetCell(p.brand),
      sku: sanitizeSpreadsheetCell(p.sku),
      size: sanitizeSpreadsheetCell(p.size),
      rowsFin: sanitizeSpreadsheetCell(rowsFin),
      sellRate: Math.round(p.sellPrice),
      stock: getTotalStock(p),
    };
    if (includeCost) row.avgCost = Math.round(p.avgCost);
    ws.addRow(row);
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const safeBrand = (brandName || 'All-Brands').replace(/[^a-zA-Z0-9_-]+/g, '-');
  triggerBlobDownload(blob, `Umair-Autos-${safeBrand}-Price-List-${getKarachiTodayIso()}.xlsx`);
}
