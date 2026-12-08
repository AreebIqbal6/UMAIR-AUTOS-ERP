import React from 'react';
import type { Customer, Product } from '../schemas/erpSchemas';
import type { LineAmountResult } from '../engine/costing';
import { amountToWordsPkr } from '../utils/currency';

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
  paymentMethod: 'Cash' | 'Bank' | 'Credit';
  date: string;
  dueDate?: string;
  lines: LiveReceiptLine[];
  subtotal: number;
  paidAmount: number;
}

export const LiveReceiptPreview: React.FC<LiveReceiptPreviewProps> = ({
  customer,
  paymentMethod,
  date,
  dueDate,
  lines,
  subtotal,
  paidAmount,
}) => {
  const totalPieces = lines.reduce((s, l) => s + l.qty, 0);
  const balanceRemaining =
    paymentMethod === 'Credit' ? Math.max(0, subtotal - paidAmount) : 0;

  return (
    <aside
      aria-label="Live receipt preview"
      className="cadra-card p-4 bg-white text-[#181b20] border border-[#d4d4d8] space-y-3 lg:sticky lg:top-4"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b-2 border-[#181b20]">
        <div>
          <img
            src="/brand/umair-autos-logo.png"
            alt="Umair Autos"
            width={160}
            height={24}
            className="h-6 w-auto object-contain"
          />
          <div className="text-[9.5px] font-semibold text-[#525866] mt-0.5">
            Madina Plaza, Shop # G-11, M.A. Jinnah Rd, Karachi
          </div>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-[#faf4e6] border border-[#d4c49e] text-[10px] font-bold uppercase tracking-wide text-[#9a6d16]">
          Live Preview
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px] border-b border-[#e5e7eb] pb-2">
        <div>
          <span className="font-bold text-[#3b4250]">CUSTOMER: </span>
          <span className="font-semibold text-[#111827]">
            {customer?.name ?? 'Select Customer'}
          </span>
        </div>
        <div className="text-right tabular-nums">
          <span className="font-bold text-[#3b4250]">DATE: </span>
          <span>{date}</span>
        </div>
        <div>
          <span className="font-bold text-[#3b4250]">MODE: </span>
          <span className="font-semibold">{paymentMethod}</span>
          {paymentMethod === 'Credit' && dueDate && (
            <span className="text-[#6b7280] ml-1">(Due {dueDate})</span>
          )}
        </div>
        <div className="text-right tabular-nums">
          <span className="font-bold text-[#3b4250]">TOTAL PIECES: </span>
          <strong className="text-[#111827]">{totalPieces} pcs</strong>
        </div>
      </div>

      <div className="overflow-x-auto max-h-72 overflow-y-auto">
        <table className="w-full text-left border-collapse text-[10.5px]">
          <thead>
            <tr className="bg-[#faf4e6] border-y border-[#181b20] text-[#181b20] font-bold">
              <th className="py-1 px-1 w-6 text-center">#</th>
              <th className="py-1 px-1">Item &amp; Size</th>
              <th className="py-1 px-1 text-center">Qty</th>
              <th className="py-1 px-1 text-right">Rate</th>
              <th className="py-1 px-1 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e5e7eb] tabular-nums">
            {lines.map((l, idx) => (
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
                  {l.unitMode === 'kg' ? `${l.qty}pc (${l.weightKg}kg)` : `${l.qty} pc`}
                </td>
                <td className="py-1.5 px-1 text-right text-[#374151]">
                  {l.sellRate.toLocaleString()}
                </td>
                <td className="py-1.5 px-1 text-right font-bold text-[#111827]">
                  Rs {l.amounts.lineTotal.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="pt-2 border-t-2 border-[#0f2a4d] space-y-1 tabular-nums">
        <div className="flex items-center justify-between text-[11px] text-[#374151]">
          <span>Total Pieces</span>
          <strong>{totalPieces} pcs</strong>
        </div>
        <div className="flex items-center justify-between text-[14px] font-bold text-[#0f2a4d]">
          <span>GRAND TOTAL</span>
          <span>Rs {subtotal.toLocaleString()}</span>
        </div>
        {paymentMethod === 'Credit' && (
          <div className="flex items-center justify-between text-[10.5px] text-[#6b7280]">
            <span>Advance Paid: Rs {paidAmount.toLocaleString()}</span>
            <span className="font-semibold text-[#c62828]">
              Credit Due: Rs {balanceRemaining.toLocaleString()}
            </span>
          </div>
        )}
        <div className="text-[9.5px] italic text-[#6b7280] pt-0.5">
          {amountToWordsPkr(subtotal)}
        </div>
      </div>

      <div className="pt-1.5 border-t border-[#e5e7eb] text-[9.5px] text-center text-[#6b7280]">
        S.M. Waleed: 0333-3018956 · M. Umair: 0334-3978359
      </div>
    </aside>
  );
};
