import React, { useEffect } from 'react';
import { DownloadSimple, Printer, X } from '@phosphor-icons/react';
import type { ReceivingBatch } from '../schemas/erpSchemas';
import { exportReceivingBatchPdf } from '../utils/exportPdf';
import { fmtNum } from '../utils/format';

interface ReceivingBatchModalProps {
  batch: ReceivingBatch | null;
  warehouseName?: string;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

export const ReceivingBatchModal: React.FC<ReceivingBatchModalProps> = ({
  batch,
  warehouseName,
  onClose,
  onShowToast,
}) => {
  useEffect(() => {
    if (!batch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [batch, onClose]);

  if (!batch) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Receiving Batch ${batch.id}`}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl cadra-card overflow-hidden animate-[modalIn_180ms_ease-out] my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 no-print">
          <span className="text-[13.5px] font-bold text-[var(--text-primary)]">
            Receiving Batch Invoice · {batch.id}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                exportReceivingBatchPdf(batch, warehouseName);
                onShowToast(`Downloaded Umair-Autos-${batch.id}.pdf`);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
            >
              <DownloadSimple size={13} weight="bold" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-crimson)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
            >
              <Printer size={13} />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receiving invoice"
              className="w-8 h-8 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="p-6 bg-white text-[#181b20] space-y-4">
          <div className="flex items-center justify-between border-b-2 border-[#181b20] pb-3">
            <div>
              <h2 className="text-[17px] font-bold text-[#181b20]">
                UMAIR AUTOS — RECEIVING BATCH SLIP (GRN)
              </h2>
              <p className="text-[11px] text-[#525866] m-0">
                Madina Plaza, Shop # G-11, M.A. Jinnah Road, Karachi
              </p>
            </div>
            <div className="text-right font-mono">
              <div className="text-[14px] font-bold text-[#0f2a4d]">{batch.id}</div>
              <div className="text-[11px] text-[#525866]">{batch.date}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11.5px] bg-[#faf4e6] p-3 rounded-xl border border-[#d4c49e]">
            <div>
              <span className="font-bold block text-[10px] text-[#6b7280] uppercase">Supplier</span>
              <span className="font-semibold text-[#111827]">{batch.supplierName}</span>
            </div>
            <div>
              <span className="font-bold block text-[10px] text-[#6b7280] uppercase">
                Receiving Godown
              </span>
              <span className="font-semibold text-[#111827]">
                {batch.godam}
                {warehouseName ? ` · ${warehouseName}` : ''}
              </span>
            </div>
            <div>
              <span className="font-bold block text-[10px] text-[#6b7280] uppercase">
                Bilty / Ref #
              </span>
              <span className="font-semibold text-[#111827]">{batch.referenceNo || '—'}</span>
            </div>
          </div>

          <table className="w-full text-left border-collapse text-[11.5px] tabular-nums">
            <thead>
              <tr className="border-y-2 border-[#181b20] bg-[#f8fafc] font-bold">
                <th className="py-2 px-2">#</th>
                <th className="py-2 px-2">SKU</th>
                <th className="py-2 px-2">Brand &amp; Item</th>
                <th className="py-2 px-2 text-right">Qty</th>
                <th className="py-2 px-2 text-right">Unit Cost</th>
                <th className="py-2 px-2 text-right">Line Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e5e7eb]">
              {batch.lines.map((l, idx) => (
                <tr key={`${l.productId}-${idx}`}>
                  <td className="py-2 px-2 text-[#6b7280]">{idx + 1}</td>
                  <td className="py-2 px-2 font-mono text-[10.5px]">{l.sku}</td>
                  <td className="py-2 px-2 font-semibold">
                    {l.brand} · {l.productName}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold">{l.qty} pcs</td>
                  <td className="py-2 px-2 text-right">Rs {fmtNum(l.unitCost)}</td>
                  <td className="py-2 px-2 text-right font-bold">
                    Rs {fmtNum(l.lineTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="pt-3 border-t-2 border-[#0f2a4d] flex items-center justify-between text-[13px] font-bold tabular-nums">
            <span>TOTAL RECEIVED: {batch.totalQty} pcs</span>
            <span>BATCH COST: Rs {fmtNum(batch.totalCost)}</span>
          </div>
          {batch.note && (
            <div className="text-[11px] text-[#525866]">Note: {batch.note}</div>
          )}
        </div>
      </div>
    </div>
  );
};
