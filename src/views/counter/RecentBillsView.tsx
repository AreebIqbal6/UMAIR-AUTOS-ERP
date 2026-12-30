import React, { useMemo, useState } from 'react';
import {
  CheckCircle,
  MagnifyingGlass,
  Money,
  Printer,
  Prohibit,
  WhatsappLogo,
} from '@phosphor-icons/react';
import { Invoice } from '../../schemas/erpSchemas';
import { useErpStore } from '../../store/useErpStore';
import { ReceiptModal } from '../../components/ReceiptModal';
import { formatPkr, pluralize } from '../../utils/format';
import { getKarachiTodayIso } from '../../utils/date';
import { buildWhatsAppUrl, generateInvoiceWhatsAppText } from '../../utils/whatsapp';

interface RecentBillsViewProps {
  onShowToast: (msg: string) => void;
}

export const RecentBillsView: React.FC<RecentBillsViewProps> = ({ onShowToast }) => {
  const { invoices, customers, bankAccounts, recordPayment, voidInvoice, postDraftInvoice } =
    useErpStore();

  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(invoices[0]?.id ?? '');
  const [receiptInvoice, setReceiptInvoice] = useState<Invoice | null>(null);

  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'Cash' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa'>(
    'Cash'
  );
  const [payBankId, setPayBankId] = useState(bankAccounts.find((b) => b.isActive)?.id ?? '');

  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter((inv) =>
      `${inv.id} ${inv.customerName} ${inv.date} ${inv.status ?? 'posted'}`
        .toLowerCase()
        .includes(q)
    );
  }, [invoices, query]);

  // Always auto-select the latest matching bill so right pane is never blank
  const selected = filtered.find((i) => i.id === selectedId) ?? filtered[0] ?? null;
  const status = selected?.status ?? 'posted';
  const balanceDue =
    selected && status === 'posted' ? Math.max(0, selected.subtotal - selected.paidAmount) : 0;
  const customer = customers.find((c) => c.id === selected?.customerId);
  const activeBanks = bankAccounts.filter((b) => b.isActive);

  const statusBadge = (s?: string) => {
    if (s === 'void') {
      return 'bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] border-[var(--accent-coral)]/30';
    }
    if (s === 'draft') {
      return 'bg-[var(--brand-gold-soft)] text-[var(--brand-crimson)] border-[var(--brand-gold)]/30';
    }
    return 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] border-[var(--accent-emerald)]/30';
  };

  const handlePayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const amt = Math.round(Number(payAmount) || 0);
    const res = recordPayment({
      customerId: selected.customerId,
      invoiceId: selected.id,
      amount: amt,
      method: payMethod,
      bankAccountId: payMethod === 'Cash' ? undefined : payBankId,
      entryType: 'Payment',
      date: getKarachiTodayIso(),
      note: `${selected.id} settlement`,
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setPayOpen(false);
    setPayAmount('');
  };

  const handleVoid = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const res = voidInvoice(selected.id, voidReason);
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setVoidOpen(false);
    setVoidReason('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Bill List */}
      <div className="lg:col-span-5 cadra-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
            {pluralize(filtered.length, 'bill')}
          </h2>
          <div className="relative flex-1 max-w-[220px]">
            <MagnifyingGlass
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="search"
              aria-label="Search bills"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Bill # or party..."
              className="w-full pl-8 pr-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
            />
          </div>
        </div>

        <div className="space-y-1.5 max-h-[68vh] overflow-y-auto pr-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-[12px] text-[var(--text-muted)]">
              No matching bills found.
            </div>
          ) : (
            filtered.map((inv) => {
              const st = inv.status ?? 'posted';
              const due = st === 'posted' ? Math.max(0, inv.subtotal - inv.paidAmount) : 0;
              const isSelected = selected?.id === inv.id;
              return (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(inv.id);
                    setPayOpen(false);
                    setVoidOpen(false);
                  }}
                  className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--brand-navy)] text-white border-[var(--brand-navy)]'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12.5px] font-bold">{inv.id}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${
                        isSelected ? 'bg-white/15 text-white border-white/25' : statusBadge(st)
                      }`}
                    >
                      {st === 'void' ? 'Void' : st === 'draft' ? 'Draft' : due > 0 ? 'Due' : 'Paid'}
                    </span>
                  </div>
                  <div className="text-[12.5px] font-medium truncate mt-0.5">
                    {inv.customerName}
                  </div>
                  <div
                    className={`flex items-center justify-between text-[11px] tabular-nums mt-1 ${
                      isSelected ? 'text-slate-300' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <span>{inv.date}</span>
                    <strong className={isSelected ? 'text-white' : 'text-[var(--text-primary)]'}>
                      {formatPkr(inv.subtotal)}
                    </strong>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right: Selected Bill Details */}
      <div className="lg:col-span-7 cadra-card p-5 space-y-4">
        {!selected ? (
          <div className="py-16 text-center text-[13px] text-[var(--text-muted)]">
            No bills recorded yet.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[18px] font-bold font-mono text-[var(--text-primary)]">
                    {selected.id}
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase border ${statusBadge(status)}`}
                  >
                    {status}
                  </span>
                </div>
                <div className="text-[13px] font-medium text-[var(--text-secondary)] mt-0.5">
                  {selected.customerName} · {selected.date} · {selected.paymentMethod}
                </div>
                {selected.voidReason && (
                  <div className="text-[11.5px] text-[var(--accent-coral)] mt-1">
                    Voided: {selected.voidReason}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {status === 'draft' && (
                  <button
                    type="button"
                    onClick={() => {
                      const res = postDraftInvoice(selected.id);
                      onShowToast(res.ok ? res.message : res.error);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white text-[12px] font-semibold cursor-pointer"
                  >
                    <CheckCircle size={14} weight="bold" />
                    <span>Post Bill</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setReceiptInvoice(selected)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer"
                >
                  <Printer size={14} />
                  <span>Reprint</span>
                </button>
                <a
                  href={buildWhatsAppUrl(
                    generateInvoiceWhatsAppText(selected, balanceDue),
                    customer?.phone
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-whatsapp)] text-[#072613] text-[12px] font-bold cursor-pointer"
                >
                  <WhatsappLogo size={14} weight="fill" />
                  <span>WhatsApp</span>
                </a>
                {status === 'posted' && balanceDue > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPayOpen((v) => !v);
                      setVoidOpen(false);
                      setPayAmount(String(balanceDue));
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] border border-[var(--accent-emerald)]/30 text-[12px] font-semibold cursor-pointer"
                  >
                    <Money size={14} />
                    <span>Record Payment</span>
                  </button>
                )}
                {status !== 'void' && (
                  <button
                    type="button"
                    onClick={() => {
                      setVoidOpen((v) => !v);
                      setPayOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] border border-[var(--accent-coral)]/30 text-[12px] font-semibold cursor-pointer"
                  >
                    <Prohibit size={14} />
                    <span>Void</span>
                  </button>
                )}
              </div>
            </div>

            {payOpen && balanceDue > 0 && (
              <form
                onSubmit={handlePayment}
                className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--accent-emerald)]/30 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
              >
                <div className="sm:col-span-4 space-y-1">
                  <label
                    htmlFor="pay-amount"
                    className="block text-[11px] font-semibold text-[var(--text-secondary)]"
                  >
                    Amount (Max {formatPkr(balanceDue)})
                  </label>
                  <input
                    id="pay-amount"
                    type="number"
                    min={1}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    required
                    className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] tabular-nums"
                  />
                </div>
                <div className="sm:col-span-3 space-y-1">
                  <label
                    htmlFor="pay-method"
                    className="block text-[11px] font-semibold text-[var(--text-secondary)]"
                  >
                    Method
                  </label>
                  <select
                    id="pay-method"
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(
                        e.target.value as 'Cash' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa'
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="JazzCash">JazzCash</option>
                    <option value="Easypaisa">Easypaisa</option>
                  </select>
                </div>
                {payMethod !== 'Cash' && (
                  <div className="sm:col-span-3 space-y-1">
                    <label
                      htmlFor="pay-bank"
                      className="block text-[11px] font-semibold text-[var(--text-secondary)]"
                    >
                      Account
                    </label>
                    <select
                      id="pay-bank"
                      value={payBankId}
                      onChange={(e) => setPayBankId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                    >
                      {activeBanks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    className="w-full py-1.5 rounded-lg bg-[var(--accent-emerald)] text-white text-[12px] font-semibold cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}

            {voidOpen && status !== 'void' && (
              <form
                onSubmit={handleVoid}
                className="p-3.5 rounded-xl bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/30 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end"
              >
                <div className="flex-1 space-y-1">
                  <label
                    htmlFor="void-reason"
                    className="block text-[11px] font-semibold text-[var(--accent-coral)]"
                  >
                    Reason for voiding {selected.id} (restores stock &amp; reverses khata/cash)
                  </label>
                  <input
                    id="void-reason"
                    type="text"
                    required
                    minLength={3}
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                    placeholder="e.g. Wrong party or cancelled order"
                    className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[var(--accent-coral)] text-white text-[12px] font-semibold cursor-pointer"
                >
                  Confirm Void
                </button>
              </form>
            )}

            <div className="grid grid-cols-3 gap-3 tabular-nums">
              <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
                <div className="text-[10.5px] uppercase font-semibold text-[var(--text-muted)]">
                  Bill Total
                </div>
                <div className="text-[16px] font-bold text-[var(--text-primary)] mt-0.5">
                  {formatPkr(selected.subtotal)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
                <div className="text-[10.5px] uppercase font-semibold text-[var(--text-muted)]">
                  Paid
                </div>
                <div className="text-[16px] font-bold text-[var(--accent-emerald)] mt-0.5">
                  {formatPkr(selected.paidAmount)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
                <div className="text-[10.5px] uppercase font-semibold text-[var(--text-muted)]">
                  Balance Due
                </div>
                <div
                  className={`text-[16px] font-bold mt-0.5 ${
                    balanceDue > 0 ? 'text-[var(--accent-coral)]' : 'text-[var(--text-primary)]'
                  }`}
                >
                  {formatPkr(balanceDue)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-2 pr-2">Item</th>
                    <th className="py-2 px-2">Godown</th>
                    <th className="py-2 px-2 text-right">Qty</th>
                    <th className="py-2 px-2 text-right">Sell Rate</th>
                    <th className="py-2 pl-2 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                  {selected.lines.map((l, idx) => (
                    <tr key={`${l.productId}-${idx}`}>
                      <td className="py-2.5 pr-2">
                        <div className="font-semibold text-[var(--text-primary)]">
                          {l.brand} {l.productName}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">{l.size}</div>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11.5px]">{l.godam}</td>
                      <td className="py-2.5 px-2 text-right">{pluralize(l.qty, 'pc')}</td>
                      <td className="py-2.5 px-2 text-right">{formatPkr(l.sellRate)}</td>
                      <td className="py-2.5 pl-2 text-right font-bold">{formatPkr(l.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <ReceiptModal
        invoice={receiptInvoice}
        customerPhone={customer?.phone}
        customerCity={customer?.city}
        onClose={() => setReceiptInvoice(null)}
        onShowToast={onShowToast}
      />
    </div>
  );
};
