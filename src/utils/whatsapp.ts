import type { Invoice, Product, Warehouse } from '../schemas/erpSchemas';

/**
 * Normalizes Pakistani phone numbers (e.g. 0333-3018956 -> 923333018956) for wa.me links.
 */
export function formatPhoneNumberForWhatsApp(rawPhone: string): string {
  if (!rawPhone) return '';
  let digits = rawPhone.replace(/\D/g, '');

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0') && digits.length === 11) {
    digits = '92' + digits.slice(1);
  } else if (digits.length === 10 && digits.startsWith('3')) {
    digits = '92' + digits;
  }
  return digits;
}

export function generateInvoiceWhatsAppText(
  invoice: Invoice,
  netLedgerDue?: number
): string {
  const lines = invoice.lines
    .map((line, idx) => {
      const unitDetail =
        line.unitMode === 'kg'
          ? `${line.qty} pc (${line.weightKg} kg) @ Rs ${line.sellRate.toLocaleString()}/kg`
          : `${line.qty} pc @ Rs ${line.sellRate.toLocaleString()}/pc`;
      return `${idx + 1}. *${line.brand} ${line.productName}*\n   ${unitDetail} = *Rs ${line.lineTotal.toLocaleString()}*`;
    })
    .join('\n');

  const totalPieces = invoice.lines.reduce((s, l) => s + l.qty, 0);
  const parts = [
    `*UMAIR AUTOS*`,
    `_Wholesale Radiator Dealer · Karachi_`,
    `--------------------------------`,
    `*Bill #:* ${invoice.id}`,
    `*Date:* ${invoice.date}`,
    `*Customer:* ${invoice.customerName}`,
    `*Payment:* ${invoice.paymentMethod}`,
    `*Total Pieces:* ${totalPieces} pcs`,
    `--------------------------------`,
    lines,
    `--------------------------------`,
    `*Grand Total:* Rs ${invoice.subtotal.toLocaleString()}`,
    ...(netLedgerDue !== undefined
      ? [`*Balance Due:* Rs ${netLedgerDue.toLocaleString()}`]
      : []),
    ...(invoice.comment ? [`*Note:* ${invoice.comment}`] : []),
    `\n_Madina Plaza, Shop # G-11, M.A. Jinnah Road, Near Saeed Manzil, Karachi_`,
    `_S.M. Waleed: 0333-3018956 · M. Umair: 0334-3978359_`,
  ];

  return parts.join('\n');
}

/**
 * Loader Picking Slip (Godown Parchi) — godown + item + qty only, zero prices.
 */
export function generatePickingSlipText(
  invoice: Invoice,
  warehouses: readonly Warehouse[]
): string {
  const lines = invoice.lines
    .map((line, idx) => {
      const whName = warehouses.find((w) => w.id === line.godam)?.name;
      const whLabel = whName ? `${line.godam} (${whName})` : line.godam;
      const qtyStr =
        line.unitMode === 'kg' ? `${line.qty} pc (${line.weightKg} kg)` : `${line.qty} pc`;
      return `${idx + 1}. *[${whLabel}]* ${line.brand} ${line.productName} — *${qtyStr}*`;
    })
    .join('\n');

  const totalPieces = invoice.lines.reduce((s, l) => s + l.qty, 0);
  return [
    `*GODOWN PARCHI · PICKING SLIP*`,
    `Bill: *${invoice.id}* · Party: ${invoice.customerName}`,
    `Total Items to Pull: *${totalPieces} pcs*`,
    `--------------------------------`,
    lines,
  ].join('\n');
}

/**
 * Genius Feature #4: WhatsApp Warehouse Stock Sheet in shop's familiar *BRAND* format.
 */
export function generateWarehouseStockWhatsAppText(
  warehouse: Warehouse,
  products: readonly Product[]
): string {
  const inWh = products.filter((p) => (p.stockByGodam[warehouse.id] || 0) > 0);
  const byBrand = new Map<string, { name: string; qty: number }[]>();
  for (const p of inWh) {
    const arr = byBrand.get(p.brand) ?? [];
    arr.push({ name: p.name, qty: p.stockByGodam[warehouse.id] || 0 });
    byBrand.set(p.brand, arr);
  }

  const sections: string[] = [];
  for (const [brand, items] of byBrand.entries()) {
    const body = items
      .map((it) => `${it.name.replace(/x/g, '*')}    ${String(it.qty).padStart(2, '0')}pc`)
      .join('\n');
    sections.push(`*${brand.toUpperCase()}*\n${body}`);
  }

  const totalUnits = inWh.reduce((s, p) => s + (p.stockByGodam[warehouse.id] || 0), 0);
  return [
    `*${warehouse.name} (${warehouse.code})*`,
    `Total: ${totalUnits} pcs across ${inWh.length} items`,
    '',
    sections.join('\n\n'),
  ].join('\n');
}

/**
 * Daily Closing Summary WhatsApp digest for Owner / Admin.
 */
export function generateDailyOwnerDigestText(input: {
  date: string;
  salesToday: number;
  cashCollectedToday: number;
  bankCollectedToday: number;
  cashExpensesToday: number;
  cashInDrawer: number;
  newUdhaarToday?: number;
  pendingApprovalsCount: number;
}): string {
  return [
    `*UMAIR AUTOS — DAILY CLOSING SUMMARY (${input.date})*`,
    `--------------------------------`,
    `*Today Sales:* Rs ${input.salesToday.toLocaleString()}`,
    `*Cash Collected:* Rs ${input.cashCollectedToday.toLocaleString()}`,
    `*Bank Received:* Rs ${input.bankCollectedToday.toLocaleString()}`,
    `*New Udhaar (Credit):* Rs ${(input.newUdhaarToday ?? 0).toLocaleString()}`,
    `*Cash Expenses:* Rs ${input.cashExpensesToday.toLocaleString()}`,
    `*Cash in Drawer Now:* Rs ${input.cashInDrawer.toLocaleString()}`,
    `*Pending Device Approvals:* ${input.pendingApprovalsCount}`,
    `--------------------------------`,
    `_Umair Autos ERP · Madina Plaza, Karachi_`,
  ].join('\n');
}

export function generateLedgerWhatsAppText(input: {
  partyName: string;
  city: string;
  totalBilled: number;
  totalPaid: number;
  netReceivable: number;
  advanceCredit: number;
}): string {
  const statusLine =
    input.advanceCredit > 0
      ? `*Advance Balance:* Rs ${input.advanceCredit.toLocaleString()}`
      : `*Balance Due:* Rs ${input.netReceivable.toLocaleString()}`;

  return [
    `*UMAIR AUTOS — KARACHI*`,
    `*CUSTOMER ACCOUNT SUMMARY*`,
    `--------------------------------`,
    `*Party:* ${input.partyName} (${input.city})`,
    `*Total Billed:* Rs ${input.totalBilled.toLocaleString()}`,
    `*Total Paid:* Rs ${input.totalPaid.toLocaleString()}`,
    statusLine,
    `--------------------------------`,
    `_Madina Plaza, Shop # G-11, M.A. Jinnah Road, Karachi_`,
    `_WhatsApp: 0333-3018956 / 0334-3978359_`,
  ].join('\n');
}

/**
 * Opens the device's WhatsApp composer with prefilled text and NO recipient phone number,
 * so the user always chooses the intended chat themselves (never defaults to a hardcoded number).
 */
export function buildWhatsAppUrl(text: string): string {
  const encoded = encodeURIComponent(text);
  return `https://api.whatsapp.com/send?text=${encoded}`;
}
