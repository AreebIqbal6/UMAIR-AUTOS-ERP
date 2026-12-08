import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle, Coins, Lock, Plus, Printer, Receipt, ShieldCheck } from '@phosphor-icons/react';
import { ExpenseRecord, ShiftClosing } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { computeCashDrawerSummary } from '../engine/ledger';
import { ZReportModal } from '../components/ZReportModal';
import { getKarachiTodayIso } from '../utils/date';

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
    recordShiftClosing,
  } = useErpStore();
  const isCashier = operatorRole === 'cashier';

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

  const [shiftOperator, setShiftOperator] = useState('S.M. Waleed (Plaza)');
  const [countedCash, setCountedCash] = useState(() => String(drawer.cashInDrawer));
  const [shiftNote, setShiftNote] = useState('');
  const [activeZReport, setActiveZReport] = useState<ShiftClosing | null>(null);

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

  const previewVariance = Number(countedCash || 0) - drawer.cashInDrawer;

  return (
    <div className="space-y-4">
      {isCashier && (
        <div className="cadra-card px-4 py-2.5 flex items-center gap-2 bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 text-[12px] font-medium text-[var(--text-primary)]">
          <Lock size={14} weight="bold" className="text-[var(--accent-amber)]" />
          <span>Cashier View-Only Mode — Cash drawer history is visible, but vouchers &amp; shift closings require Manager/Owner access.</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <article className="cadra-kpi-hero p-5">
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-kpi-hero-muted)]">
            <Coins size={14} /> Cash in Drawer Now
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums mt-1.5">
            Rs {drawer.cashInDrawer.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-kpi-hero-muted)] mt-1 tabular-nums">
            Opening Rs {openingCash.toLocaleString()} + Inflows − Cash Expenses
          </div>
        </article>

        <article className="cadra-card p-5">
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
            <ArrowDownLeft size={14} weight="bold" className="text-[var(--accent-emerald)]" />
            <span>Cash Inflows (Receipts &amp; Sales)</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--accent-emerald)] tabular-nums mt-1.5">
            Rs {drawer.cashInflows.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Physical cash collected at counter</div>
        </article>

        <article className="cadra-card p-5">
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
            <ArrowUpRight size={14} weight="bold" className="text-[var(--accent-coral)]" />
            <span>Cash Expenses Paid</span>
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--accent-coral)] tabular-nums mt-1.5">
            Rs {drawer.cashExpenses.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {cashExpensesList.length} cash vouchers (Bank activity lives in Ledger)
          </div>
        </article>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {!isCashier && (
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
              </label>

              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Date
                </span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
            </div>

            <button
              type="submit"
              className="w-full py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12.5px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              Deduct from Cash Drawer
            </button>
          </form>
        )}

        <section className={`${isCashier ? 'lg:col-span-12' : 'lg:col-span-7'} cadra-card p-5`}>
          <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)] mb-3">
            <Receipt size={16} />
            <span>Cash Expense Sheet ({cashExpensesList.length})</span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
            {cashExpensesList.map((ex) => (
              <div key={ex.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[var(--text-primary)]">{ex.title}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {ex.date} · {ex.category} · Cash Drawer
                  </div>
                </div>
                <div className="font-semibold text-[var(--accent-coral)] tabular-nums">
                  −Rs {ex.amount.toLocaleString()}
                </div>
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
        {!isCashier && (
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
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>
            <label className="block">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Physical Counted Cash (Rs)
                </span>
                <button
                  type="button"
                  onClick={() => setCountedCash(String(drawer.cashInDrawer))}
                  className="text-[10.5px] font-semibold text-[var(--brand-crimson)] hover:underline cursor-pointer"
                >
                  Match Drawer
                </button>
              </div>
              <input
                type="number"
                min={0}
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
              />
            </label>
            <div className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-col justify-center tabular-nums">
              <span className="text-[10.5px] text-[var(--text-muted)]">Drawer Variance</span>
              <span
                className={`text-[13px] font-bold ${
                  previewVariance === 0
                    ? 'text-[var(--accent-emerald)]'
                    : 'text-[var(--brand-crimson)]'
                }`}
              >
                {previewVariance === 0
                  ? 'Exact Match (Rs 0)'
                  : `${previewVariance > 0 ? '+' : ''}Rs ${previewVariance.toLocaleString()}`}
              </span>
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
        )}

        <section className={`${isCashier ? 'lg:col-span-12' : 'lg:col-span-7'} cadra-card p-5`}>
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
                      Counted Rs {s.countedCash.toLocaleString()}
                    </div>
                    <div
                      className={`text-[10.5px] font-semibold ${
                        s.variance === 0 ? 'text-[var(--accent-emerald)]' : 'text-[var(--brand-crimson)]'
                      }`}
                    >
                      Variance: Rs {s.variance.toLocaleString()}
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
