import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  DownloadSimple,
  FloppyDisk,
  ImageSquare,
  Package,
  Printer,
  Receipt as ReceiptIcon,
  ShareNetwork,
  WhatsappLogo,
  X,
} from '@phosphor-icons/react';
import type { Invoice } from '../schemas/erpSchemas';
import {
  buildWhatsAppUrl,
  generateInvoiceWhatsAppText,
} from '../utils/whatsapp';
import { shareFileWithFallback } from '../utils/shareDocument';
import { useErpStore } from '../store/useErpStore';
import { amountToWordsPkr } from '../utils/currency';
import { saveInvoiceBackupBundle } from '../utils/autoBackup';
import { isEditableTarget } from '../utils/keyboard';
import { printInvoiceToLanPrinter } from '../utils/thermalPrint';
import { isTauriDesktop } from '../utils/updater';
import { fmtNum } from '../utils/format';

interface ReceiptModalProps {
  invoice: Invoice | null;
  customerPhone?: string;
  customerCity?: string;
  previousLedgerBalance?: number;
  netLedgerDue?: number;
  initialLayout?: 'a4' | 'parchi';
  autoPrint?: boolean;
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
  customerCity,
  netLedgerDue,
  initialLayout = 'a4',
  autoPrint = false,
  onClose,
  onShowToast,
}) => {
  const warehouses = useErpStore((s) => s.warehouses);
  const shopSettings = useErpStore((s) => s.shopSettings);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [sharingImage, setSharingImage] = useState(false);
  const [lanPrinting, setLanPrinting] = useState(false);
  const [layoutOverride, setLayoutOverride] = useState<{
    key: string;
    mode: 'a4' | 'parchi';
  } | null>(null);
  const modalKey = `${invoice?.id ?? ''}:${initialLayout}`;
  const layoutMode: 'a4' | 'parchi' =
    layoutOverride?.key === modalKey ? layoutOverride.mode : initialLayout;
  const setLayoutMode = useCallback(
    (updater: 'a4' | 'parchi' | ((prev: 'a4' | 'parchi') => 'a4' | 'parchi')) => {
      setLayoutOverride((cur) => {
        const prevMode = cur?.key === modalKey ? cur.mode : initialLayout;
        const nextMode = typeof updater === 'function' ? updater(prevMode) : updater;
        return { key: modalKey, mode: nextMode };
      });
    },
    [modalKey, initialLayout]
  );

  useEffect(() => {
    if (!invoice || !autoPrint) return undefined;
    const timer = window.setTimeout(() => {
      window.print();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [invoice, autoPrint]);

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

  const handleSharePdf = useCallback(async () => {
    if (!sheetRef.current || !invoice) return;
    setSharingPdf(true);
    try {
      const { exportReceiptElementToPdfBytes } = await import('../utils/exportPdf');
      const bytes = await exportReceiptElementToPdfBytes(sheetRef.current);
      const fileSlug = layoutMode === 'parchi' ? `${invoice.id}-Parchi` : invoice.id;
      const outcome = await shareFileWithFallback({
        blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
        fileName: `Umair-Autos-${fileSlug}.pdf`,
        mimeType: 'application/pdf',
        title: `Umair Autos Invoice ${invoice.id}`,
        text: generateInvoiceWhatsAppText(invoice, netLedgerDue),
      });
      if (outcome === 'shared') onShowToast(`Shared ${fileSlug}.pdf`);
      else if (outcome === 'downloaded') onShowToast('Saved PDF — attach directly in WhatsApp');
    } catch {
      onShowToast('PDF share failed — try Download PDF instead');
    } finally {
      setSharingPdf(false);
    }
  }, [invoice, layoutMode, netLedgerDue, onShowToast]);

  const handleShareImage = useCallback(async () => {
    if (!sheetRef.current || !invoice) return;
    setSharingImage(true);
    try {
      const { exportReceiptElementToPngBlob } = await import('../utils/exportPdf');
      const blob = await exportReceiptElementToPngBlob(sheetRef.current);
      const fileSlug = layoutMode === 'parchi' ? `${invoice.id}-Parchi` : invoice.id;
      const outcome = await shareFileWithFallback({
        blob,
        fileName: `Umair-Autos-${fileSlug}.png`,
        mimeType: 'image/png',
        title: `Umair Autos Invoice ${invoice.id}`,
        text: generateInvoiceWhatsAppText(invoice, netLedgerDue),
      });
      if (outcome === 'shared') onShowToast(`Shared ${fileSlug} image`);
      else if (outcome === 'copied_and_saved') {
        onShowToast('Image copied & saved — paste (Ctrl+V) in WhatsApp');
      } else if (outcome === 'downloaded') {
        onShowToast('Saved image — attach directly in WhatsApp');
      }
    } catch {
      onShowToast('Image share failed — try PDF instead');
    } finally {
      setSharingImage(false);
    }
  }, [invoice, layoutMode, netLedgerDue, onShowToast]);

  const handlePrintGodownParchi = useCallback(() => {
    if (!invoice) return;
    if (layoutMode === 'parchi') {
      window.print();
      return;
    }
    setLayoutMode('parchi');
    window.setTimeout(() => {
      window.print();
    }, 180);
  }, [invoice, layoutMode, setLayoutMode]);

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
        setLayoutMode((m) => (m === 'a4' ? 'parchi' : 'a4'));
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
  }, [invoice, onClose, handleDownloadPdf, setLayoutMode]);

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
  const whatsappUrl = buildWhatsAppUrl(generateInvoiceWhatsAppText(invoice, netLedgerDue));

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
                onClick={() => setLayoutMode('parchi')}
                title="80mm Loader Picking Slip (Shortcut: T)"
                className={`px-2.5 py-0.5 rounded-full font-semibold cursor-pointer ${
                  layoutMode === 'parchi'
                    ? 'bg-[var(--brand-navy)] text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Godown Parchi (80mm){' '}
                <span className="opacity-65 text-[9.5px] hidden sm:inline">[T]</span>
              </button>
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
          <button
            type="button"
            onClick={handleSharePdf}
            disabled={sharingPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press disabled:opacity-60"
          >
            <ShareNetwork size={13} weight="bold" />
            <span>{sharingPdf ? 'Sharing...' : 'Share PDF'}</span>
          </button>
          <button
            type="button"
            onClick={handleShareImage}
            disabled={sharingImage}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press disabled:opacity-60"
          >
            <ImageSquare size={13} weight="bold" />
            <span>{sharingImage ? 'Capturing...' : 'Share Image'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrintGodownParchi}
            title="Switch to 80mm thermal Godown Parchi and print (zero prices)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press"
          >
            <Package size={13} />
            <span>Print Godown Parchi (80mm)</span>
          </button>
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
          {isTauriDesktop() && (
            <button
              type="button"
              disabled={lanPrinting}
              onClick={async () => {
                setLanPrinting(true);
                const res = await printInvoiceToLanPrinter(invoice, shopSettings);
                setLanPrinting(false);
                onShowToast(res.ok ? res.message : res.error);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press disabled:opacity-60"
            >
              <Printer size={13} />
              <span>{lanPrinting ? 'Printing...' : '80mm LAN Print'}</span>
            </button>
          )}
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
            <div
              ref={sheetRef}
              id="umair-receipt-sheet"
              data-layout="parchi"
              className="mx-auto w-[310px] bg-white text-[#111827] p-4 border border-[#d1d5db] shadow-xs text-[11px] space-y-2.5"
            >
              <div className="text-center border-b-2 border-[#0f2a4d] pb-2 space-y-1">
                <img
                  src="/brand/umair-autos-logo.png"
                  alt="Umair Autos"
                  width={175}
                  height={26}
                  className="h-6 w-auto mx-auto object-contain"
                />
                <div className="font-extrabold text-[11.5px] tracking-wide text-[#0f2a4d] uppercase">
                  Godown Parchi · Picking Slip
                </div>
                <div className="text-[9px] font-semibold text-[#6b7280] uppercase">
                  80mm Dispatch Copy · Zero Prices
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1 text-[10px] bg-[#f9fafb] border border-[#e5e7eb] rounded p-2">
                <div>
                  <span className="text-[#6b7280]">Bill #:</span> <strong>{invoice.id}</strong>
                </div>
                <div className="text-right tabular-nums">
                  <span className="text-[#6b7280]">Date:</span> <strong>{invoice.date}</strong>
                </div>
                <div className="col-span-2 truncate">
                  <span className="text-[#6b7280]">Party:</span>{' '}
                  <strong>{invoice.customerName}</strong>
                </div>
                <div className="col-span-2 flex justify-between border-t border-dashed border-[#d1d5db] pt-1 mt-0.5">
                  <span className="text-[#6b7280]">Total Pieces:</span>
                  <strong className="text-[#0f2a4d]">{totalPieces} pcs</strong>
                </div>
              </div>

              <table className="w-full text-left border-collapse text-[10px]">
                <thead>
                  <tr className="border-y border-[#0f2a4d] bg-[#f3f4f6] text-[#0f2a4d] font-bold">
                    <th className="py-1 px-1">Godown</th>
                    <th className="py-1 px-1">Item &amp; Size</th>
                    <th className="py-1 px-1 text-right">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dashed divide-[#d1d5db]">
                  {invoice.lines.map((line, i) => {
                    const wh = warehouses.find((w) => w.id === line.godam);
                    return (
                      <tr key={`${line.productId}-${line.godam}-${i}`}>
                        <td className="py-1.5 px-1 font-bold text-[#0f2a4d] align-top whitespace-nowrap">
                          {line.godam}
                          {wh ? <div className="text-[8.5px] font-normal text-[#6b7280]">{wh.name}</div> : null}
                        </td>
                        <td className="py-1.5 px-1 align-top">
                          <div className="font-semibold text-[#111827]">
                            {i + 1}. {line.brand} {line.productName}
                          </div>
                          <div className="text-[9px] text-[#6b7280]">{line.size}</div>
                        </td>
                        <td className="py-1.5 px-1 text-right font-bold tabular-nums align-top whitespace-nowrap">
                          {line.unitMode === 'kg'
                            ? `${line.qty}pc (${line.weightKg}kg)`
                            : `${line.qty} pc`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {invoice.comment && (
                <div className="text-[9.5px] border-t border-dashed border-[#6b7280] pt-1.5">
                  <strong>Note:</strong> {invoice.comment}
                </div>
              )}

              <div className="flex justify-between pt-3 border-t border-[#d1d5db] text-[9px] text-[#4b5563]">
                <span>Pulled: ___________</span>
                <span>Checked: ___________</span>
              </div>
            </div>
          ) : (
            <div ref={sheetRef} id="umair-receipt-sheet" data-layout="a4" className="space-y-4">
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
                                  Rs {fmtNum(line.sellRate)}/{line.unitMode}
                                </td>
                                <td className="py-1.5 px-1.5 border-x border-[#e0e0e0] text-right font-bold text-[#212121] tabular-nums">
                                  Rs {fmtNum(line.lineTotal)}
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
                                Rs {fmtNum(invoice.subtotal)}
                              </span>
                            </div>
                            {netLedgerDue !== undefined && (
                              <div className="flex items-center justify-between w-64 text-[12px] font-bold text-[#c62828]">
                                <span>Balance Due:</span>
                                <span className="font-mono tabular-nums">
                                  Rs {fmtNum(netLedgerDue)}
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
