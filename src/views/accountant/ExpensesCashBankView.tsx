import React, { useMemo, useState } from 'react';
import { Bank, Plus, Prohibit, Wallet } from '@phosphor-icons/react';
import { ExpenseRecord } from '../../schemas/erpSchemas';
import { computeBankAccountBalances, computeCashDrawerSummary } from '../../engine/ledger';
import { useErpStore } from '../../store/useErpStore';
import { getKarachiTodayIso } from '../../utils/date';
import { formatPkr, pluralize } from '../../utils/format';

interface ExpensesCashBankViewProps {
  onShowToast: (msg: string) => void;
}

const EXPENSE_CATEGORIES: ExpenseRecord['category'][] = [
  'Factory Labor',
  'Electricity & Fuel',
  'Freight & Cartage',
  'Materials & Consumables',
  'Rent & Overhead',
];

export const ExpensesCashBankView: React.FC<ExpensesCashBankViewProps> = ({ onShowToast }) => {
  const {
    openingCash,
    openingBank,
    bankAccounts,
    ledgerEntries,
    expenses,
    recordExpense,
    voidExpense,
  } = useErpStore();

  const activeBanks = useMemo(() => bankAccounts.filter((b) => b.isActive), [bankAccounts]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseRecord['category']>('Materials & Consumables');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'Cash' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa'>('Cash');
  const [bankAccountId, setBankAccountId] = useState<string>(activeBanks[0]?.id ?? '');
  const [date, setDate] = useState(() => getKarachiTodayIso());
  const [methodFilter, setMethodFilter] = useState<'ALL' | 'Cash' | 'Bank'>('ALL');
  const [voidId, setVoidId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const summary = useMemo(
    () => computeCashDrawerSummary(openingCash, openingBank, ledgerEntries, expenses),
    [openingCash, openingBank, ledgerEntries, expenses]
  );

  const perAccountBalances = useMemo(
    () => computeBankAccountBalances(bankAccounts, ledgerEntries, expenses),
    [bankAccounts, ledgerEntries, expenses]
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter((e) => {
        if (methodFilter === 'Cash' && e.method !== 'Cash') return false;
        if (methodFilter === 'Bank' && e.method !== 'Bank') return false;
        return true;
      }),
    [expenses, methodFilter]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const isNonCash = method !== 'Cash';
    if (isNonCash && !bankAccountId) {
      onShowToast('Select a specific bank or wallet account for this expense.');
      return;
    }
    const res = recordExpense({
      title: title.trim(),
      category,
      amount: Math.round(Number(amount) || 0),
      method,
      bankAccountId: isNonCash ? bankAccountId : undefined,
      date,
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setTitle('');
    setAmount('');
  };

  const handleVoid = (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidId) return;
    const res = voidExpense(voidId, voidReason);
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setVoidId(null);
    setVoidReason('');
  };

  return (
    <div className="space-y-5">
      {/* Cash & Bank Explicit Opening + Current Balance Reconciliation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 tabular-nums">
        <div className="cadra-card p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-[13px] font-bold text-[var(--text-primary)]">
              <Wallet size={17} />
              Cash in Hand Summary
            </span>
            <span className="text-[20px] font-bold text-[var(--text-primary)]">
              {formatPkr(summary.cashInDrawer)}
            </span>
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] space-y-1 border-t border-[var(--border-subtle)] pt-2">
            <div className="flex justify-between">
              <span>Opening Balance</span>
              <span className="font-semibold">{formatPkr(summary.openingCash)}</span>
            </div>
            <div className="flex justify-between text-[var(--accent-emerald)]">
              <span>+ Total Cash In</span>
              <span className="font-semibold">{formatPkr(summary.cashInflows)}</span>
            </div>
            <div className="flex justify-between text-[var(--accent-coral)]">
              <span>− Total Cash Out (Expenses, Reversals, Payouts)</span>
              <span className="font-semibold">{formatPkr(summary.totalCashOutflows)}</span>
            </div>
          </div>
        </div>

        <div className="cadra-card p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-[13px] font-bold text-[var(--text-primary)]">
              <Bank size={17} />
              Bank &amp; Wallets Summary
            </span>
            <span className="text-[20px] font-bold text-[var(--text-primary)]">
              {formatPkr(summary.bankBalance)}
            </span>
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] space-y-1 border-t border-[var(--border-subtle)] pt-2">
            <div className="flex justify-between">
              <span>Opening Balance</span>
              <span className="font-semibold">{formatPkr(summary.openingBank)}</span>
            </div>
            <div className="flex justify-between text-[var(--accent-emerald)]">
              <span>+ Total Bank In</span>
              <span className="font-semibold">{formatPkr(summary.bankInflows)}</span>
            </div>
            <div className="flex justify-between text-[var(--accent-coral)]">
              <span>− Total Bank Out</span>
              <span className="font-semibold">{formatPkr(summary.totalBankOutflows)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Per-Account Breakdown */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
        {perAccountBalances.map((row) => (
          <div key={row.account.id} className="cadra-card p-4 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-bold text-[var(--text-primary)] truncate">
                {row.account.name}
              </span>
              <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]">
                {row.account.type}
              </span>
            </div>
            <div className="text-[10.5px] font-mono text-[var(--text-muted)]">
              {row.account.accountNo}
            </div>
            <div className="text-[17px] font-bold text-[var(--text-primary)] pt-1">
              {formatPkr(row.balance)}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)]">
              Opening {formatPkr(row.account.openingBalance)} · In {formatPkr(row.inflows)} · Out{' '}
              {formatPkr(row.outflows)}
            </div>
          </div>
        ))}
      </div>

      {/* Single Consolidated Expense Form */}
      <form onSubmit={handleSubmit} className="cadra-card p-5 space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
          Record Shop Expense (Cash / Bank / Wallet)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-4 space-y-1">
            <label htmlFor="exp-title" className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Description
            </label>
            <input
              id="exp-title"
              type="text"
              required
              minLength={2}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Loader cartage, electricity bill..."
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
            />
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="exp-cat" className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Category
            </label>
            <select
              id="exp-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseRecord['category'])}
              className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="exp-amt" className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Amount (Rs)
            </label>
            <input
              id="exp-amt"
              type="number"
              min={1}
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] tabular-nums"
            />
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="exp-method" className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Method
            </label>
            <select
              id="exp-method"
              value={method}
              onChange={(e) =>
                setMethod(e.target.value as 'Cash' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa')
              }
              className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
            >
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="JazzCash">JazzCash</option>
              <option value="Easypaisa">Easypaisa</option>
            </select>
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="exp-date" className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Date
            </label>
            <input
              id="exp-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px] tabular-nums"
            />
          </div>
          {method !== 'Cash' && (
            <div className="sm:col-span-6 space-y-1">
              <label htmlFor="exp-bank" className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                Select Bank / Wallet Account (required)
              </label>
              <select
                id="exp-bank"
                required
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
              >
                <option value="">Choose account...</option>
                {activeBanks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.type} · {b.accountNo})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className={method !== 'Cash' ? 'sm:col-span-6 flex justify-end' : 'sm:col-span-12 flex justify-end'}>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12.5px] font-semibold cursor-pointer btn-press"
            >
              <Plus size={14} weight="bold" />
              <span>Save Expense</span>
            </button>
          </div>
        </div>
      </form>

      {/* Expense Ledger */}
      <div className="cadra-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
            Expense History ({pluralize(filteredExpenses.length, 'entry', 'entries')})
          </h2>
          <div className="flex items-center gap-1.5 text-[11.5px]">
            {(['ALL', 'Cash', 'Bank'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethodFilter(m)}
                className={`px-3 py-1 rounded-full border font-semibold cursor-pointer ${
                  methodFilter === m
                    ? 'bg-[var(--brand-navy)] text-white border-[var(--brand-navy)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {m === 'ALL' ? 'All' : m}
              </button>
            ))}
          </div>
        </div>

        {voidId && (
          <form
            onSubmit={handleVoid}
            className="p-3 rounded-xl bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/30 flex flex-wrap gap-2 items-center"
          >
            <input
              type="text"
              required
              minLength={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder={`Reason for voiding ${voidId}...`}
              className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12px]"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-coral)] text-white text-[12px] font-semibold cursor-pointer"
            >
              Confirm Void
            </button>
            <button
              type="button"
              onClick={() => setVoidId(null)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-[12px] cursor-pointer"
            >
              Cancel
            </button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-2 pr-2">Voucher #</th>
                <th className="py-2 px-2">Date</th>
                <th className="py-2 px-2">Description</th>
                <th className="py-2 px-2">Category</th>
                <th className="py-2 px-2">Paid Via</th>
                <th className="py-2 px-2 text-right">Amount</th>
                <th className="py-2 pl-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
              {filteredExpenses.map((ex) => {
                const isVoid = ex.status === 'void';
                const acc = ex.bankAccountId
                  ? bankAccounts.find((b) => b.id === ex.bankAccountId)
                  : undefined;
                return (
                  <tr key={ex.id} className={isVoid ? 'opacity-55 line-through' : ''}>
                    <td className="py-2.5 pr-2 font-mono font-bold whitespace-nowrap">{ex.id}</td>
                    <td className="py-2.5 px-2 text-[var(--text-muted)] whitespace-nowrap">{ex.date}</td>
                    <td className="py-2.5 px-2 font-medium">{ex.title}</td>
                    <td className="py-2.5 px-2 text-[var(--text-muted)]">{ex.category}</td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      {ex.paymentLabel || ex.method}
                      {acc ? <span className="text-[10.5px] text-[var(--text-muted)]"> · {acc.name}</span> : null}
                    </td>
                    <td className="py-2.5 px-2 text-right font-bold">{formatPkr(ex.amount)}</td>
                    <td className="py-2.5 pl-2 text-right">
                      {!isVoid ? (
                        <button
                          type="button"
                          onClick={() => {
                            setVoidId(ex.id);
                            setVoidReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] text-[11px] font-semibold cursor-pointer"
                        >
                          <Prohibit size={12} />
                          <span>Void</span>
                        </button>
                      ) : (
                        <span className="text-[10.5px] font-semibold uppercase text-[var(--accent-coral)]">
                          Void
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
