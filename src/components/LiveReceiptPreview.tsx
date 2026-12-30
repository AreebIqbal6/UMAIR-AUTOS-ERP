import React from 'react';
import type { Customer, Product, ShopSettings } from '../schemas/erpSchemas';
import type { LineAmountResult } from '../engine/costing';
import { amountToWordsPkr } from '../utils/currency';
import { formatPkr, pluralize, WALKING_CUSTOMER_LABEL } from '../utils/format';

interface LiveReceiptLine {
  key: string;
  prod?: Product;
  unitMode: 'pc' | 'kg';
  qty: number;
  weightKg: number;
  sellRate: number;
  amounts: LineAmountResult;
}

interface LiveReceiptPreviewProps {
  customer?: Customer;
  walkInName?: string;
  comment?: string;
  previousLedgerBalance?: number;
  paymentMethod: string;
  date: string;
  dueDate?: string;
  lines: LiveReceiptLine[];
  subtotal: number;
  paidAmount: number;
  shopSettings?: ShopSettings;
}

export const LiveReceiptPreview: React.FC<LiveReceiptPreviewProps> = ({
  customer,
  walkInName,
  comment,
  previousLedgerBalance = 0,
  paymentMethod,
  date,
  dueDate,
  lines,
  subtotal,
  paidAmount,
  shopSettings,
}) => {
  const validLines = lines.filter((l) => Boolean(l.prod));
  const totalPieces = validLines.reduce((s, l) => s + l.qty, 0);
  const isCredit = paymentMethod === 'Credit';
  const thisBillDue = isCredit ? Math.max(0, subtotal - paidAmount) : 0;
  const combinedTotal = previousLedgerBalance + thisBillDue;
  const displayCustomerName =
    customer?.isWalking && walkInName?.trim()
      ? `${walkInName.trim()} (${WALKING_CUSTOMER_LABEL})`
      : customer?.isWalking
        ? WALKING_CUSTOMER_LABEL
        : (customer?.name ?? 'Select Customer');

  return (
    <aside
      aria-label="Live receipt preview"
      className="cadra-card p-4 bg-white text-[#181b20] border border-[#d4d4d8] space-y-3 lg:sticky lg:top-4"
    >
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b-2 border-[#181b20]">
        <div className="min-w-0">
          <img
            src={shopSettings?.logoUrl || '/brand/umair-autos-logo.png'}
            alt={shopSettings?.shopName || 'Umair Autos'}
            width={160}
            height={24}
            className="h-6 w-auto object-contain"
          />
          <div className="text-[10px] font-medium text-[#525866] mt-0.5 truncate">
            {shopSettings?.address || 'Madina Plaza, M.A. Jinnah Rd, Karachi'}
          </div>
        </div>
        <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#faf4e6] border border-[#d4c49e] text-[10px] font-bold uppercase tracking-wide text-[#9a6d16]">
          Live Bill
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] border-b border-[#e5e7eb] pb-2">
        <div className="col-span-2">
          <span className="font-bold text-[#3b4250]">Party: </span>
          <span className="font-semibold text-[#111827]">{displayCustomerName}</span>
        </div>
        <div className="tabular-nums">
          <span className="font-bold text-[#3b4250]">Date: </span>
          <span>{date}</span>
        </div>
        <div className="text-right tabular-nums">
          <span className="font-bold text-[#3b4250]">Qty: </span>
          <strong className="text-[#111827]">{pluralize(totalPieces, 'pc')}</strong>
        </div>
        <div className="col-span-2">
          <span className="font-bold text-[#3b4250]">Mode: </span>
          <span className="font-semibold">{paymentMethod}</span>
          {isCredit && dueDate && (
            <span className="text-[#6b7280] ml-1 text-[10px]">(Due {dueDate})</span>
          )}
        </div>
      </div>

      <div className="overflow-x-auto max-h-72 overflow-y-auto">
        <table className="w-full text-left border-collapse text-[11px]">
          <thead>
            <tr className="bg-[#faf4e6] border-y border-[#181b20] text-[#181b20] font-bold">
              <th className="py-1.5 px-1 w-6 text-center">#</th>
              <th className="py-1.5 px-1">Item</th>
              <th className="py-1.5 px-1 text-center">Qty</th>
              <th className="py-1.5 px-1 text-right">Rate</th>
              <th className="py-1.5 px-1 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e5e7eb] tabular-nums">
            {validLines.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-[#6b7280] italic">
                  Press <kbd className="px-1 py-0.5 rounded bg-[#f3f4f6] border border-[#d1d5db] text-[10px] not-italic font-mono">F2</kbd> or search an item on the left to add lines
                </td>
              </tr>
            ) : (
              validLines.map((l, idx) => (
                <tr key={l.key}>
                  <td className="py-1.5 px-1 text-center text-[#6b7280] font-semibold">{idx + 1}</td>
                  <td className="py-1.5 px-1">
                    <div className="font-semibold text-[#111827] leading-tight">
                      {l.prod ? `${l.prod.brand} ${l.prod.name}` : 'Select SKU'}
                    </div>
                    {l.prod && (
                      <div className="text-[9.5px] text-[#6b7280] font-mono">{l.prod.sku}</div>
                    )}
                  </td>
                  <td className="py-1.5 px-1 text-center font-medium">
                    {l.unitMode === 'kg' ? `${l.qty} (${l.weightKg}kg)` : `${l.qty}`}
                  </td>
                  <td className="py-1.5 px-1 text-right text-[#374151]">
                    {l.sellRate.toLocaleString('en-PK')}
                  </td>
                  <td className="py-1.5 px-1 text-right font-bold text-[#111827]">
                    {formatPkr(l.amounts.lineTotal)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Clearly separated This Bill Total vs Previous Khata Balance */}
      <div className="pt-2.5 border-t-2 border-[#0f2a4d] space-y-1.5 tabular-nums">
        <div className="flex items-center justify-between text-[11px] text-[#374151]">
          <span>Total Pieces</span>
          <strong>{pluralize(totalPieces, 'pc')}</strong>
        </div>
        <div className="flex items-center justify-between text-[14.5px] font-bold text-[#0f2a4d]">
          <span>This Bill Total</span>
          <span>{formatPkr(subtotal)}</span>
        </div>
        {isCredit && paidAmount > 0 && (
          <div className="flex items-center justify-between text-[11px] text-[#0d7a4e]">
            <span>Paid Now</span>
            <strong>{formatPkr(paidAmount)}</strong>
          </div>
        )}
        {thisBillDue > 0 && (
          <div className="flex items-center justify-between text-[11.5px] font-bold text-[#c62828]">
            <span>This Bill Due</span>
            <span>{formatPkr(thisBillDue)}</span>
          </div>
        )}
        {!customer?.isWalking && previousLedgerBalance > 0 && (
          <div className="mt-1 pt-1.5 border-t border-dashed border-[#d4d4d8] space-y-1">
            <div className="flex items-center justify-between text-[11px] text-[#525866]">
              <span>Previous Khata Balance</span>
              <span className="font-semibold text-[#181b20]">
                {formatPkr(previousLedgerBalance)}
              </span>
            </div>
            {thisBillDue > 0 && (
              <div className="flex items-center justify-between text-[11.5px] font-bold text-[#181b20]">
                <span>Total Balance After Bill</span>
                <span>{formatPkr(combinedTotal)}</span>
              </div>
            )}
          </div>
        )}
        {subtotal > 0 && (
          <div className="text-[9.5px] italic text-[#6b7280] pt-0.5">
            {amountToWordsPkr(subtotal)}
          </div>
        )}
        {comment?.trim() && (
          <div className="mt-1.5 p-1.5 rounded bg-[#f9fafb] border border-[#e5e7eb] text-[10px] text-[#374151]">
            <span className="font-bold">Note: </span>
            {comment.trim()}
          </div>
        )}
      </div>

      <div className="pt-1.5 border-t border-[#e5e7eb] text-[9.5px] text-center text-[#6b7280]">
        {shopSettings?.phone || '+92 333 3018956'}
        {shopSettings?.secondaryPhone ? ` · ${shopSettings.secondaryPhone}` : ''}
      </div>
    </aside>
  );
};
