import { toBlob, toPng } from 'html-to-image';
import { saveBlobAsFile } from './saveFile';
import { jsPDF } from 'jspdf';
import type {
  Customer,
  ExpenseRecord,
  Invoice,
  ReceivingBatch,
  SupplierPayable,
} from '../schemas/erpSchemas';
import type { BrandProfitRow, CustomerProfitRow, MonthlySummaryReport } from '../engine/analytics';
import type { CashFlowTransaction, PartyRunningStatement } from '../engine/ledger';
import { amountToWordsPkr } from './currency';
import { buildWhatsAppUrl } from './whatsapp';

let cachedLogoDataUrl: string | null | undefined;

export async function loadUmairLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl !== undefined) return cachedLogoDataUrl;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    cachedLogoDataUrl = null;
    return null;
  }
  try {
    const res = await fetch('/brand/umair-autos-logo.png');
    if (!res.ok) {
      cachedLogoDataUrl = null;
      return null;
    }
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('logo read failed'));
      reader.readAsDataURL(blob);
    });
    cachedLogoDataUrl = dataUrl;
    return dataUrl;
  } catch {
    cachedLogoDataUrl = null;
    return null;
  }
}

function drawBrandedPdfHeader(
  pdf: jsPDF,
  title: string,
  subtitle: string,
  logoDataUrl?: string | null
): number {
  if (logoDataUrl) {
    try {
      pdf.addImage(logoDataUrl, 'PNG', 14, 9, 44, 7.2);
    } catch {
      // ignore image placement error in non-DOM envs
    }
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13.5);
  pdf.setTextColor(15, 42, 77);
  pdf.text(title, logoDataUrl ? 196 : 105, 14, { align: logoDataUrl ? 'right' : 'center' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(80, 88, 102);
  pdf.text(
    'Madina Plaza, Shop # G-11, M.A. Jinnah Rd, Karachi · S.M. Waleed: 0333-3018956 · M. Umair: 0334-3978359',
    logoDataUrl ? 196 : 105,
    19.5,
    { align: logoDataUrl ? 'right' : 'center' }
  );

  pdf.setFontSize(8.5);
  pdf.setTextColor(33, 37, 41);
  pdf.text(subtitle, 14, 25);

  pdf.setDrawColor(184, 137, 45);
  pdf.setLineWidth(0.7);
  pdf.line(14, 27.5, 196, 27.5);
  return 34;
}

/**
 * Generates and downloads a crisp A4 PDF from the mounted invoice receipt element.
 * Loaded dynamically only when requested so initial Phone/PC bundle stays tiny.
 */
export async function exportReceiptElementToPdfBytes(
  element: HTMLElement
): Promise<Uint8Array> {
  const imgData = await toPng(element, {
    cacheBust: true,
    pixelRatio: 3,
    backgroundColor: '#ffffff',
    width: element.offsetWidth,
    height: element.offsetHeight,
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pdfWidth = pdf.internal.pageSize.getWidth();
  const imgProps = pdf.getImageProperties(imgData);
  const calculatedHeight = (imgProps.height * pdfWidth) / imgProps.width;

  pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, calculatedHeight);
  return new Uint8Array(pdf.output('arraybuffer'));
}

export async function exportReceiptElementToPngBlob(
  element: HTMLElement
): Promise<Blob> {
  const blob = await toBlob(element, {
    cacheBust: true,
    pixelRatio: 3,
    backgroundColor: '#ffffff',
    width: element.offsetWidth,
    height: element.offsetHeight,
  });
  if (!blob) throw new Error('Could not render receipt image');
  return blob;
}

export async function exportReceiptElementToPdf(
  element: HTMLElement,
  invoiceId: string
): Promise<void> {
  const bytes = await exportReceiptElementToPdfBytes(element);
  downloadPdfBytes(bytes, `Umair-Autos-${invoiceId}.pdf`);
}

/**
 * Generates a headless vectorized A4 PDF byte buffer for silent PC/USB backup
 * or 1-click Share PDF from Invoice Desk (strictly zero internal Godown/Cost leaks).
 */
export function buildInvoicePdfBytes(
  invoice: Invoice,
  netLedgerDue?: number,
  logoDataUrl?: string | null
): Uint8Array {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  let y = 52;
  if (logoDataUrl) {
    y = drawBrandedPdfHeader(
      pdf,
      'SALES BILL / INVOICE',
      `Invoice #: ${invoice.id} · Date: ${invoice.date} · Customer: ${invoice.customerName} · Mode: ${invoice.paymentMethod}${invoice.dueDate ? ` · Due: ${invoice.dueDate}` : ''}`,
      logoDataUrl
    ) + 8;
  } else {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.setTextColor(24, 27, 32);
    pdf.text('UMAIR AUTOS — WHOLESALE RADIATOR DEALER', 105, 16, { align: 'center' });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(80, 88, 102);
    pdf.text('SALES BILL  ·  S.M. Waleed: 0333-3018956  ·  M. Umair: 0334-3978359', 105, 22, { align: 'center' });

    pdf.setDrawColor(184, 137, 45);
    pdf.setLineWidth(0.7);
    pdf.line(14, 26, 196, 26);

    pdf.setFontSize(9.5);
    pdf.setTextColor(25, 25, 25);
    pdf.text(`Invoice #: ${invoice.id}`, 14, 33);
    pdf.text(`Date: ${invoice.date}`, 140, 33);
    pdf.text(`Customer: ${invoice.customerName}`, 14, 39);
    pdf.text(`Mode: ${invoice.paymentMethod}`, 140, 39);
    if (invoice.dueDate) {
      pdf.text(`Due Date: ${invoice.dueDate}`, 140, 45);
    }
  }
  pdf.setFillColor(249, 245, 235);
  pdf.rect(14, y - 4.5, 182, 7, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(24, 27, 32);
  pdf.text('S.No', 16, y);
  pdf.text('Product Name & Size', 28, y);
  pdf.text('Qty / Wt', 124, y);
  pdf.text('Rate', 152, y);
  pdf.text('Amount', 193, y, { align: 'right' });

  y += 6.5;
  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(33, 33, 33);

  invoice.lines.forEach((line, idx) => {
    if (y > 255) {
      pdf.addPage();
      y = 20;
    }
    const label = `${line.brand} ${line.productName} (${line.size})`.slice(0, 56);
    const qtyText =
      line.unitMode === 'kg' ? `${line.qty} pc (${line.weightKg} kg)` : `${line.qty} pc`;
    pdf.text(String(idx + 1), 16, y);
    pdf.text(label, 28, y);
    pdf.text(qtyText, 124, y);
    pdf.text(`Rs ${line.sellRate.toLocaleString()}`, 152, y);
    pdf.text(`Rs ${line.lineTotal.toLocaleString()}`, 193, y, { align: 'right' });
    y += 6;
  });

  const totalPieces = invoice.lines.reduce((s, l) => s + l.qty, 0);

  y += 4;
  pdf.setDrawColor(24, 27, 32);
  pdf.line(14, y, 196, y);
  y += 7;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text(`TOTAL PIECES: ${totalPieces} pcs`, 14, y);
  pdf.setFontSize(11);
  pdf.text(`GRAND TOTAL: Rs ${invoice.subtotal.toLocaleString()}`, 193, y, { align: 'right' });

  y += 5;
  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(8.5);
  pdf.setTextColor(97, 97, 97);
  pdf.text(`Amount in Words: ${amountToWordsPkr(invoice.subtotal)}`, 14, y);
  if (netLedgerDue !== undefined) {
    y += 5.5;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(198, 40, 40);
    pdf.text(`Balance Due: Rs ${netLedgerDue.toLocaleString()}`, 14, y);
  }
  if (invoice.comment) {
    y += 5.5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(55, 65, 81);
    pdf.text(`Note: ${invoice.comment}`.slice(0, 95), 14, y);
  }

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(24, 27, 32);
  pdf.line(14, 268, 60, 268);
  pdf.text('Receiver Sign', 37, 273, { align: 'center' });
  pdf.line(150, 268, 196, 268);
  pdf.text('Authorized Sign', 173, 273, { align: 'center' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(110, 110, 110);
  pdf.text(
    'Madina Plaza, Shop # G-11, M.A. Jinnah Road, Near Saeed Manzil, Karachi · sheikh_umair1993@hotmail.com',
    105,
    284,
    { align: 'center' }
  );

  return new Uint8Array(pdf.output('arraybuffer'));
}

/**
 * Generates an A4 Receiving Batch Invoice (GRN) PDF for multi-item supplier stock arrivals.
 */
export function buildReceivingBatchPdfBytes(
  batch: ReceivingBatch,
  warehouseName?: string
): Uint8Array {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.setTextColor(24, 27, 32);
  pdf.text('UMAIR AUTOS — RECEIVING BATCH INVOICE (GRN)', 105, 16, { align: 'center' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(80, 88, 102);
  pdf.text(
    'Madina Plaza, Shop # G-11, M.A. Jinnah Rd, Karachi · S.M. Waleed: 0333-3018956',
    105,
    22,
    { align: 'center' }
  );

  pdf.setDrawColor(184, 137, 45);
  pdf.setLineWidth(0.7);
  pdf.line(14, 26, 196, 26);

  pdf.setFontSize(9.5);
  pdf.setTextColor(25, 25, 25);
  pdf.text(`Batch #: ${batch.id}`, 14, 33);
  pdf.text(`Date: ${batch.date}`, 140, 33);
  pdf.text(`Supplier: ${batch.supplierName}`, 14, 39);
  pdf.text(`Warehouse: ${batch.godam}${warehouseName ? ` · ${warehouseName}` : ''}`, 140, 39);
  if (batch.referenceNo) {
    pdf.text(`Bilty / Ref #: ${batch.referenceNo}`, 14, 45);
  }

  let y = 53;
  pdf.setFillColor(249, 245, 235);
  pdf.rect(14, y - 4.5, 182, 7, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.text('S.No', 16, y);
  pdf.text('SKU', 27, y);
  pdf.text('Brand & Item', 52, y);
  pdf.text('Qty', 132, y, { align: 'right' });
  pdf.text('Unit Cost', 162, y, { align: 'right' });
  pdf.text('Total', 193, y, { align: 'right' });

  y += 6.5;
  pdf.setFont('helvetica', 'normal');
  batch.lines.forEach((line, idx) => {
    if (y > 260) {
      pdf.addPage();
      y = 20;
    }
    pdf.text(String(idx + 1), 16, y);
    pdf.text(line.sku.slice(0, 14), 27, y);
    pdf.text(`${line.brand} ${line.productName}`.slice(0, 42), 52, y);
    pdf.text(`${line.qty} pcs`, 132, y, { align: 'right' });
    pdf.text(`Rs ${line.unitCost.toLocaleString()}`, 162, y, { align: 'right' });
    pdf.text(`Rs ${line.lineTotal.toLocaleString()}`, 193, y, { align: 'right' });
    y += 6;
  });

  y += 4;
  pdf.line(14, y, 196, y);
  y += 7;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.text(`TOTAL RECEIVED: ${batch.totalQty} pcs`, 14, y);
  pdf.text(`BATCH COST TOTAL: Rs ${batch.totalCost.toLocaleString()}`, 193, y, { align: 'right' });

  return new Uint8Array(pdf.output('arraybuffer'));
}

export function exportReceivingBatchPdf(batch: ReceivingBatch, warehouseName?: string): void {
  const bytes = buildReceivingBatchPdfBytes(batch, warehouseName);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  void saveBlobAsFile(blob, `Umair-Autos-${batch.id}.pdf`);
}

/**
 * Generates an A4 Profit & Loss PDF Report with expense category breakdown and party profits.
 */
export function buildProfitReportPdfBytes(input: {
  periodLabel: string;
  summary: MonthlySummaryReport;
  expenses: ExpenseRecord[];
  customerProfits: CustomerProfitRow[];
  brandProfits?: BrandProfitRow[];
  logoDataUrl?: string | null;
}): Uint8Array {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = drawBrandedPdfHeader(
    pdf,
    'UMAIR AUTOS — PROFIT & LOSS REPORT',
    `Period: ${input.periodLabel} · Generated: ${new Date().toISOString().slice(0, 10)}`,
    input.logoDataUrl
  );

  const marginPct =
    input.summary.revenue > 0
      ? ((input.summary.grossProfit / input.summary.revenue) * 100).toFixed(1)
      : '0.0';

  const totalCogs = Math.max(0, input.summary.revenue - input.summary.grossProfit);
  const summaryRows: [string, string][] = [
    ['Total Sales Revenue', `Rs ${input.summary.revenue.toLocaleString()}`],
    ['Cost of Goods Sold (COGS)', `Rs ${totalCogs.toLocaleString()}`],
    ['Gross Trading Profit', `Rs ${input.summary.grossProfit.toLocaleString()} (${marginPct}%)`],
    ['Total Operating Expenses', `Rs ${input.summary.expenses.toLocaleString()}`],
    ['Net Profit (After Expenses)', `Rs ${input.summary.netProfit.toLocaleString()}`],
    ['Inventory Valuation on Hand', `Rs ${input.summary.stockEvaluation.toLocaleString()}`],
    ['Customer Receivables', `Rs ${input.summary.totalReceivables.toLocaleString()}`],
    ['Supplier Payables', `Rs ${input.summary.totalPayables.toLocaleString()}`],
  ];

  pdf.setFillColor(249, 245, 235);
  pdf.rect(14, y - 4.5, 182, 7, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.text('Financial Summary', 16, y);
  pdf.text('Amount (PKR)', 193, y, { align: 'right' });

  y += 6.5;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  for (const [label, val] of summaryRows) {
    const isNet = label.startsWith('Net Profit');
    pdf.setFont('helvetica', isNet ? 'bold' : 'normal');
    pdf.text(label, 16, y);
    pdf.text(val, 193, y, { align: 'right' });
    y += 6;
  }

  // Expenses by Category
  y += 4;
  pdf.setFillColor(240, 244, 248);
  pdf.rect(14, y - 4.5, 182, 7, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.text('Expenses by Category', 16, y);
  pdf.text('Amount', 193, y, { align: 'right' });

  y += 6.5;
  const catTotals = new Map<string, number>();
  for (const ex of input.expenses) {
    catTotals.set(ex.category, (catTotals.get(ex.category) ?? 0) + ex.amount);
  }
  pdf.setFont('helvetica', 'normal');
  for (const [cat, amt] of catTotals.entries()) {
    pdf.text(cat, 16, y);
    pdf.text(`Rs ${amt.toLocaleString()}`, 193, y, { align: 'right' });
    y += 5.5;
  }

  // Customer-Wise Profit Table
  y += 5;
  pdf.setFillColor(249, 245, 235);
  pdf.rect(14, y - 4.5, 182, 7, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.text('Customer / Party', 16, y);
  pdf.text('Bills', 105, y, { align: 'right' });
  pdf.text('Billed', 138, y, { align: 'right' });
  pdf.text('Profit', 170, y, { align: 'right' });
  pdf.text('Margin', 193, y, { align: 'right' });

  y += 6.5;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  for (const row of input.customerProfits.slice(0, 15)) {
    if (y > 268) {
      pdf.addPage();
      y = 20;
    }
    pdf.text(row.customerName.slice(0, 38), 16, y);
    pdf.text(String(row.invoiceCount), 105, y, { align: 'right' });
    pdf.text(`Rs ${row.revenue.toLocaleString()}`, 138, y, { align: 'right' });
    pdf.text(`Rs ${row.profit.toLocaleString()}`, 170, y, { align: 'right' });
    pdf.text(`${row.marginPct}%`, 193, y, { align: 'right' });
    y += 5.5;
  }

  // Brand-Wise Profit Table
  if (input.brandProfits && input.brandProfits.length > 0) {
    y += 5;
    if (y > 250) {
      pdf.addPage();
      y = 20;
    }
    pdf.setFillColor(240, 244, 248);
    pdf.rect(14, y - 4.5, 182, 7, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.text('Brand / Make', 16, y);
    pdf.text('Units', 105, y, { align: 'right' });
    pdf.text('Sales', 138, y, { align: 'right' });
    pdf.text('Profit', 170, y, { align: 'right' });
    pdf.text('Margin', 193, y, { align: 'right' });

    y += 6.5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    for (const row of input.brandProfits.slice(0, 20)) {
      if (y > 268) {
        pdf.addPage();
        y = 20;
      }
      pdf.text(row.brand.slice(0, 34), 16, y);
      pdf.text(`${row.unitsSold} pc`, 105, y, { align: 'right' });
      pdf.text(`Rs ${row.revenue.toLocaleString()}`, 138, y, { align: 'right' });
      pdf.text(`Rs ${row.profit.toLocaleString()}`, 170, y, { align: 'right' });
      pdf.text(`${row.marginPct}%`, 193, y, { align: 'right' });
      y += 5.5;
    }
  }

  return new Uint8Array(pdf.output('arraybuffer'));
}

export async function exportProfitReportPdf(input: {
  periodLabel: string;
  summary: MonthlySummaryReport;
  expenses: ExpenseRecord[];
  customerProfits: CustomerProfitRow[];
  brandProfits?: BrandProfitRow[];
}): Promise<void> {
  const logoDataUrl = await loadUmairLogoDataUrl();
  const bytes = buildProfitReportPdfBytes({ ...input, logoDataUrl });
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  void saveBlobAsFile(blob, `Umair-Autos-Profit-Report-${new Date().toISOString().slice(0, 10)}.pdf`);
}

/**
 * Generates an A4 Party Khata Statement PDF matching Date | Details | Ref No. | V. No. | Debit | Credit | Balance.
 */
export function buildPartyLedgerPdfBytes(input: {
  customer: Customer;
  statement: PartyRunningStatement;
  startDate?: string;
  endDate?: string;
  logoDataUrl?: string | null;
}): Uint8Array {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = drawBrandedPdfHeader(
    pdf,
    'UMAIR AUTOS — PARTY LEDGER STATEMENT',
    `Party: ${input.customer.name} (${input.customer.city}) · Range: ${input.startDate || 'Start'} to ${input.endDate || 'Today'}`,
    input.logoDataUrl
  );

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.text(`Opening Balance: Rs ${input.statement.openingBeforeRange.toLocaleString()}`, 14, y);
  pdf.text(`Closing Balance Due: Rs ${input.statement.closingBalance.toLocaleString()}`, 196, y, {
    align: 'right',
  });

  y += 7;
  pdf.setFillColor(249, 245, 235);
  pdf.rect(14, y - 4.5, 182, 6.5, 'F');
  pdf.setFontSize(8.2);
  pdf.text('Date', 15, y);
  pdf.text('Details', 35, y);
  pdf.text('Ref No.', 98, y);
  pdf.text('V. No.', 120, y);
  pdf.text('Debit', 148, y, { align: 'right' });
  pdf.text('Credit', 172, y, { align: 'right' });
  pdf.text('Balance', 195, y, { align: 'right' });

  y += 6;
  pdf.setFont('helvetica', 'normal');
  for (const row of input.statement.rows) {
    if (y > 274) {
      pdf.addPage();
      y = 18;
    }
    pdf.text(row.entry.date, 15, y);
    pdf.text((row.entry.note || row.entry.entryType).slice(0, 32), 35, y);
    pdf.text(row.refNo.slice(0, 11), 98, y);
    pdf.text(row.voucherNo.slice(0, 10), 120, y);
    pdf.text(row.entry.debit > 0 ? row.entry.debit.toLocaleString() : '-', 148, y, { align: 'right' });
    pdf.text(row.entry.credit > 0 ? row.entry.credit.toLocaleString() : '-', 172, y, { align: 'right' });
    pdf.text(row.runningBalance.toLocaleString(), 195, y, { align: 'right' });
    y += 5.4;
  }

  y += 3;
  pdf.line(14, y, 196, y);
  y += 6;
  pdf.setFont('helvetica', 'bold');
  pdf.text(
    `Totals — Debit: Rs ${input.statement.totalDebit.toLocaleString()} · Credit: Rs ${input.statement.totalCredit.toLocaleString()} · Balance Due: Rs ${input.statement.closingBalance.toLocaleString()}`,
    14,
    y
  );

  return new Uint8Array(pdf.output('arraybuffer'));
}

/**
 * Renders a crisp 2x DPI branded PNG invoice image directly on an offscreen canvas
 * so Share Image works in 1 click from Invoice Desk without needing a mounted modal.
 */
export async function buildInvoiceImageBlob(
  invoice: Invoice,
  netLedgerDue?: number
): Promise<Blob> {
  const logoDataUrl = await loadUmairLogoDataUrl();
  const width = 800;
  const lineHeight = 32;
  const headerHeight = 195;
  const footerHeight = 170 + (invoice.comment ? 26 : 0) + (netLedgerDue !== undefined ? 26 : 0);
  const height = headerHeight + Math.max(1, invoice.lines.length) * lineHeight + footerHeight;

  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.scale(2, 2);

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#d4d4d8';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 12, width - 24, height - 24);

  // Top Header
  let headerOffsetY = 30;
  if (logoDataUrl) {
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 36, 28, 220, 36);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = logoDataUrl;
    });
  } else {
    ctx.fillStyle = '#181b20';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('UMAIR AUTOS', 36, 54);
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f2a4d';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('SALES BILL / INVOICE', width - 36, 48);
  ctx.fillStyle = '#6b7280';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('Madina Plaza, Shop # G-11, M.A. Jinnah Rd, Karachi', width - 36, 66);

  headerOffsetY = 82;
  ctx.strokeStyle = '#b8892d';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(36, headerOffsetY);
  ctx.lineTo(width - 36, headerOffsetY);
  ctx.stroke();

  // Invoice Meta
  ctx.textAlign = 'left';
  ctx.fillStyle = '#181b20';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText(`Invoice #: ${invoice.id}`, 36, headerOffsetY + 26);
  ctx.fillText(`Customer: ${invoice.customerName}`, 36, headerOffsetY + 48);
  ctx.textAlign = 'right';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText(`Date: ${invoice.date}`, width - 36, headerOffsetY + 26);
  ctx.fillText(`Mode: ${invoice.paymentMethod}`, width - 36, headerOffsetY + 48);

  // Table header
  const tableTop = headerOffsetY + 68;
  ctx.fillStyle = '#faf4e6';
  ctx.fillRect(36, tableTop, width - 72, 30);
  ctx.strokeStyle = '#181b20';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(36, tableTop);
  ctx.lineTo(width - 36, tableTop);
  ctx.moveTo(36, tableTop + 30);
  ctx.lineTo(width - 36, tableTop + 30);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#181b20';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText('#', 46, tableTop + 20);
  ctx.fillText('Item & Spec', 80, tableTop + 20);
  ctx.textAlign = 'right';
  ctx.fillText('Qty / Wt', 530, tableTop + 20);
  ctx.fillText('Rate', 635, tableTop + 20);
  ctx.fillText('Amount', width - 46, tableTop + 20);

  let y = tableTop + 52;
  ctx.font = '12.5px system-ui, sans-serif';
  invoice.lines.forEach((line, idx) => {
    const label = `${line.brand} ${line.productName} (${line.size})`.slice(0, 50);
    const qtyStr = line.unitMode === 'kg' ? `${line.qty} pc (${line.weightKg} kg)` : `${line.qty} pc`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#374151';
    ctx.fillText(String(idx + 1), 46, y);
    ctx.fillStyle = '#111827';
    ctx.fillText(label, 80, y);
    ctx.textAlign = 'right';
    ctx.fillText(qtyStr, 530, y);
    ctx.fillText(`Rs ${line.sellRate.toLocaleString()}`, 635, y);
    ctx.font = 'bold 12.5px system-ui, sans-serif';
    ctx.fillText(`Rs ${line.lineTotal.toLocaleString()}`, width - 46, y);
    ctx.font = '12.5px system-ui, sans-serif';

    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(36, y + 10);
    ctx.lineTo(width - 36, y + 10);
    ctx.stroke();
    y += lineHeight;
  });

  const totalPieces = invoice.lines.reduce((s, l) => s + l.qty, 0);
  y += 12;
  ctx.strokeStyle = '#181b20';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(36, y);
  ctx.lineTo(width - 36, y);
  ctx.stroke();

  y += 28;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#181b20';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.fillText(`Total Pieces: ${totalPieces} pcs`, 36, y);
  ctx.textAlign = 'right';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText(`Grand Total: Rs ${invoice.subtotal.toLocaleString()}`, width - 36, y);

  y += 24;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#6b7280';
  ctx.font = 'italic 11.5px system-ui, sans-serif';
  ctx.fillText(`Amount in Words: ${amountToWordsPkr(invoice.subtotal)}`, 36, y);

  if (netLedgerDue !== undefined) {
    y += 24;
    ctx.fillStyle = '#c62828';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText(`Balance Due: Rs ${netLedgerDue.toLocaleString()}`, 36, y);
  }
  if (invoice.comment) {
    y += 24;
    ctx.fillStyle = '#374151';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`Note: ${invoice.comment}`.slice(0, 92), 36, y);
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#6b7280';
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillText('Umair Autos · Wholesale Radiator Dealer · Karachi', width / 2, height - 30);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode invoice PNG'));
    }, 'image/png');
  });
}

async function shareOrWhatsAppLedgerPdf(opts: {
  bytes: Uint8Array;
  fileName: string;
  title: string;
  whatsappText: string;
}): Promise<'shared' | 'whatsapp'> {
  const blob = new Blob([opts.bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const file = new File([blob], opts.fileName, { type: 'application/pdf' });
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;

  if (nav && typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
    await nav.share({ files: [file], title: opts.title, text: opts.whatsappText });
    return 'shared';
  }

  const waUrl = buildWhatsAppUrl(opts.whatsappText);
  if (typeof window !== 'undefined') {
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  }
  return 'whatsapp';
}

function downloadPdfBytes(bytes: Uint8Array, fileName: string): void {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  void saveBlobAsFile(blob, fileName);
}

export async function exportPartyLedgerPdf(input: {
  customer: Customer;
  statement: PartyRunningStatement;
  startDate?: string;
  endDate?: string;
}): Promise<void> {
  const logoDataUrl = await loadUmairLogoDataUrl();
  const bytes = buildPartyLedgerPdfBytes({ ...input, logoDataUrl });
  downloadPdfBytes(bytes, `Umair-Autos-Khata-${input.customer.name.replace(/[^a-zA-Z0-9]+/g, '-')}.pdf`);
}

export async function sharePartyLedgerPdf(input: {
  customer: Customer;
  statement: PartyRunningStatement;
  startDate?: string;
  endDate?: string;
}): Promise<'shared' | 'whatsapp'> {
  const logoDataUrl = await loadUmairLogoDataUrl();
  const bytes = buildPartyLedgerPdfBytes({ ...input, logoDataUrl });
  const rangeText = `${input.startDate || 'Start'} to ${input.endDate || 'Today'}`;
  const whatsappText = [
    `*UMAIR AUTOS — PARTY KHATA STATEMENT*`,
    `Party: *${input.customer.name}* (${input.customer.city})`,
    `Period: ${rangeText}`,
    `Opening: Rs ${input.statement.openingBeforeRange.toLocaleString()}`,
    `Debit: Rs ${input.statement.totalDebit.toLocaleString()} · Credit: Rs ${input.statement.totalCredit.toLocaleString()}`,
    `*Closing Balance Due: Rs ${input.statement.closingBalance.toLocaleString()}*`,
  ].join('\n');

  return shareOrWhatsAppLedgerPdf({
    bytes,
    fileName: `Umair-Autos-Khata-${input.customer.name.replace(/[^a-zA-Z0-9]+/g, '-')}.pdf`,
    title: `Umair Autos Khata — ${input.customer.name}`,
    whatsappText,
  });
}

export function buildSupplierLedgerPdfBytes(input: {
  supplier: SupplierPayable;
  statement: PartyRunningStatement;
  startDate?: string;
  endDate?: string;
  logoDataUrl?: string | null;
}): Uint8Array {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = drawBrandedPdfHeader(
    pdf,
    'UMAIR AUTOS — SUPPLIER LEDGER STATEMENT',
    `Supplier: ${input.supplier.vendorName} (${input.supplier.city}) · Range: ${input.startDate || 'Start'} to ${input.endDate || 'Today'}`,
    input.logoDataUrl
  );

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.text(`Opening Payable: Rs ${input.statement.openingBeforeRange.toLocaleString()}`, 14, y);
  pdf.text(`Closing Payable: Rs ${input.statement.closingBalance.toLocaleString()}`, 196, y, {
    align: 'right',
  });

  y += 7;
  pdf.setFillColor(249, 245, 235);
  pdf.rect(14, y - 4.5, 182, 6.5, 'F');
  pdf.setFontSize(8.2);
  pdf.text('Date', 15, y);
  pdf.text('Details', 35, y);
  pdf.text('Ref No.', 98, y);
  pdf.text('V. No.', 120, y);
  pdf.text('Paid (Dr)', 148, y, { align: 'right' });
  pdf.text('Billed (Cr)', 172, y, { align: 'right' });
  pdf.text('Balance', 195, y, { align: 'right' });

  y += 6;
  pdf.setFont('helvetica', 'normal');
  for (const row of input.statement.rows) {
    if (y > 274) {
      pdf.addPage();
      y = 18;
    }
    pdf.text(row.entry.date, 15, y);
    pdf.text((row.entry.note || row.entry.entryType).slice(0, 32), 35, y);
    pdf.text(row.refNo.slice(0, 11), 98, y);
    pdf.text(row.voucherNo.slice(0, 10), 120, y);
    pdf.text(row.entry.debit > 0 ? row.entry.debit.toLocaleString() : '-', 148, y, { align: 'right' });
    pdf.text(row.entry.credit > 0 ? row.entry.credit.toLocaleString() : '-', 172, y, { align: 'right' });
    pdf.text(row.runningBalance.toLocaleString(), 195, y, { align: 'right' });
    y += 5.4;
  }

  y += 3;
  pdf.line(14, y, 196, y);
  y += 6;
  pdf.setFont('helvetica', 'bold');
  pdf.text(
    `Totals — Paid: Rs ${input.statement.totalDebit.toLocaleString()} · Billed: Rs ${input.statement.totalCredit.toLocaleString()} · Closing Payable: Rs ${input.statement.closingBalance.toLocaleString()}`,
    14,
    y
  );

  return new Uint8Array(pdf.output('arraybuffer'));
}

export async function exportSupplierLedgerPdf(input: {
  supplier: SupplierPayable;
  statement: PartyRunningStatement;
  startDate?: string;
  endDate?: string;
}): Promise<void> {
  const logoDataUrl = await loadUmairLogoDataUrl();
  const bytes = buildSupplierLedgerPdfBytes({ ...input, logoDataUrl });
  downloadPdfBytes(bytes, `Umair-Autos-Supplier-${input.supplier.vendorName.replace(/[^a-zA-Z0-9]+/g, '-')}.pdf`);
}

export async function shareSupplierLedgerPdf(input: {
  supplier: SupplierPayable;
  statement: PartyRunningStatement;
  startDate?: string;
  endDate?: string;
}): Promise<'shared' | 'whatsapp'> {
  const logoDataUrl = await loadUmairLogoDataUrl();
  const bytes = buildSupplierLedgerPdfBytes({ ...input, logoDataUrl });
  const rangeText = `${input.startDate || 'Start'} to ${input.endDate || 'Today'}`;
  const whatsappText = [
    `*UMAIR AUTOS — SUPPLIER KHATA STATEMENT*`,
    `Supplier: *${input.supplier.vendorName}* (${input.supplier.city})`,
    `Period: ${rangeText}`,
    `Opening Payable: Rs ${input.statement.openingBeforeRange.toLocaleString()}`,
    `Billed: Rs ${input.statement.totalCredit.toLocaleString()} · Paid: Rs ${input.statement.totalDebit.toLocaleString()}`,
    `*Closing Payable: Rs ${input.statement.closingBalance.toLocaleString()}*`,
  ].join('\n');

  return shareOrWhatsAppLedgerPdf({
    bytes,
    fileName: `Umair-Autos-Supplier-${input.supplier.vendorName.replace(/[^a-zA-Z0-9]+/g, '-')}.pdf`,
    title: `Umair Autos Supplier Khata — ${input.supplier.vendorName}`,
    whatsappText,
  });
}

export function buildCashFlowPdfBytes(input: {
  transactions: readonly CashFlowTransaction[];
  cashInHand: number;
  bankBalance: number;
  rangeLabel: string;
  logoDataUrl?: string | null;
}): Uint8Array {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = drawBrandedPdfHeader(
    pdf,
    'UMAIR AUTOS — CASH FLOW STATEMENT',
    `Range: ${input.rangeLabel} · Cash in Hand: Rs ${input.cashInHand.toLocaleString()} · Bank: Rs ${input.bankBalance.toLocaleString()}`,
    input.logoDataUrl
  );

  pdf.setFillColor(249, 245, 235);
  pdf.rect(14, y - 4.5, 182, 6.5, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.text('Date', 15, y);
  pdf.text('Particulars', 35, y);
  pdf.text('Channel', 98, y);
  pdf.text('Inflow', 124, y, { align: 'right' });
  pdf.text('Outflow', 148, y, { align: 'right' });
  pdf.text('Cash Bal', 172, y, { align: 'right' });
  pdf.text('Bank Bal', 195, y, { align: 'right' });

  y += 6;
  pdf.setFont('helvetica', 'normal');
  for (const tx of input.transactions) {
    if (y > 274) {
      pdf.addPage();
      y = 18;
    }
    const inflow = tx.cashIn + tx.bankIn;
    const outflow = tx.cashOut + tx.bankOut;
    pdf.text(tx.date, 15, y);
    pdf.text(`${tx.partyOrTitle}`.slice(0, 32), 35, y);
    pdf.text(tx.method, 98, y);
    pdf.text(inflow > 0 ? `+${inflow.toLocaleString()}` : '-', 124, y, { align: 'right' });
    pdf.text(outflow > 0 ? `-${outflow.toLocaleString()}` : '-', 148, y, { align: 'right' });
    pdf.text(tx.runningCash.toLocaleString(), 172, y, { align: 'right' });
    pdf.text(tx.runningBank.toLocaleString(), 195, y, { align: 'right' });
    y += 5.4;
  }

  return new Uint8Array(pdf.output('arraybuffer'));
}

export async function exportCashFlowPdf(input: {
  transactions: readonly CashFlowTransaction[];
  cashInHand: number;
  bankBalance: number;
  rangeLabel: string;
}): Promise<void> {
  const logoDataUrl = await loadUmairLogoDataUrl();
  const bytes = buildCashFlowPdfBytes({ ...input, logoDataUrl });
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  void saveBlobAsFile(blob, `Umair-Autos-Cash-Flow-${new Date().toISOString().slice(0, 10)}.pdf`);
}
