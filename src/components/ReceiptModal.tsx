import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  DownloadSimple,
  FloppyDisk,
  Package,
  Printer,
  Receipt as ReceiptIcon,
  WhatsappLogo,
  X,
} from '@phosphor-icons/react';
import type { Invoice } from '../schemas/erpSchemas';
import {
  buildWhatsAppUrl,
  generateInvoiceWhatsAppText,
  generatePickingSlipText,
} from '../utils/whatsapp';
import { useErpStore } from '../store/useErpStore';
import { amountToWordsPkr } from '../utils/currency';
import { saveInvoiceBackupBundle } from '../utils/autoBackup';
import { isEditableTarget } from '../utils/keyboard';

interface ReceiptModalProps {
  invoice: Invoice | null;
  customerPhone?: string;
  customerCity?: string;
  previousLedgerBalance?: number;
  netLedgerDue?: number;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

const ITEMS_FIRST_PAGE = 22;
const ITEMS_CONTINUATION_PAGE = 34;

/**
 * Deterministic crisp vector barcode bars for A4 & 80mm Maxim invoices without external bloat.
 */
const InvoiceBarcodeSvg: React.FC<{ code: string }> = ({ code }) => {
  const bars = useMemo(() => {
    const out: { x: number; w: number }[] = [];
    let x = 2;
    for (let i = 0; i < code.length; i++) {
      const charCode = code.charCodeAt(i);
      const weights = [
        (charCode % 3) + 1,
        ((charCode >> 1) % 2) + 1,
        ((charCode >> 2) % 3) + 1,
        ((charCode >> 3) % 2) + 1,
      ];
      weights.forEach((w, idx) => {
        if (idx % 2 === 0) out.push({ x, w: w * 1.4 });
        x += w * 1.4 + 1.2;
      });
    }
    return { bars: out, totalWidth: Math.max(120, x + 2) };
  }, [code]);

  return (
    <svg
      width={bars.totalWidth}
      height={26}
      viewBox={`0 0 ${bars.totalWidth} 26`}
      aria-label={`Barcode ${code}`}
      className="h-[24px] w-auto"
    >
      {bars.bars.map((b, i) => (
        <rect key={i} x={b.x} y={0} width={b.w} height={24} fill="#0f2a4d" />
      ))}
    </svg>
  );
};

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  invoice,
  customerPhone,
  customerCity,
  netLedgerDue,
  onClose,
  onShowToast,
}) => {
  const warehouses = useErpStore((s) => s.warehouses);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [layoutMode, setLayoutMode] = useState<'a4' | 'thermal' | 'parchi'>('a4');
  const [parchiWidth, setParchiWidth] = useState<'80mm' | 'a4'>('80mm');

  const chunks = useMemo(() => {
    if (!invoice) return [];
    if (invoice.lines.length <= ITEMS_FIRST_PAGE) return [invoice.lines];
    const result: (typeof invoice.lines)[] = [invoice.lines.slice(0, ITEMS_FIRST_PAGE)];
    let remaining = invoice.lines.slice(ITEMS_FIRST_PAGE);
    while (remaining.length > 0) {
      result.push(remaining.slice(0, ITEMS_CONTINUATION_PAGE));
      remaining = remaining.slice(ITEMS_CONTINUATION_PAGE);
    }
    return result;
  }, [invoice]);

  const handleDownloadPdf = useCallback(async () => {
    if (!sheetRef.current || !invoice) return;
    setDownloading(true);
    try {
      const { exportReceiptElementToPdf } = await import('../utils/exportPdf');
      const fileSlug = layoutMode === 'parchi' ? `${invoice.id}-Parchi` : invoice.id;
      await exportReceiptElementToPdf(sheetRef.current, fileSlug);
      onShowToast(`Saved Umair-Autos-${fileSlug}.pdf`);
    } catch {
      onShowToast('PDF export failed — try Print instead');
    } finally {
      setDownloading(false);
    }
  }, [invoice, layoutMode, onShowToast]);

  useEffect(() => {
    if (!invoice) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (isEditableTarget(e.target)) return;
      const lower = e.key.toLowerCase();
      if (lower === 't') {
        e.preventDefault();
        setLayoutMode((m) => (m === 'a4' ? 'thermal' : 'a4'));
      } else if (lower === 'p') {
        e.preventDefault();
        window.print();
      } else if (lower === 'd') {
        e.preventDefault();
        void handleDownloadPdf();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [invoice, onClose, handleDownloadPdf]);

  if (!invoice) return null;

  const verifyUrl = `https://umairautoserp.vercel.app/invoices?bill=${encodeURIComponent(invoice.id)}`;

  const getSerialOffset = (pageIndex: number) => {
    if (pageIndex === 0) return 0;
    let offset = ITEMS_FIRST_PAGE;
    for (let i = 1; i < pageIndex; i++) {
      offset += chunks[i].length;
    }
    return offset;
  };

  const handleSaveBackup = async () => {
    const mode = await saveInvoiceBackupBundle(invoice);
    onShowToast(
      mode === 'folder'
        ? `Saved ${invoice.id} backup into linked folder`
        : `Downloaded ${invoice.id} backup files`
    );
  };

  const totalPieces = invoice.lines.reduce((s, l) => s + l.qty, 0);
  const whatsappUrl = buildWhatsAppUrl(
    generateInvoiceWhatsAppText(invoice, netLedgerDue),
    customerPhone
  );
  const parchiUrl = buildWhatsAppUrl(generatePickingSlipText(invoice, warehouses));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Invoice ${invoice.id}`}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5 overflow-y-auto"
    >
      <div className="w-full max-w-3xl cadra-card overflow-hidden animate-[modalIn_180ms_ease-out] my-auto">
        {/* Top Modal Header Bar with Dedicated Top-Right Close (✕) */}
        <div className="px-4 py-2.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2.5">
            <span className="text-[13.5px] font-bold text-[var(--text-primary)]">
              Invoice {invoice.id}
            </span>
            <div className="inline-flex rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setLayoutMode('a4')}
                className={`px-2.5 py-0.5 rounded-full font-semibold cursor-pointer ${
                  layoutMode === 'a4'
                    ? 'bg-[var(--brand-navy)] text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                A4 Invoice
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('thermal')}
                title="Shortcut: T"
                className={`px-2.5 py-0.5 rounded-full font-semibold cursor-pointer ${
                  layoutMode === 'thermal'
                    ? 'bg-[var(--brand-navy)] text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                80mm Thermal <span className="opacity-65 text-[9.5px] hidden sm:inline">[T]</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('parchi')}
                title="Printable loader slip (godown + qty only, zero prices)"
                className={`px-2.5 py-0.5 rounded-full font-semibold cursor-pointer ${
                  layoutMode === 'parchi'
                    ? 'bg-[var(--brand-navy)] text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Godown Parchi
              </button>
              {layoutMode === 'parchi' && (
                <button
                  type="button"
                  onClick={() => setParchiWidth((w) => (w === '80mm' ? 'a4' : '80mm'))}
                  className="px-2 py-0.5 rounded-full bg-[var(--accent-amber)]/20 text-[var(--text-primary)] font-semibold cursor-pointer"
                >
                  {parchiWidth === '80mm' ? '80mm Thermal' : 'A4 Wide'}
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Close Preview (Esc)"
            aria-label="Close receipt modal"
            className="w-8 h-8 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--brand-crimson)] hover:text-white hover:border-[var(--brand-crimson)] cursor-pointer transition-colors"
          >
            <X size={16} weight="bold" />
          </button>
        </div>

        {/* Dedicated Options Toolbar */}
        <div className="px-4 py-2 bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-end gap-1.5 no-print">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-whatsapp)] hover:bg-[var(--brand-whatsapp-hover)] text-[#072613] text-[11.5px] font-bold cursor-pointer btn-press"
          >
            <WhatsappLogo size={14} weight="fill" />
            <span>WhatsApp</span>
          </a>
          <a
            href={parchiUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Loader picking slip (godown + qty only, zero prices)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press"
          >
            <Package size={13} />
            <span>Godown Parchi</span>
          </a>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloading}
            title="Shortcut: D"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press disabled:opacity-60"
          >
            <DownloadSimple size={13} weight="bold" />
            <span>{downloading ? 'Saving...' : 'PDF'}</span>
            <span className="opacity-65 text-[9.5px] hidden sm:inline">[D]</span>
          </button>
          <button
            type="button"
            onClick={handleSaveBackup}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press"
          >
            <FloppyDisk size={13} />
            <span>SQL Backup</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            title="Shortcut: P"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
          >
            <Printer size={13} />
            <span>Print</span>
            <span className="opacity-75 text-[9.5px] hidden sm:inline">[P]</span>
          </button>
        </div>

        {/* Printable Document Area */}
        <div className="p-3 sm:p-5 max-h-[78vh] overflow-y-auto bg-[#e5e7eb]">
          {layoutMode === 'parchi' ? (
            parchiWidth === '80mm' ? (
              <div
                ref={sheetRef}
                id="umair-receipt-sheet"
                className="mx-auto w-[302px] bg-white text-[#111827] p-4 border border-[#d1d5db] font-mono text-[11px] space-y-2.5"
              >
                <div className="text-center border-b border-dashed border-[#6b7280] pb-2">
                  <div className="font-bold text-[12px] text-[#0f2a4d]">
                    UMAIR AUTOS &middot; GODOWN PARCHI
                  </div>
                  <div className="text-[9.5px] text-[#4b5563]">
                    80mm Loader Picking Slip (Zero Prices)
                  </div>
                </div>

                <div className="space-y-0.5 text-[10.5px] border-b border-dashed border-[#6b7280] pb-2">
                  <div className="flex justify-between">
                    <span>Bill #:</span>
                    <strong>{invoice.id}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Date:</span>
                    <span>{invoice.date}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Party:</span>
                    <strong className="truncate max-w-[165px]">{invoice.customerName}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Total Pieces:</span>
                    <strong>{totalPieces} pcs</strong>
                  </div>
                </div>

                <div className="space-y-2 border-b border-dashed border-[#6b7280] pb-2">
                  {invoice.lines.map((line, i) => {
                    const wh = warehouses.find((w) => w.id === line.godam);
                    return (
                      <div key={`${line.productId}-${line.godam}-${i}`} className="space-y-0.5">
                        <div className="font-bold text-[#0f2a4d]">
                          [{line.godam}{wh ? ` · ${wh.name}` : ''}]
                        </div>
                        <div className="flex justify-between gap-2 text-[10.5px]">
                          <span className="font-semibold">
                            {i + 1}. {line.brand} {line.productName}
                          </span>
                          <strong className="shrink-0">
                            {line.unitMode === 'kg'
                              ? `${line.qty}pc (${line.weightKg}kg)`
                              : `${line.qty} pc`}
                          </strong>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {invoice.comment && (
                  <div className="text-[10px] border-b border-dashed border-[#6b7280] pb-2">
                    <strong>Note:</strong> {invoice.comment}
                  </div>
                )}

                <div className="flex justify-between pt-2 text-[9.5px] text-[#4b5563]">
                  <span>Pulled: __________</span>
                  <span>Checked: __________</span>
                </div>
              </div>
            ) : (
            <div
              ref={sheetRef}
              id="umair-receipt-sheet"
              className="mx-auto w-full max-w-[540px] bg-white text-[#111827] p-5 border border-[#d1d5db] text-[12px] space-y-4"
            >
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b-2 border-[#0f2a4d]">
                <div>
                  <div className="text-[15px] font-extrabold text-[#0f2a4d] tracking-tight">
                    UMAIR AUTOS — GODOWN PARCHI
                  </div>
                  <div className="text-[10.5px] font-semibold text-[#4b5563]">
                    Loader Picking Slip · Zero Prices (Godown Dispatch Copy)
                  </div>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-[#fef3c7] text-[#92400e] text-[10px] font-bold uppercase">
                  Picking Slip
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11.5px] p-2.5 rounded-lg bg-[#f9fafb] border border-[#e5e7eb]">
                <div>
                  <span className="text-[#6b7280] font-semibold">Bill #:</span>{' '}
                  <strong>{invoice.id}</strong>
                </div>
                <div className="text-right tabular-nums">
                  <span className="text-[#6b7280] font-semibold">Date:</span>{' '}
                  <strong>{invoice.date}</strong>
                </div>
                <div>
                  <span className="text-[#6b7280] font-semibold">Party:</span>{' '}
                  <strong>{invoice.customerName}</strong>
                </div>
                <div className="text-right tabular-nums">
                  <span className="text-[#6b7280] font-semibold">Total Pieces:</span>{' '}
                  <strong>{totalPieces} pcs</strong>
                </div>
              </div>

              <table className="w-full text-left border-collapse border border-[#d1d5db] text-[11.5px]">
                <thead>
                  <tr className="bg-[#0f2a4d] text-white">
                    <th className="py-1.5 px-2 text-center w-8">#</th>
                    <th className="py-1.5 px-2">Godown</th>
                    <th className="py-1.5 px-2">Item &amp; Size</th>
                    <th className="py-1.5 px-2 text-right">Pull Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e7eb] tabular-nums">
                  {invoice.lines.map((line, i) => {
                    const wh = warehouses.find((w) => w.id === line.godam);
                    return (
                      <tr key={`${line.productId}-${line.godam}-${i}`}>
                        <td className="py-2 px-2 text-center font-bold text-[#4b5563]">{i + 1}</td>
                        <td className="py-2 px-2 font-bold text-[#0f2a4d]">
                          {line.godam} {wh ? `· ${wh.name}` : ''}
                        </td>
                        <td className="py-2 px-2">
                          <div className="font-semibold text-[#111827]">
                            {line.brand} · {line.productName}
                          </div>
                          <div className="text-[10px] text-[#6b7280]">{line.size}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-bold text-[#111827]">
                          {line.unitMode === 'kg'
                            ? `${line.qty} pc (${line.weightKg} kg)`
                            : `${line.qty} pc`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="flex items-center justify-between pt-4 border-t border-dashed border-[#9ca3af] text-[10.5px] font-semibold text-[#4b5563]">
                <span>Pulled By: ________________________</span>
                <span>Checked By: ________________________</span>
              </div>
            </div>
            )
          ) : layoutMode === 'thermal' ? (
            <div
              ref={sheetRef}
              id="umair-receipt-sheet"
              className="mx-auto w-[302px] bg-white text-[#111827] p-4 border border-[#d1d5db] font-mono text-[11px] space-y-2.5"
            >
              <div className="text-center border-b border-dashed border-[#6b7280] pb-2">
                <img
                  src="/brand/umair-autos-logo.png"
                  alt="Umair Autos"
                  width={180}
                  height={26}
                  className="h-7 w-auto mx-auto object-contain mb-1"
                />
                <div className="font-bold text-[12px] text-[#181b20]">
                  UMAIR AUTOS &middot; KARACHI
                </div>
                <div className="text-[9.5px] text-[#4b5563]">
                  Madina Plaza, Shop # G-11, M.A. Jinnah Rd
                </div>
                <div className="text-[9.5px] text-[#4b5563]">0333-3018956 &middot; 0334-3978359</div>
              </div>

              <div className="space-y-0.5 text-[10.5px] border-b border-dashed border-[#6b7280] pb-2">
                <div className="flex justify-between">
                  <span>Bill #:</span>
                  <strong>{invoice.id}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Date:</span>
                  <span>{invoice.date}</span>
                </div>
                <div className="flex justify-between">
                  <span>Party:</span>
                  <strong className="truncate max-w-[165px]">{invoice.customerName}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Mode:</span>
                  <span>{invoice.paymentMethod}</span>
                </div>
              </div>

              <div className="space-y-1.5 border-b border-dashed border-[#6b7280] pb-2">
                {invoice.lines.map((line, i) => (
                  <div key={`${line.productId}-${i}`} className="space-y-0.5">
                    <div className="font-bold text-[#111827]">
                      {i + 1}. {line.brand} {line.productName}
                    </div>
                    <div className="flex justify-between text-[10px] text-[#374151] tabular-nums">
                      <span>
                        {line.unitMode === 'kg'
                          ? `${line.qty}pc (${line.weightKg}kg) x ${line.sellRate}`
                          : `${line.qty}pc x ${line.sellRate}`}
                      </span>
                      <strong>Rs {line.lineTotal.toLocaleString()}</strong>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1 text-[11px] tabular-nums">
                <div className="flex justify-between">
                  <span>TOTAL PIECES</span>
                  <strong>{totalPieces} pcs</strong>
                </div>
                <div className="flex justify-between font-bold text-[12.5px]">
                  <span>GRAND TOTAL</span>
                  <span>Rs {invoice.subtotal.toLocaleString()}</span>
                </div>
                {netLedgerDue !== undefined && (
                  <div className="flex justify-between font-bold text-[#c62828]">
                    <span>Balance Due:</span>
                    <span>Rs {netLedgerDue.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>PAYMENT MODE</span>
                  <span>{invoice.paymentMethod}</span>
                </div>
                {invoice.comment && (
                  <div className="pt-1 text-[10px] border-t border-dashed border-[#6b7280]">
                    <strong>Note:</strong> {invoice.comment}
                  </div>
                )}
              </div>

              <div className="flex flex-col items-center pt-2 border-t border-dashed border-[#6b7280]">
                <QRCodeSVG value={verifyUrl} size={62} level="M" />
                <div className="text-[9px] text-[#6b7280] mt-1 text-center">
                  Madina Plaza, Shop # G-11, M.A. Jinnah Rd, Near Saeed Manzil, Karachi
                </div>
              </div>
            </div>
          ) : (
            <div ref={sheetRef} id="umair-receipt-sheet" className="space-y-4">
              {chunks.map((chunk, pageIndex) => {
                const isLastPage = pageIndex === chunks.length - 1;
                const totalPages = chunks.length;
                const serialOffset = getSerialOffset(pageIndex);

                return (
                  <div
                    key={pageIndex}
                    className="receipt-page relative bg-white text-[#181b20] p-5 sm:p-7 border border-[#d4d4d8] shadow-sm flex flex-col overflow-hidden"
                  >
                    {/* Subtle Centered Watermark */}
                    <div className="absolute inset-0 flex items-center justify-center opacity-[0.035] pointer-events-none select-none z-0">
                      <img
                        src="/brand/umair-autos-logo.png"
                        alt=""
                        aria-hidden="true"
                        className="w-80 object-contain -rotate-12 grayscale"
                      />
                    </div>

                    <div className="relative z-10 flex-1 flex flex-col">
                      {/* 3-Column Top Bar */}
                      <div className="grid grid-cols-3 items-center gap-2 pb-2.5 border-b-2 border-[#181b20]">
                        <div className="flex flex-col items-start">
                          <InvoiceBarcodeSvg code={invoice.id} />
                          <span className="text-[10px] font-mono font-bold tracking-widest text-[#3b4250] mt-0.5">
                            {invoice.id}
                          </span>
                        </div>

                        <div className="flex justify-center">
                          <img
                            src="/brand/umair-autos-logo.png"
                            alt="Umair Autos — Wholesale Radiator Dealer"
                            width={240}
                            height={35}
                            className="h-9 sm:h-10 w-auto object-contain"
                          />
                        </div>

                        <div className="flex flex-col items-end">
                          <span className="text-[7px] font-bold tracking-[0.18em] text-[#181b20] uppercase mb-0.5">
                            Scan to Verify
                          </span>
                          <QRCodeSVG value={verifyUrl} size={46} level="M" />
                        </div>
                      </div>

                      {/* Invoice Title Band */}
                      <div className="text-center py-2 border-b-2 border-[#b8892d]">
                        <div className="text-[10.5px] font-bold text-[#181b20] flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5">
                          <span className="inline-flex items-center gap-1">
                            <ReceiptIcon size={12} weight="bold" className="text-[#9a6d16]" />
                            SALES INVOICE / BILL
                          </span>
                          <span>&bull;</span>
                          <span>S.M. Waleed: 0333-3018956 / 0316-2586848</span>
                          <span>&bull;</span>
                          <span>M. Umair: 0334-3978359</span>
                        </div>
                      </div>

                      {/* 2-Column Bordered Details Grid (Internal Godam & Khata excluded) */}
                      <div className="border-b-2 border-[#181b20] py-2 mb-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-[11px]">
                        <div className="flex gap-2">
                          <span className="font-bold text-[#181b20] uppercase">CUSTOMER:</span>
                          <span className="font-semibold text-[#212121]">{invoice.customerName}</span>
                        </div>
                        <div className="flex gap-2">
                          <span className="font-bold text-[#181b20] uppercase">AREA / TYPE:</span>
                          <span className="text-[#3b4250]">
                            {customerCity || (invoice.isWalking ? 'Shop Counter Cash' : 'Karachi Dealer')}
                          </span>
                        </div>
                        <div className="flex gap-2">
                          <span className="font-bold text-[#181b20] uppercase">BILL #:</span>
                          <span className="font-mono font-bold text-[#212121]">{invoice.id}</span>
                        </div>
                        <div className="flex gap-2">
                          <span className="font-bold text-[#181b20] uppercase">BILL DATE:</span>
                          <span className="tabular-nums text-[#3b4250]">{invoice.date}</span>
                        </div>
                        <div className="flex gap-2">
                          <span className="font-bold text-[#181b20] uppercase">PAYMENT MODE:</span>
                          <span className="font-semibold text-[#181b20]">{invoice.paymentMethod}</span>
                        </div>
                        <div className="flex gap-2">
                          <span className="font-bold text-[#181b20] uppercase">TOTAL ITEMS:</span>
                          <span className="font-semibold text-[#212121] tabular-nums">
                            {invoice.lines.reduce((s, l) => s + l.qty, 0)} pcs
                          </span>
                        </div>
                      </div>

                      {/* Items Table (Godam column intentionally excluded on printed copy) */}
                      <div className="overflow-x-auto flex-1">
                        <table className="w-full text-left border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-[#faf4e6] border-y-2 border-[#181b20] text-[#181b20] font-bold">
                              <th className="py-1.5 px-1.5 border-x border-[#d4c49e] text-center w-9">
                                S.No
                              </th>
                              <th className="py-1.5 px-1.5 border-x border-[#d4c49e]">
                                Product Name &amp; Size
                              </th>
                              <th className="py-1.5 px-1.5 border-x border-[#d4c49e] text-center w-24">
                                Qty / Wt
                              </th>
                              <th className="py-1.5 px-1.5 border-x border-[#d4c49e] text-right w-22">
                                Rate
                              </th>
                              <th className="py-1.5 px-1.5 border-x border-[#d4c49e] text-right w-26">
                                Amount
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {chunk.map((line, idx) => (
                              <tr key={`${line.productId}-${line.godam}-${idx}`} className="border-b border-[#e0e0e0]">
                                <td className="py-1.5 px-1.5 border-x border-[#e0e0e0] text-center font-bold tabular-nums text-[#616161]">
                                  {serialOffset + idx + 1}
                                </td>
                                <td className="py-1.5 px-1.5 border-x border-[#e0e0e0]">
                                  <span className="font-bold text-[#212121]">
                                    {line.brand} · {line.productName}
                                  </span>{' '}
                                  <span className="text-[10px] text-[#616161]">({line.size})</span>
                                </td>
                                <td className="py-1.5 px-1.5 border-x border-[#e0e0e0] text-center font-semibold tabular-nums">
                                  {line.unitMode === 'kg'
                                    ? `${line.qty} pc (${line.weightKg} kg)`
                                    : `${line.qty} pc`}
                                </td>
                                <td className="py-1.5 px-1.5 border-x border-[#e0e0e0] text-right tabular-nums">
                                  Rs {line.sellRate.toLocaleString()}/{line.unitMode}
                                </td>
                                <td className="py-1.5 px-1.5 border-x border-[#e0e0e0] text-right font-bold text-[#212121] tabular-nums">
                                  Rs {line.lineTotal.toLocaleString()}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>

                        {/* Clean Bill Total & Amount in Words (No Khata Balance Printed) */}
                        {isLastPage && (
                          <div className="mt-3 pt-2.5 border-t-2 border-[#0f2a4d] flex flex-col items-end space-y-1">
                            <div className="flex items-center justify-between w-64 text-[13.5px] font-bold">
                              <span className="text-[#0f2a4d] uppercase">GRAND TOTAL</span>
                              <span className="font-mono text-[#212121] tabular-nums">
                                Rs {invoice.subtotal.toLocaleString()}
                              </span>
                            </div>
                            {netLedgerDue !== undefined && (
                              <div className="flex items-center justify-between w-64 text-[12px] font-bold text-[#c62828]">
                                <span>Balance Due:</span>
                                <span className="font-mono tabular-nums">
                                  Rs {netLedgerDue.toLocaleString()}
                                </span>
                              </div>
                            )}
                            <div className="text-[9.5px] font-semibold italic text-[#616161] uppercase">
                              Amount in Words: {amountToWordsPkr(invoice.subtotal)}
                            </div>
                            {invoice.comment && (
                              <div className="w-full mt-2 p-2 rounded bg-[#f9fafb] border border-[#e5e7eb] text-[10.5px] text-[#374151] text-left">
                                <strong className="text-[#0f2a4d]">Note:</strong> {invoice.comment}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Signatures + Company Address Moved to Footer */}
                      <div className="mt-6 pt-3 space-y-3 border-t border-[#e0e0e0]">
                        <div className="flex items-end justify-between gap-4">
                          {isLastPage ? (
                            <div className="flex items-end gap-6">
                              <div className="w-40 text-center border-t-2 border-[#0f2a4d] pt-1">
                                <span className="text-[9px] font-bold text-[#0f2a4d] uppercase tracking-wider">
                                  Receiver Sign
                                </span>
                              </div>
                              <div className="w-40 text-center border-t-2 border-[#0f2a4d] pt-1">
                                <span className="text-[9px] font-bold text-[#0f2a4d] uppercase tracking-wider">
                                  Authorized Sign
                                </span>
                              </div>
                            </div>
                          ) : (
                            <span className="text-[9.5px] font-semibold text-[#616161]">
                              Continued on next page...
                            </span>
                          )}
                          <div className="text-right text-[9.5px] font-bold uppercase tracking-widest text-[#616161]">
                            PAGE {pageIndex + 1} OF {totalPages}
                          </div>
                        </div>

                        <div className="pt-2 border-t border-[#e5e7eb] text-center text-[9.5px] font-semibold text-[#616161]">
                          Madina Plaza, Shop # G-11, M.A. Jinnah Road, Near Saeed Manzil, Karachi &middot; Email: sheikh_umair1993@hotmail.com
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
