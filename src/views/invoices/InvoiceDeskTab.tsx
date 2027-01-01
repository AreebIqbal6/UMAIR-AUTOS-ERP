import React, { useState } from 'react';
import {
  ArrowUUpLeft,
  CurrencyDollar,
  Eye,
  EyeSlash,
  FilePdf,
  ImageSquare,
  MagnifyingGlass,
  Package,
  ShareNetwork,
  WhatsappLogo,
  X,
} from '@phosphor-icons/react';
import type { Customer, GodamId, Invoice, Warehouse } from '../../schemas/erpSchemas';
import type { InvoiceAgingDetail } from '../../engine/analytics';
import {
  buildWhatsAppUrl,
  generateInvoiceWhatsAppText,
} from '../../utils/whatsapp';
import { shareFileWithFallback } from '../../utils/shareDocument';
import { AmountInWordsHint } from '../../components/AmountInWordsHint';
import { DatePickerInput } from '../../components/DatePickerInput';
import { addDaysToIso, getKarachiTodayIso } from '../../utils/date';

export type DeskFilter = 'all' | 'overdue' | 'paid';

interface InvoiceDeskTabProps {
  warehouses: Warehouse[];
  showProfitAllowed: boolean;
  filteredDeskInvoices: Invoice[];
  deskFilter: DeskFilter;
  onChangeDeskFilter: (f: DeskFilter) => void;
  deskSearch: string;
  onChangeDeskSearch: (val: string) => void;
  deskDateFrom: string;
  deskDateTo: string;
  onChangeDeskDateFrom: (d: string) => void;
  onChangeDeskDateTo: (d: string) => void;
  deskSearchRef: React.RefObject<HTMLInputElement | null>;
  selectedInvoice: Invoice | null;
  onSelectInvoiceId: (id: string) => void;
  onCloseInvoice: () => void;
  invoiceStatuses: Record<string, InvoiceAgingDetail>;
  selectedStatusMeta?: InvoiceAgingDetail;
  selectedCustomerObj?: Customer;
  payingInvoiceId: string | null;
  onStartPay: (inv: Invoice) => void;
  onCancelPay: () => void;
  quickPayAmount: string;
  onChangeQuickPayAmount: (val: string) => void;
  quickPayMethod: 'Cash' | 'Bank';
  onChangeQuickPayMethod: (m: 'Cash' | 'Bank') => void;
  onQuickSettle: (e: React.FormEvent) => void;
  onProcessReturn?: (input: {
    invoiceId?: string;
    customerId?: string;
    productId: string;
    godam: GodamId;
    qty: number;
    returnUnitAmount: number;
    refundMethod?: 'Ledger' | 'Cash' | 'Bank';
    reason: string;
    isLeak: boolean;
  }) => { ok: boolean; message?: string; error?: string };
  onPostDraft?: (invoiceId: string) => { ok: boolean; message?: string; error?: string };
  onVoidInvoice?: (invoiceId: string, reason: string) => { ok: boolean; message?: string; error?: string };
  onOpenReceipt: (inv: Invoice) => void;
  onPrintGodownParchi: (inv: Invoice) => void;
  onShowToast: (msg: string) => void;
}

export const InvoiceDeskTab: React.FC<InvoiceDeskTabProps> = ({
  warehouses,
  showProfitAllowed,
  filteredDeskInvoices,
  deskFilter,
  onChangeDeskFilter,
  deskSearch,
  onChangeDeskSearch,
  deskDateFrom,
  deskDateTo,
  onChangeDeskDateFrom,
  onChangeDeskDateTo,
  deskSearchRef,
  selectedInvoice,
  onSelectInvoiceId,
  onCloseInvoice,
  invoiceStatuses,
  selectedStatusMeta,
  selectedCustomerObj,
  payingInvoiceId,
  onStartPay,
  onCancelPay,
  quickPayAmount,
  onChangeQuickPayAmount,
  quickPayMethod,
  onChangeQuickPayMethod,
  onQuickSettle,
  onProcessReturn,
  onPostDraft,
  onVoidInvoice,
  onOpenReceipt,
  onPrintGodownParchi,
  onShowToast,
}) => {
  // Cost & profit masked by default for counter screen privacy
  const [revealProfit, setRevealProfit] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [sharingImage, setSharingImage] = useState(false);
  const canShowProfit = showProfitAllowed && revealProfit;

  const handleDeskSharePdf = async (inv: Invoice) => {
    setSharingPdf(true);
    try {
      const { buildInvoicePdfBytes, loadUmairLogoDataUrl } = await import('../../utils/exportPdf');
      const logo = await loadUmairLogoDataUrl();
      const bytes = buildInvoicePdfBytes(inv, selectedStatusMeta?.balanceDue, logo);
      const outcome = await shareFileWithFallback({
        blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
        fileName: `Umair-Autos-${inv.id}.pdf`,
        mimeType: 'application/pdf',
        title: `Umair Autos Invoice ${inv.id}`,
        text: generateInvoiceWhatsAppText(inv, selectedStatusMeta?.balanceDue),
      });
      if (outcome === 'shared') onShowToast(`Shared ${inv.id}.pdf`);
      else if (outcome === 'downloaded') onShowToast('Saved PDF — attach directly in WhatsApp');
    } catch {
      onShowToast('PDF share failed — open Receipt / PDF instead');
    } finally {
      setSharingPdf(false);
    }
  };

  const handleDeskShareImage = async (inv: Invoice) => {
    setSharingImage(true);
    try {
      const { buildInvoiceImageBlob } = await import('../../utils/exportPdf');
      const blob = await buildInvoiceImageBlob(inv, selectedStatusMeta?.balanceDue);
      const outcome = await shareFileWithFallback({
        blob,
        fileName: `Umair-Autos-${inv.id}.png`,
        mimeType: 'image/png',
        title: `Umair Autos Invoice ${inv.id}`,
        text: generateInvoiceWhatsAppText(inv, selectedStatusMeta?.balanceDue),
      });
      if (outcome === 'shared') onShowToast(`Shared ${inv.id} image`);
      else if (outcome === 'copied_and_saved') {
        onShowToast('Image copied & saved — paste (Ctrl+V) in WhatsApp');
      } else if (outcome === 'downloaded') {
        onShowToast('Saved image — attach directly in WhatsApp');
      }
    } catch {
      onShowToast('Image share failed — open Receipt / PDF instead');
    } finally {
      setSharingImage(false);
    }
  };

  // Return / Leak claim form state
  const [returningInvoiceId, setReturningInvoiceId] = useState<string | null>(null);
  const [retProductId, setRetProductId] = useState('');
  const [retGodam, setRetGodam] = useState<GodamId>(warehouses[0]?.id ?? '1FA');
  const [retQty, setRetQty] = useState('');
  const [retUnitAmount, setRetUnitAmount] = useState('');
  const [retRefundMethod, setRetRefundMethod] = useState<'Ledger' | 'Cash' | 'Bank'>('Ledger');
  const [retIsLeak, setRetIsLeak] = useState(true);
  const [retReason, setRetReason] = useState('');

  // Inline Void Bill confirmation state (replaces native window.prompt)
  const [voidingInvoiceId, setVoidingInvoiceId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const todayIso = getKarachiTodayIso();
  const yesterdayIso = addDaysToIso(todayIso, -1);
  const totalFilteredPcs = filteredDeskInvoices.reduce(
    (sum, inv) => sum + inv.lines.reduce((ls, l) => ls + l.qty, 0),
    0
  );

  const totalPieces = selectedInvoice
    ? selectedInvoice.lines.reduce((s, l) => s + l.qty, 0)
    : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Left Queue */}
      <section className="lg:col-span-5 cadra-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13.5px] font-bold text-[var(--text-primary)]">
            Bills ({filteredDeskInvoices.length})
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'overdue', label: 'Unpaid' },
                { id: 'paid', label: 'Paid' },
              ] as { id: DeskFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onChangeDeskFilter(f.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                  deskFilter === f.id
                    ? 'bg-[var(--bg-active-pill)] text-[var(--text-active-pill)]'
                    : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
          <MagnifyingGlass size={14} className="text-[var(--text-muted)] shrink-0" />
          <input
            ref={deskSearchRef}
            type="text"
            value={deskSearch}
            onChange={(e) => onChangeDeskSearch(e.target.value)}
            placeholder="Search INV #, party, date (↑↓ browse · R receipt)..."
            className="w-full bg-transparent text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
          />
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[9.5px] font-mono text-[var(--text-muted)]">
            /
          </kbd>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
            <button
              type="button"
              onClick={() => {
                onChangeDeskDateFrom('');
                onChangeDeskDateTo('');
              }}
              className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                !deskDateFrom && !deskDateTo
                  ? 'bg-[var(--brand-navy)] text-white'
                  : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              All Dates
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeDeskDateFrom(todayIso);
                onChangeDeskDateTo(todayIso);
              }}
              className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                deskDateFrom === todayIso && deskDateTo === todayIso
                  ? 'bg-[var(--brand-navy)] text-white'
                  : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeDeskDateFrom(yesterdayIso);
                onChangeDeskDateTo(yesterdayIso);
              }}
              className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                deskDateFrom === yesterdayIso && deskDateTo === yesterdayIso
                  ? 'bg-[var(--brand-navy)] text-white'
                  : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              Yesterday
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <DatePickerInput
              value={deskDateFrom}
              onChange={onChangeDeskDateFrom}
              placeholder="From YYYY-MM-DD"
              allowClear
              ariaLabel="Filter invoices from date"
            />
            <DatePickerInput
              value={deskDateTo}
              onChange={onChangeDeskDateTo}
              placeholder="To YYYY-MM-DD"
              allowClear
              ariaLabel="Filter invoices to date"
            />
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span className="font-semibold text-[var(--text-primary)]">
              {filteredDeskInvoices.length} Bills · {totalFilteredPcs} pcs
            </span>
          </div>
        </div>

        <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-1">
          {filteredDeskInvoices.map((inv) => {
            const st = invoiceStatuses[inv.id];
            const isSelected = selectedInvoice?.id === inv.id;
            const badgeCls =
              st?.status === 'paid'
                ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                : st?.status === 'overdue'
                  ? 'bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)]'
                  : 'bg-[var(--accent-amber)]/15 text-[var(--accent-amber)]';
            const pcs = inv.lines.reduce((s, l) => s + l.qty, 0);
            return (
              <button
                key={inv.id}
                type="button"
                onClick={() => onSelectInvoiceId(inv.id)}
                className={`w-full text-left p-3 rounded-2xl border transition-colors cursor-pointer flex items-center justify-between gap-2.5 ${
                  isSelected
                    ? 'bg-[var(--brand-navy)] text-white border-[var(--brand-navy)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-full text-[10.5px] font-bold flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-white/15 text-white'
                        : 'bg-[var(--bg-surface)] text-[var(--brand-navy)] border border-[var(--border-subtle)]'
                    }`}
                  >
                    {inv.customerName.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12.5px] font-bold truncate">{inv.id}</span>
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[9.5px] font-bold capitalize ${
                          isSelected ? 'bg-white/20 text-white' : badgeCls
                        }`}
                      >
                        {st?.status ?? 'paid'}
                      </span>
                    </div>
                    <div
                      className={`text-[11px] truncate ${
                        isSelected ? 'text-slate-300' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {inv.customerName} · {inv.date} · {pcs} pcs
                    </div>
                  </div>
                </div>

                <div className="text-right tabular-nums shrink-0">
                  <div className="text-[13px] font-bold">Rs {inv.subtotal.toLocaleString()}</div>
                  <div
                    className={`text-[10.5px] ${
                      isSelected ? 'text-slate-300' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {st && st.balanceDue > 0
                      ? `Due Rs ${st.balanceDue.toLocaleString()}`
                      : inv.paymentMethod}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Right Live Detail Sheet (no Order Status stepper) */}
      <section className="lg:col-span-7 cadra-card p-5 space-y-5">
        {!selectedInvoice ? (
          <div className="py-20 text-center space-y-1.5">
            <div className="text-[14px] font-bold text-[var(--text-primary)]">
              Selected invoice will show here
            </div>
            <p className="text-[12px] text-[var(--text-muted)] m-0">
              Click any bill from the left list to inspect details, record payment, or print.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/brand/umair-autos-mark-192.png"
                  alt="Umair Autos"
                  width={36}
                  height={36}
                  className="w-9 h-9 rounded-xl object-contain bg-[var(--bg-surface-subtle)] p-1 border border-[var(--border-subtle)]"
                />
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
                      {selectedInvoice.customerName}
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                        selectedInvoice.status === 'void'
                          ? 'bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] uppercase'
                          : selectedStatusMeta?.status === 'paid'
                            ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] capitalize'
                            : selectedStatusMeta?.status === 'overdue'
                              ? 'bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)] capitalize'
                              : 'bg-[var(--accent-amber)]/15 text-[var(--accent-amber)] capitalize'
                      }`}
                    >
                      {selectedInvoice.status === 'void'
                        ? 'VOID'
                        : (selectedStatusMeta?.status ?? 'paid')}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)]">
                    {selectedCustomerObj?.city ?? 'Karachi'} · {selectedInvoice.paymentMethod} billing
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {showProfitAllowed && (
                  <button
                    type="button"
                    onClick={() => setRevealProfit((v) => !v)}
                    aria-label={canShowProfit ? 'Hide cost and profit' : 'Show cost and profit'}
                    title={canShowProfit ? 'Hide Cost & Profit' : 'Reveal Cost & Profit'}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {canShowProfit ? <EyeSlash size={13} /> : <Eye size={13} />}
                    <span>{canShowProfit ? 'Hide Profit' : 'Show Profit'}</span>
                  </button>
                )}
                <div className="text-right">
                  <div className="text-[16px] font-bold text-[var(--text-primary)] tabular-nums">
                    {selectedInvoice.id}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {selectedInvoice.date} · {totalPieces} pcs
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onCloseInvoice}
                  title="Close invoice preview"
                  aria-label="Close invoice preview"
                  className="w-8 h-8 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X size={15} weight="bold" />
                </button>
              </div>
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11.5px] p-3.5 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
                  Bill To
                </div>
                <div className="font-bold text-[var(--text-primary)] mt-0.5 truncate">
                  {selectedInvoice.customerName}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
                  Godowns
                </div>
                <div className="font-bold text-[var(--text-primary)] mt-0.5">
                  {[...new Set(selectedInvoice.lines.map((l) => l.godam))].join(', ')}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
                  Total Pieces
                </div>
                <div className="font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
                  {totalPieces} pcs
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
                  Net Due
                </div>
                <div className="font-bold text-[var(--brand-crimson)] tabular-nums mt-0.5">
                  Rs {(selectedStatusMeta?.balanceDue ?? 0).toLocaleString()}
                </div>
              </div>
            </div>

            {/* Line Items Table */}
            <div className="overflow-x-auto -mx-1 px-1">
              <table className="w-full min-w-[480px] text-left border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-2 pr-2 font-semibold">Item &amp; Spec</th>
                    <th className="py-2 px-2 font-semibold whitespace-nowrap">Godown</th>
                    <th className="py-2 px-2 font-semibold text-right whitespace-nowrap">Qty / Wt</th>
                    <th className="py-2 px-2 font-semibold text-right whitespace-nowrap">Rate</th>
                    <th className="py-2 pl-2 font-semibold text-right whitespace-nowrap">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                  {selectedInvoice.lines.map((l, i) => (
                    <tr key={`${l.productId}-${l.godam}-${i}`}>
                      <td className="py-2.5 pr-2">
                        <div className="font-semibold text-[var(--text-primary)]">
                          {l.brand} · {l.productName}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          Size {l.size}
                          {canShowProfit && ` · Cost Rs ${(l.avgCostSnapshot ?? 0).toLocaleString()}`}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px] font-bold">
                          {l.godam}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-right whitespace-nowrap">
                        {l.qty} pcs {l.unitMode === 'kg' ? `(${l.weightKg} kg)` : ''}
                      </td>
                      <td className="py-2.5 px-2 text-right whitespace-nowrap">
                        Rs {l.sellRate.toLocaleString()}/{l.unitMode}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-bold text-[var(--text-primary)] whitespace-nowrap">
                        Rs {l.lineTotal.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals (Cost & Profit hidden by Eye toggle) */}
            <div className="flex flex-col items-end space-y-1 text-[12.5px] tabular-nums pt-2 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between w-64 text-[var(--text-muted)]">
                <span>Total Pieces</span>
                <span className="font-semibold text-[var(--text-primary)]">{totalPieces} pcs</span>
              </div>
              <div className="flex items-center justify-between w-64 text-[var(--text-muted)]">
                <span>Bill Subtotal</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  Rs {selectedInvoice.subtotal.toLocaleString()}
                </span>
              </div>
              {canShowProfit && (
                <div className="flex items-center justify-between w-64 text-[var(--accent-emerald)]">
                  <span>Gross Trading Profit</span>
                  <span className="font-semibold">
                    +Rs {(selectedInvoice.totalProfit ?? 0).toLocaleString()}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between w-64 pt-1 border-t border-[var(--border-subtle)] text-[14px] font-bold text-[var(--text-primary)]">
                <span>Balance due</span>
                <span className="text-[var(--brand-crimson)]">
                  Rs {(selectedStatusMeta?.balanceDue ?? 0).toLocaleString()}
                </span>
              </div>
            </div>

            {selectedInvoice.comment && (
              <div className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)]">Invoice Note: </strong>
                {selectedInvoice.comment}
              </div>
            )}

            {/* Quick Settle Form */}
            {payingInvoiceId === selectedInvoice.id && (
              <form
                onSubmit={onQuickSettle}
                className="p-3.5 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-strong)] flex flex-wrap items-center gap-2.5 text-[12px]"
              >
                <div className="flex-1 min-w-[140px]">
                  <input
                    autoFocus
                    type="number"
                    min={1}
                    max={selectedStatusMeta?.balanceDue || undefined}
                    required
                    value={quickPayAmount}
                    onChange={(e) => onChangeQuickPayAmount(e.target.value)}
                    placeholder="Amount received (Rs)"
                    className="w-full px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] tabular-nums"
                  />
                  <AmountInWordsHint value={quickPayAmount} />
                </div>
                <select
                  value={quickPayMethod}
                  onChange={(e) => onChangeQuickPayMethod(e.target.value as 'Cash' | 'Bank')}
                  className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                >
                  <option value="Cash">Cash Drawer</option>
                  <option value="Bank">Bank Transfer</option>
                </select>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white font-semibold cursor-pointer btn-press"
                >
                  Post Installment
                </button>
                <button
                  type="button"
                  onClick={onCancelPay}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-muted)] cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            )}

            {/* Return / Leak Wapsi Drawer with Price Cross-Check */}
            {returningInvoiceId === selectedInvoice.id && onProcessReturn && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const pid = retProductId || selectedInvoice.lines[0]?.productId;
                  if (!pid) return;
                  const res = onProcessReturn({
                    invoiceId: selectedInvoice.id,
                    productId: pid,
                    godam: retGodam,
                    qty: Math.max(1, Number(retQty) || 1),
                    returnUnitAmount: Number(retUnitAmount) || 0,
                    refundMethod: retRefundMethod,
                    reason: retReason,
                    isLeak: retIsLeak,
                  });
                  if (res.ok) {
                    onShowToast(res.message ?? 'Return recorded');
                    setReturningInvoiceId(null);
                  } else {
                    onShowToast(res.error ?? 'Return failed');
                  }
                }}
                className="p-3.5 rounded-2xl bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/35 space-y-2.5 text-[12px]"
              >
                <div className="font-bold text-[var(--text-primary)]">
                  Return / Leak Claim (Wapsi) — {selectedInvoice.id}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={retProductId || selectedInvoice.lines[0]?.productId || ''}
                    onChange={(e) => {
                      const nextPid = e.target.value;
                      setRetProductId(nextPid);
                      const line = selectedInvoice.lines.find((l) => l.productId === nextPid);
                      if (line) setRetUnitAmount(String(line.sellRate));
                    }}
                    className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                  >
                    {selectedInvoice.lines.map((l, idx) => (
                      <option key={`${l.productId}-${idx}`} value={l.productId}>
                        {l.brand} · {l.productName} ({l.qty} pcs @ Rs {l.sellRate.toLocaleString()})
                      </option>
                    ))}
                  </select>
                  <select
                    value={retGodam}
                    onChange={(e) => setRetGodam(e.target.value as GodamId)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        Into {w.code}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={retQty}
                    onChange={(e) => setRetQty(e.target.value)}
                    placeholder="Qty"
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] tabular-nums"
                  />
                  <div>
                    <input
                      type="number"
                      min={1}
                      required
                      value={retUnitAmount}
                      onChange={(e) => setRetUnitAmount(e.target.value)}
                      placeholder="Return Rate (Rs)"
                      aria-label="Return unit amount"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] tabular-nums"
                    />
                    <AmountInWordsHint value={retUnitAmount} />
                  </div>
                  <select
                    value={retRefundMethod}
                    onChange={(e) => setRetRefundMethod(e.target.value as 'Ledger' | 'Cash' | 'Bank')}
                    aria-label="Return refund mode"
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                  >
                    <option value="Ledger">Minus from Khata</option>
                    <option value="Cash">Refund Cash Drawer</option>
                    <option value="Bank">Refund Bank Transfer</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5">
                    <input
                      type="checkbox"
                      checked={retIsLeak}
                      onChange={(e) => setRetIsLeak(e.target.checked)}
                    />
                    <span>Defective / Scrap</span>
                  </label>
                  <input
                    type="text"
                    value={retReason}
                    onChange={(e) => setRetReason(e.target.value)}
                    placeholder="Reason..."
                    className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReturningInvoiceId(null)}
                    className="px-3 py-1 rounded-full border border-[var(--border-subtle)] text-[11px] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3.5 py-1 rounded-full bg-[var(--brand-navy)] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Credit Khata &amp; Restock
                  </button>
                </div>
              </form>
            )}

            {/* Inline Void Bill Confirmation (replaces native window.prompt) */}
            {voidingInvoiceId === selectedInvoice.id && onVoidInvoice && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = voidReason.trim();
                  if (!clean) {
                    onShowToast('Enter a short reason before voiding this bill.');
                    return;
                  }
                  const res = onVoidInvoice(selectedInvoice.id, clean);
                  onShowToast(
                    res.ok ? (res.message ?? 'Invoice voided') : (res.error ?? 'Could not void invoice')
                  );
                  if (res.ok) {
                    setVoidingInvoiceId(null);
                    setVoidReason('');
                  }
                }}
                className="p-3.5 rounded-2xl bg-[var(--accent-coral-soft)]/50 border border-[var(--accent-coral)]/40 flex flex-wrap items-center gap-2 text-[12px]"
              >
                <span className="font-bold text-[var(--accent-coral)]">
                  Void {selectedInvoice.id}:
                </span>
                <input
                  autoFocus
                  type="text"
                  required
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Reason (stock & khata will be rolled back)..."
                  aria-label="Void bill reason"
                  className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                />
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-full bg-[var(--accent-coral)] text-white font-semibold cursor-pointer btn-press"
                >
                  Confirm Void
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVoidingInvoiceId(null);
                    setVoidReason('');
                  }}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-muted)] cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            )}

            {/* Bottom Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)] no-print">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={buildWhatsAppUrl(generateInvoiceWhatsAppText(selectedInvoice))}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[var(--brand-whatsapp)]/15 border border-[var(--brand-whatsapp)]/40 text-[11.5px] font-semibold text-[var(--accent-emerald)] hover:bg-[var(--brand-whatsapp)]/25 cursor-pointer btn-press"
                >
                  <WhatsappLogo size={14} weight="fill" />
                  <span>WhatsApp</span>
                </a>
                <button
                  type="button"
                  disabled={sharingPdf}
                  onClick={() => void handleDeskSharePdf(selectedInvoice)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold hover:opacity-90 cursor-pointer btn-press disabled:opacity-60"
                >
                  <ShareNetwork size={14} weight="bold" />
                  <span>{sharingPdf ? 'Sharing...' : 'Share PDF'}</span>
                </button>
                <button
                  type="button"
                  disabled={sharingImage}
                  onClick={() => void handleDeskShareImage(selectedInvoice)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer btn-press disabled:opacity-60"
                >
                  <ImageSquare size={14} weight="bold" />
                  <span>{sharingImage ? 'Capturing...' : 'Share Image'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPrintGodownParchi(selectedInvoice)}
                  title="Print 80mm thermal Godown Parchi (godown + qty only, zero prices)"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer btn-press"
                >
                  <Package size={14} />
                  <span>Godown Parchi (80mm)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenReceipt(selectedInvoice)}
                  title="Shortcut: R or Enter"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-strong)] text-[11.5px] font-semibold text-[var(--accent-blue)] hover:bg-[var(--bg-surface-muted)] cursor-pointer btn-press"
                >
                  <FilePdf size={14} weight="bold" />
                  <span>Receipt / PDF</span>
                  <span className="opacity-65 text-[9.5px] hidden sm:inline">[R]</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onPostDraft && selectedInvoice.status === 'draft' && (
                  <button
                    type="button"
                    onClick={() => {
                      const res = onPostDraft(selectedInvoice.id);
                      onShowToast(res.ok ? (res.message || 'Draft bill posted') : (res.error || 'Could not post draft'));
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--accent-emerald)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
                  >
                    <span>Post Draft Bill</span>
                  </button>
                )}
                {onProcessReturn && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextOpen =
                        returningInvoiceId === selectedInvoice.id ? null : selectedInvoice.id;
                      setReturningInvoiceId(nextOpen);
                      const firstLine = selectedInvoice.lines[0];
                      setRetProductId(firstLine?.productId ?? '');
                      setRetUnitAmount(firstLine ? String(firstLine.sellRate) : '');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-full border border-[var(--border-strong)] text-[11.5px] font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    <ArrowUUpLeft size={13} />
                    <span>Return / Leak</span>
                  </button>
                )}
                {onVoidInvoice && selectedInvoice.status !== 'void' && (
                  <button
                    type="button"
                    onClick={() => {
                      setVoidingInvoiceId((cur) =>
                        cur === selectedInvoice.id ? null : selectedInvoice.id
                      );
                      setVoidReason('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-full border border-[var(--accent-coral)]/40 text-[11.5px] font-semibold text-[var(--accent-coral)] hover:bg-[var(--accent-coral-soft)] cursor-pointer"
                  >
                    <span>Void Bill</span>
                  </button>
                )}
                {!selectedCustomerObj?.isWalking &&
                  selectedInvoice.status !== 'void' &&
                  (selectedStatusMeta?.balanceDue ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => onStartPay(selectedInvoice)}
                      title="Shortcut: P"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[11.5px] font-semibold cursor-pointer btn-press shadow-xs"
                    >
                      <CurrencyDollar size={14} weight="bold" />
                      <span>Record payment</span>
                    </button>
                  )}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
