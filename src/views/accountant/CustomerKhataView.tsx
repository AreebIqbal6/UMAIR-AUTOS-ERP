import React, { useMemo, useState } from 'react';
import { MagnifyingGlass, Money, UserPlus, WhatsappLogo } from '@phosphor-icons/react';
import { computeInvoiceAgingSummary } from '../../engine/analytics';
import { computeCustomerBalance, computePartyRunningStatement } from '../../engine/ledger';
import { useErpStore } from '../../store/useErpStore';
import { QuickCreateModals } from '../../components/QuickCreateModals';
import { getKarachiTodayIso } from '../../utils/date';
import { formatPkr, pluralize } from '../../utils/format';
import { buildWhatsAppUrl, generateLedgerWhatsAppText } from '../../utils/whatsapp';

interface CustomerKhataViewProps {
  onShowToast: (msg: string) => void;
}

export const CustomerKhataView: React.FC<CustomerKhataViewProps> = ({ onShowToast }) => {
  const { customers, invoices, ledgerEntries, bankAccounts, recordPayment } = useErpStore();
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(
    customers.find((c) => !c.isWalking)?.id ?? customers[0]?.id ?? ''
  );
  const [addOpen, setAddOpen] = useState(false);

  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'Cash' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa'>(
    'Cash'
  );
  const [payBankId, setPayBankId] = useState(bankAccounts.find((b) => b.isActive)?.id ?? '');
  const [payType, setPayType] = useState<'Payment' | 'Advance'>('Payment');
  const [payNote, setPayNote] = useState('');

  const today = getKarachiTodayIso();
  const activeBanks = bankAccounts.filter((b) => b.isActive);

  const aging = useMemo(
    () =>
      computeInvoiceAgingSummary({
        invoices,
        customers,
        ledgerEntries,
        referenceDate: today,
      }),
    [invoices, customers, ledgerEntries, today]
  );

  const agingTotals = useMemo(
    () =>
      aging.customerAgingRows.reduce(
        (acc, r) => ({
          current: acc.current + r.current,
          aging8to15: acc.aging8to15 + r.aging8to15,
          overdue16Plus: acc.overdue16Plus + r.overdue16Plus,
        }),
        { current: 0, aging8to15: 0, overdue16Plus: 0 }
      ),
    [aging.customerAgingRows]
  );

  const partyRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers
      .filter((c) => !c.isWalking)
      .filter((c) => !q || `${c.name} ${c.city} ${c.phone ?? ''}`.toLowerCase().includes(q))
      .map((c) => {
        const bal = computeCustomerBalance(c, ledgerEntries);
        const ag = aging.customerAgingRows.find((r) => r.customer.id === c.id);
        return {
          customer: c,
          bal,
          current: ag?.current ?? 0,
          aging8to15: ag?.aging8to15 ?? 0,
          overdue16Plus: ag?.overdue16Plus ?? 0,
        };
      });
  }, [customers, ledgerEntries, aging, query]);

  const totalReceivables = useMemo(
    () =>
      customers
        .filter((c) => !c.isWalking)
        .reduce((s, c) => s + computeCustomerBalance(c, ledgerEntries).netReceivable, 0),
    [customers, ledgerEntries]
  );

  const selectedRow = partyRows.find((r) => r.customer.id === selectedId) ?? partyRows[0] ?? null;
  const statement = useMemo(() => {
    if (!selectedRow) return null;
    return computePartyRunningStatement(selectedRow.customer, ledgerEntries);
  }, [selectedRow, ledgerEntries]);

  const handleSettle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRow) return;
    const amt = Math.round(Number(payAmount) || 0);
    const res = recordPayment({
      customerId: selectedRow.customer.id,
      amount: amt,
      method: payMethod,
      bankAccountId: payMethod === 'Cash' ? undefined : payBankId,
      entryType: payType,
      date: today,
      note: payNote.trim() || `${payType} via ${payMethod}`,
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setPayAmount('');
    setPayNote('');
  };

  return (
    <div className="space-y-4">
      {/* Reconciled Aging Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Total Receivables ({pluralize(partyRows.length, 'party', 'parties')})
          </div>
          <div className="text-[20px] font-bold text-[var(--text-primary)] mt-1">
            {formatPkr(totalReceivables)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Current (0–7d)
          </div>
          <div className="text-[20px] font-bold text-[var(--accent-emerald)] mt-1">
            {formatPkr(agingTotals.current)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            8–15 Days
          </div>
          <div className="text-[20px] font-bold text-[var(--accent-amber)] mt-1">
            {formatPkr(agingTotals.aging8to15)}
          </div>
        </div>
        <div className="cadra-card p-4">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            16+ Days Overdue
          </div>
          <div className="text-[20px] font-bold text-[var(--accent-coral)] mt-1">
            {formatPkr(agingTotals.overdue16Plus)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Parties Table with per-row Aging */}
        <div className="lg:col-span-6 cadra-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <MagnifyingGlass
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              />
              <input
                type="search"
                aria-label="Search customer parties"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search party, city, phone..."
                className="w-full pl-8 pr-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
              />
            </div>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer"
            >
              <UserPlus size={14} />
              <span>Add Customer</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-2 pr-2">Party</th>
                  <th className="py-2 px-1.5 text-right">Current</th>
                  <th className="py-2 px-1.5 text-right">8–15d</th>
                  <th className="py-2 px-1.5 text-right">16d+</th>
                  <th className="py-2 pl-2 text-right">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                {partyRows.map((row) => {
                  const isSel = selectedRow?.customer.id === row.customer.id;
                  return (
                    <tr
                      key={row.customer.id}
                      onClick={() => setSelectedId(row.customer.id)}
                      className={`cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-[var(--brand-navy)] text-white'
                          : 'hover:bg-[var(--bg-surface-subtle)]'
                      }`}
                    >
                      <td className="py-2.5 pr-2">
                        <div className="font-semibold">{row.customer.name}</div>
                        <div
                          className={`text-[10.5px] ${
                            isSel ? 'text-slate-300' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {row.customer.city}
                        </div>
                      </td>
                      <td className="py-2.5 px-1.5 text-right">{formatPkr(row.current)}</td>
                      <td className="py-2.5 px-1.5 text-right">{formatPkr(row.aging8to15)}</td>
                      <td
                        className={`py-2.5 px-1.5 text-right ${
                          row.overdue16Plus > 0 && !isSel ? 'text-[var(--accent-coral)] font-semibold' : ''
                        }`}
                      >
                        {formatPkr(row.overdue16Plus)}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-bold">
                        {formatPkr(row.bal.netReceivable)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Statement + Settlement */}
        <div className="lg:col-span-6 cadra-card p-4 space-y-4">
          {!selectedRow ? (
            <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
              Select a customer party to view their khata statement.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                <div>
                  <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
                    {selectedRow.customer.name}
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    {selectedRow.customer.city}
                    {selectedRow.customer.phone ? ` · ${selectedRow.customer.phone}` : ''}
                  </p>
                </div>
                <a
                  href={buildWhatsAppUrl(
                    generateLedgerWhatsAppText({
                      partyName: selectedRow.customer.name,
                      city: selectedRow.customer.city,
                      totalBilled: selectedRow.bal.totalBilled,
                      totalPaid: selectedRow.bal.totalPaid,
                      netReceivable: selectedRow.bal.netReceivable,
                      advanceCredit: selectedRow.bal.advanceCredit,
                    }),
                    selectedRow.customer.phone
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-whatsapp)] text-[#072613] text-[12px] font-bold"
                >
                  <WhatsappLogo size={14} weight="fill" />
                  <span>Send Statement</span>
                </a>
              </div>

              <form onSubmit={handleSettle} className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-2.5">
                <div className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--text-primary)]">
                  <Money size={15} />
                  <span>Record Settlement</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    aria-label="Settlement amount"
                    min={1}
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder={`Amount (Due ${formatPkr(selectedRow.bal.netReceivable)})`}
                    className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] tabular-nums"
                  />
                  <select
                    aria-label="Payment type"
                    value={payType}
                    onChange={(e) => setPayType(e.target.value as 'Payment' | 'Advance')}
                    className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  >
                    <option value="Payment">Payment (capped at due)</option>
                    <option value="Advance">Advance Credit</option>
                  </select>
                  <select
                    aria-label="Payment method"
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(
                        e.target.value as 'Cash' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa'
                      )
                    }
                    className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="JazzCash">JazzCash</option>
                    <option value="Easypaisa">Easypaisa</option>
                  </select>
                  {payMethod !== 'Cash' && (
                    <select
                      aria-label="Bank account"
                      value={payBankId}
                      onChange={(e) => setPayBankId(e.target.value)}
                      className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                    >
                      {activeBanks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="text"
                    aria-label="Payment note"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder="Receipt / reference note..."
                    className="sm:col-span-2 px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-full bg-[var(--accent-emerald)] text-white text-[12px] font-semibold cursor-pointer btn-press"
                >
                  Save Payment
                </button>
              </form>

              <div className="overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left border-collapse text-[11.5px]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="py-2 pr-2">Date</th>
                      <th className="py-2 px-2">Details</th>
                      <th className="py-2 px-2 text-right">Debit</th>
                      <th className="py-2 px-2 text-right">Credit</th>
                      <th className="py-2 pl-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                    {statement && (
                      <tr className="bg-[var(--bg-surface-subtle)]/60">
                        <td className="py-2 pr-2 text-[var(--text-muted)]">—</td>
                        <td className="py-2 px-2 font-semibold">Opening Balance</td>
                        <td className="py-2 px-2 text-right">—</td>
                        <td className="py-2 px-2 text-right">—</td>
                        <td className="py-2 pl-2 text-right font-bold">
                          {formatPkr(statement.openingBeforeRange)}
                        </td>
                      </tr>
                    )}
                    {statement?.rows.map((r) => (
                      <tr key={r.entry.id}>
                        <td className="py-2 pr-2 whitespace-nowrap text-[var(--text-muted)]">
                          {r.entry.date}
                        </td>
                        <td className="py-2 px-2">
                          <div className="font-medium text-[var(--text-primary)]">
                            {r.entry.entryType} · {r.entry.note}
                          </div>
                          <div className="text-[10px] font-mono text-[var(--text-muted)]">
                            {r.voucherNo}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right">
                          {r.entry.debit > 0 ? formatPkr(r.entry.debit) : '—'}
                        </td>
                        <td className="py-2 px-2 text-right text-[var(--accent-emerald)]">
                          {r.entry.credit > 0 ? formatPkr(r.entry.credit) : '—'}
                        </td>
                        <td className="py-2 pl-2 text-right font-bold">
                          {formatPkr(r.runningBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      <QuickCreateModals
        type={addOpen ? 'customer' : null}
        onClose={() => setAddOpen(false)}
        onShowToast={onShowToast}
        onCustomerCreated={(c) => setSelectedId(c.id)}
      />
    </div>
  );
};
