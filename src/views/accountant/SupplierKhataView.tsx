import React, { useMemo, useState } from 'react';
import { Money, PencilSimple, Plus, Trash } from '@phosphor-icons/react';
import { computeSupplierBalance, computeSupplierRunningStatement } from '../../engine/ledger';
import { useErpStore } from '../../store/useErpStore';
import { QuickCreateModals } from '../../components/QuickCreateModals';
import { getKarachiTodayIso } from '../../utils/date';
import { formatPkr, pluralize } from '../../utils/format';

interface SupplierKhataViewProps {
  onShowToast: (msg: string) => void;
}

export const SupplierKhataView: React.FC<SupplierKhataViewProps> = ({ onShowToast }) => {
  const {
    suppliers,
    ledgerEntries,
    bankAccounts,
    updateSupplier,
    deleteSupplier,
    recordSupplierPayment,
  } = useErpStore();

  const activeSuppliers = useMemo(() => suppliers.filter((s) => !s.deletedAt), [suppliers]);
  const [selectedId, setSelectedId] = useState<string>(activeSuppliers[0]?.id ?? '');
  const [addOpen, setAddOpen] = useState(false);

  const [editMode, setEditMode] = useState(false);
  const [editName, setEditName] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editNote, setEditNote] = useState('');

  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'Cash' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa'>(
    'Bank Transfer'
  );
  const [payBankId, setPayBankId] = useState(bankAccounts.find((b) => b.isActive)?.id ?? '');
  const [payNote, setPayNote] = useState('');

  const activeBanks = bankAccounts.filter((b) => b.isActive);
  const selected = activeSuppliers.find((s) => s.id === selectedId) ?? activeSuppliers[0] ?? null;
  const totalPayable = useMemo(
    () => activeSuppliers.reduce((s, sup) => s + computeSupplierBalance(sup, ledgerEntries).netPayable, 0),
    [activeSuppliers, ledgerEntries]
  );

  const statement = useMemo(() => {
    if (!selected) return null;
    return computeSupplierRunningStatement(selected, ledgerEntries);
  }, [selected, ledgerEntries]);

  const selectedBal = selected ? computeSupplierBalance(selected, ledgerEntries) : null;

  const startEdit = () => {
    if (!selected) return;
    setEditName(selected.vendorName);
    setEditCity(selected.city);
    setEditPhone(selected.phone ?? '');
    setEditNote(selected.note);
    setEditMode(true);
  };

  const handleEditSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const res = updateSupplier({
      id: selected.id,
      vendorName: editName,
      city: editCity,
      phone: editPhone || undefined,
      note: editNote,
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setEditMode(false);
  };

  const handlePay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const res = recordSupplierPayment({
      supplierId: selected.id,
      amount: Math.round(Number(payAmount) || 0),
      method: payMethod,
      bankAccountId: payMethod === 'Cash' ? undefined : payBankId,
      date: getKarachiTodayIso(),
      note: payNote.trim() || `Paid via ${payMethod}`,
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
      <div className="cadra-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
            Total Supplier Payables ({pluralize(activeSuppliers.length, 'supplier')})
          </div>
          <div className="text-[22px] font-bold text-[var(--text-primary)] tabular-nums">
            {formatPkr(totalPayable)}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12.5px] font-semibold cursor-pointer btn-press"
        >
          <Plus size={14} weight="bold" />
          <span>Add Supplier</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 cadra-card p-4 space-y-2">
          {activeSuppliers.length === 0 ? (
            <div className="py-10 text-center text-[12.5px] text-[var(--text-muted)]">
              No suppliers added yet.
            </div>
          ) : (
            activeSuppliers.map((sup) => {
              const bal = computeSupplierBalance(sup, ledgerEntries);
              const isSel = selected?.id === sup.id;
              return (
                <button
                  key={sup.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(sup.id);
                    setEditMode(false);
                  }}
                  className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                    isSel
                      ? 'bg-[var(--brand-navy)] text-white border-[var(--brand-navy)]'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[13px]">{sup.vendorName}</div>
                      <div
                        className={`text-[11px] ${
                          isSel ? 'text-slate-300' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {sup.city}
                        {sup.phone ? ` · ${sup.phone}` : ''}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-[13px] font-bold">{formatPkr(bal.netPayable)}</div>
                      <div
                        className={`text-[10px] ${
                          isSel ? 'text-slate-300' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        Payable
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7 cadra-card p-5 space-y-4">
          {!selected || !selectedBal || !statement ? (
            <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
              Select a supplier to view payable entries.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                <div>
                  <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
                    {selected.vendorName}
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    {selected.city}
                    {selected.phone ? ` · ${selected.phone}` : ''} · Billed{' '}
                    {formatPkr(selectedBal.totalBilled)} · Paid {formatPkr(selectedBal.totalPaid)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={startEdit}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] font-semibold cursor-pointer"
                  >
                    <PencilSimple size={13} />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = deleteSupplier(selected.id);
                      onShowToast(res.ok ? res.message : res.error);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] text-[11.5px] font-semibold cursor-pointer"
                  >
                    <Trash size={13} />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              {editMode && (
                <form
                  onSubmit={handleEditSave}
                  className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                >
                  <input
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Supplier Name"
                    className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  />
                  <input
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    placeholder="City"
                    className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  />
                  <input
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="Phone"
                    className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  />
                  <input
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="Note"
                    className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  />
                  <div className="sm:col-span-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditMode(false)}
                      className="px-3 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer"
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              )}

              <form
                onSubmit={handlePay}
                className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-2.5"
              >
                <div className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--text-primary)]">
                  <Money size={15} />
                  <span>Pay Supplier (Max {formatPkr(selectedBal.netPayable)})</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    min={1}
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="Payment amount (Rs)"
                    className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] tabular-nums"
                  />
                  <select
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(
                        e.target.value as 'Cash' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa'
                      )
                    }
                    className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="JazzCash">JazzCash</option>
                    <option value="Easypaisa">Easypaisa</option>
                    <option value="Cash">Cash</option>
                  </select>
                  {payMethod !== 'Cash' && (
                    <select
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
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder="Payment note / reference..."
                    className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={selectedBal.netPayable <= 0}
                  className="px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  Record Supplier Payment
                </button>
              </form>

              <div className="space-y-2">
                <h3 className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Payable Statement ({pluralize(statement.rows.length, 'entry', 'entries')})
                </h3>
                <div className="overflow-x-auto max-h-80 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-[11.5px]">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        <th className="py-2 pr-2">Date</th>
                        <th className="py-2 px-2">Voucher</th>
                        <th className="py-2 px-2">Details</th>
                        <th className="py-2 px-2 text-right">Billed (Cr)</th>
                        <th className="py-2 px-2 text-right">Paid (Dr)</th>
                        <th className="py-2 pl-2 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                      {statement.rows.map((r) => (
                        <tr key={r.entry.id}>
                          <td className="py-2 pr-2 whitespace-nowrap text-[var(--text-muted)]">
                            {r.entry.date}
                          </td>
                          <td className="py-2 px-2 font-mono font-semibold">{r.voucherNo}</td>
                          <td className="py-2 px-2">{r.entry.note}</td>
                          <td className="py-2 px-2 text-right">
                            {r.entry.credit > 0 ? formatPkr(r.entry.credit) : '—'}
                          </td>
                          <td className="py-2 px-2 text-right text-[var(--accent-emerald)]">
                            {r.entry.debit > 0 ? formatPkr(r.entry.debit) : '—'}
                          </td>
                          <td className="py-2 pl-2 text-right font-bold">
                            {formatPkr(r.runningBalance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <QuickCreateModals
        type={addOpen ? 'supplier' : null}
        onClose={() => setAddOpen(false)}
        onShowToast={onShowToast}
        onSupplierCreated={(s) => setSelectedId(s.id)}
      />
    </div>
  );
};
