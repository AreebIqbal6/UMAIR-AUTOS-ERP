import React, { useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle, Coins, Plus, Printer, Receipt, ShieldCheck, Trash } from '@phosphor-icons/react';
import { canVoidDocuments, ExpenseRecord, ShiftClosing } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { computeCashDrawerSummary } from '../engine/ledger';
import { ZReportModal } from '../components/ZReportModal';
import { DatePickerInput } from '../components/DatePickerInput';
import { AmountInWordsHint } from '../components/AmountInWordsHint';
import { getKarachiTodayIso } from '../utils/date';
import { fmtNum } from '../utils/format';

export const CashExpenseView: React.FC<{ onShowToast: (msg: string) => void }> = ({
  onShowToast,
}) => {
  const {
    openingCash,
    openingBank,
    ledgerEntries,
    expenses,
    shifts,
    operatorRole,
    recordExpense,
    voidExpense,
    recordShiftClosing,
  } = useErpStore();
  const canVoid = canVoidDocuments(operatorRole);
  const [voidingExpenseId, setVoidingExpenseId] = useState<string | null>(null);
  const [voidExpenseReason, setVoidExpenseReason] = useState('');

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseRecord['category']>('Factory Labor');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => getKarachiTodayIso());

  const drawer = useMemo(
    () => computeCashDrawerSummary(openingCash, openingBank, ledgerEntries, expenses),
    [openingCash, openingBank, ledgerEntries, expenses]
  );

  const cashExpensesList = useMemo(
    () => expenses.filter((ex) => ex.method === 'Cash'),
    [expenses]
  );

  const [shiftOperator, setShiftOperator] = useState('');
  const [countedCash, setCountedCash] = useState('');
  const [shiftNote, setShiftNote] = useState('');
  const [activeZReport, setActiveZReport] = useState<ShiftClosing | null>(null);
  const countedCashRef = useRef<HTMLInputElement>(null);
  const expenseSheetRef = useRef<HTMLElement>(null);
  const shiftHistoryRef = useRef<HTMLElement>(null);

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const res = recordExpense({
      title,
      category,
      amount: Number(amount),
      method: 'Cash',
      date,
    });
    if (res.ok) {
      onShowToast(res.message);
      setTitle('');
      setAmount('');
    } else {
      onShowToast(res.error);
    }
  };

  const handleCloseShift = (e: React.FormEvent) => {
    e.preventDefault();
    const res = recordShiftClosing({
      operatorName: shiftOperator,
      countedCash: Number(countedCash),
      date,
      note: shiftNote,
    });
    if (res.ok) {
      onShowToast(res.message);
      setShiftNote('');
      const latestShift = useErpStore.getState().shifts[0];
      if (latestShift) setActiveZReport(latestShift);
    } else {
      onShowToast(res.error);
    }
  };

  const hasCountedInput = countedCash.trim() !== '';
  const previewVariance = hasCountedInput ? Number(countedCash) - drawer.cashInDrawer : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => {
            countedCashRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            window.setTimeout(() => countedCashRef.current?.focus(), 220);
          }}
          className="cadra-kpi-hero p-5 text-left cursor-pointer hover:ring-2 hover:ring-[var(--brand-gold)]/50 transition-[box-shadow,transform] active:scale-[0.99]"
        >
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-kpi-hero-muted)]">
            <Coins size={14} /> Cash in Drawer Now
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums mt-1.5">
            Rs {fmtNum(drawer.cashInDrawer)}
          </div>
          <div className="text-[11px] text-[var(--text-kpi-hero-muted)] mt-1 tabular-nums">
            Opening Rs {fmtNum(openingCash)} · Click to Count Drawer &gt;
          </div>
        </button>

        <button
          type="button"
          onClick={() => shiftHistoryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className="cadra-card p-5 text-left cursor-pointer hover:border-[var(--accent-emerald)] transition-[border-color,transform] active:scale-[0.99]"
        >
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
            <ArrowDownLeft size={14} weight="bold" className="text-[var(--accent-emerald)]" />
            <span>Cash Inflows (Receipts &amp; Sales)</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--accent-emerald)] tabular-nums mt-1.5">
            Rs {fmtNum(drawer.cashInflows)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            Physical cash collected · View Shift History &gt;
          </div>
        </button>

        <button
          type="button"
          onClick={() => expenseSheetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className="cadra-card p-5 text-left cursor-pointer hover:border-[var(--accent-coral)] transition-[border-color,transform] active:scale-[0.99]"
        >
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
            <ArrowUpRight size={14} weight="bold" className="text-[var(--accent-coral)]" />
            <span>Cash Expenses Paid</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--accent-coral)] tabular-nums mt-1.5">
            Rs {fmtNum(drawer.cashExpenses)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {cashExpensesList.length} cash vouchers · Click to inspect &gt;
          </div>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={handleAddExpense} className="lg:col-span-5 cadra-card p-5 space-y-3 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)]">
                <Plus size={15} />
                <span>Record Cash Drawer Expense</span>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px] font-semibold text-[var(--text-secondary)]">
                Cash Only
              </span>
            </div>

            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Description
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Brazing gas, bilty freight, tea & shift wages"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Category
                </span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ExpenseRecord['category'])}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                >
                  <option value="Factory Labor">Factory Labor</option>
                  <option value="Electricity & Fuel">Electricity &amp; Fuel</option>
                  <option value="Freight & Cartage">Freight &amp; Cartage</option>
                  <option value="Materials & Consumables">Materials &amp; Consumables</option>
                  <option value="Rent & Overhead">Rent &amp; Overhead</option>
                </select>
              </label>

              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Amount (Rs)
                </span>
                <input
                  type="number"
                  min={1}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="15000"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
                <AmountInWordsHint value={amount} />
              </label>

              <div className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Date
                </span>
                <DatePickerInput value={date} onChange={setDate} ariaLabel="Cash expense date" />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12.5px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              Deduct from Cash Drawer
            </button>
          </form>

        <section ref={expenseSheetRef} className="lg:col-span-7 cadra-card p-5">
          <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)] mb-3">
            <Receipt size={16} />
            <span>Cash Expense Sheet ({cashExpensesList.length})</span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
            {cashExpensesList.map((ex) => (
              <div key={ex.id} className="py-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className={`font-semibold ${ex.status === 'void' ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
                      {ex.title}
                      {ex.status === 'void' && (
                        <span className="ml-2 px-1.5 py-0.5 rounded-full bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)] text-[9.5px] font-bold uppercase no-underline inline-block">
                          Voided
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {ex.date} · {ex.category} · Cash Drawer
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`font-semibold tabular-nums ${ex.status === 'void' ? 'line-through text-[var(--text-muted)]' : 'text-[var(--accent-coral)]'}`}>
                      −Rs {fmtNum(ex.amount)}
                    </span>
                    {canVoid && ex.status !== 'void' && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoidingExpenseId(ex.id);
                          setVoidExpenseReason('');
                        }}
                        title="Void expense"
                        aria-label={`Void expense ${ex.title}`}
                        className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-soft)] cursor-pointer"
                      >
                        <Trash size={13} />
                      </button>
                    )}
                  </div>
                </div>
                {voidingExpenseId === ex.id && (
                  <div className="flex flex-wrap items-center gap-2 pl-2">
                    <input
                      type="text"
                      value={voidExpenseReason}
                      onChange={(e) => setVoidExpenseReason(e.target.value)}
                      placeholder="Reason for voiding (min 3 chars)"
                      className="flex-1 min-w-[160px] px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const res = voidExpense(ex.id, voidExpenseReason);
                        onShowToast(res.ok ? res.message : res.error);
                        if (res.ok) {
                          setVoidingExpenseId(null);
                          setVoidExpenseReason('');
                        }
                      }}
                      className="px-3 py-1 rounded-full bg-[var(--brand-crimson)] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Confirm Void
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoidingExpenseId(null)}
                      className="px-2.5 py-1 rounded-full border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            ))}
            {cashExpensesList.length === 0 && (
              <div className="py-6 text-center text-[var(--text-muted)]">
                No cash drawer expenses recorded yet.
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Shift Z-Report Drawer Closing & Handover */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={handleCloseShift} className="lg:col-span-5 cadra-card p-5 space-y-3 text-[12px]">
          <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)]">
            <ShieldCheck size={16} />
            <span>Shift Closing / Drawer Z-Report</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="col-span-2 block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Counter Operator
              </span>
              <input
                type="text"
                value={shiftOperator}
                onChange={(e) => setShiftOperator(e.target.value)}
                placeholder="e.g. Bilal (Counter)"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Physical Counted Cash (Rs)
              </span>
              <input
                ref={countedCashRef}
                type="number"
                min={0}
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                placeholder="Enter counted cash"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
              />
              <AmountInWordsHint value={countedCash} />
            </label>
            <div className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Drawer Variance
              </span>
              <div className="h-[38px] px-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center tabular-nums">
                <span
                  className={`text-[12.5px] font-bold ${
                    previewVariance === null
                      ? 'text-[var(--text-muted)]'
                      : previewVariance === 0
                        ? 'text-[var(--accent-emerald)]'
                        : 'text-[var(--brand-crimson)]'
                  }`}
                >
                  {previewVariance === null
                    ? 'Enter count'
                    : previewVariance === 0
                      ? 'Exact Match (Rs 0)'
                      : `${previewVariance > 0 ? '+' : ''}Rs ${fmtNum(previewVariance)}`}
                </span>
              </div>
            </div>
            <input
              type="text"
              value={shiftNote}
              onChange={(e) => setShiftNote(e.target.value)}
              placeholder="Handover note (denomination / safe deposit)"
              aria-label="Shift closing note"
              className="col-span-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press"
          >
            Log Shift Z-Report
          </button>
        </form>

        <section ref={shiftHistoryRef} className="lg:col-span-7 cadra-card p-5">
          <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)] mb-3">
            <CheckCircle size={15} className="text-[var(--accent-emerald)]" />
            <span>Closed Shifts History ({shifts.length})</span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
            {shifts.map((s) => (
              <div key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                <div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {s.id} · {s.operatorName}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {s.date} · {s.note}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="font-semibold text-[var(--text-primary)]">
                      Counted Rs {fmtNum(s.countedCash)}
                    </div>
                    <div
                      className={`text-[10.5px] font-semibold ${
                        s.variance === 0 ? 'text-[var(--accent-emerald)]' : 'text-[var(--brand-crimson)]'
                      }`}
                    >
                      Variance: Rs {fmtNum(s.variance)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveZReport(s)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
                  >
                    <Printer size={12} />
                    <span>Z-Report</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <ZReportModal
        shift={activeZReport}
        drawer={drawer}
        expenses={expenses}
        onClose={() => setActiveZReport(null)}
      />
    </div>
  );
};
