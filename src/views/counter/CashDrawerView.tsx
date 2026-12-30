import React, { useMemo, useState } from 'react';
import { Printer } from '@phosphor-icons/react';
import { computeCashDrawerSummary } from '../../engine/ledger';
import { useErpStore } from '../../store/useErpStore';
import { getKarachiTodayIso } from '../../utils/date';
import { formatPkr } from '../../utils/format';

interface CashDrawerViewProps {
  onShowToast: (msg: string) => void;
}

export const CashDrawerView: React.FC<CashDrawerViewProps> = ({ onShowToast }) => {
  const {
    openingCash,
    ledgerEntries,
    expenses,
    shifts,
    operatorName,
    recordShiftClosing,
  } = useErpStore();

  // Physical cash count starts BLANK so Variance stays neutral until operator types a real count
  const [countedCashInput, setCountedCashInput] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(() => getKarachiTodayIso());

  const drawer = useMemo(
    () => computeCashDrawerSummary(openingCash, 0, ledgerEntries, expenses),
    [openingCash, ledgerEntries, expenses]
  );

  const hasCount = countedCashInput.trim() !== '';
  const countedCash = hasCount ? Math.max(0, Math.round(Number(countedCashInput) || 0)) : 0;
  const variance = hasCount ? countedCash - drawer.cashInDrawer : null;

  const cashOutItems = [
    { label: 'Cash Expenses', value: drawer.cashExpenses },
    { label: 'Cash Reversals / Void Refunds', value: drawer.cashReversals },
    { label: 'Cash Loans Paid Out', value: drawer.cashLoansOut },
    { label: 'Cash Return Refunds', value: drawer.cashReturnRefunds },
    { label: 'Supplier Cash Payouts', value: drawer.supplierCashOutflows },
  ].filter((item) => item.value > 0);

  const handleCloseShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasCount) {
      onShowToast('Type the actual physical cash counted in the drawer first.');
      return;
    }
    const res = recordShiftClosing({
      operatorName: operatorName || 'Counter Operator',
      countedCash,
      date,
      note: note.trim() || (variance === 0 ? 'Balanced drawer count' : 'Drawer count logged'),
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setCountedCashInput('');
    setNote('');
  };

  return (
    <div className="space-y-5">
      {/* Reconciled Cash Formula Card (Cash Only — zero Bank clutter) */}
      <div className="cadra-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
          <div>
            <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
              Expected Cash in Drawer
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Opening Cash + Cash Sales/Inflows − Cash Outflows = Expected Cash
            </p>
          </div>
          <div className="text-[26px] font-bold tracking-[-0.02em] text-[var(--text-primary)] tabular-nums">
            {formatPkr(drawer.cashInDrawer)}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
          <div className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
            <div className="text-[11px] uppercase font-semibold text-[var(--text-muted)]">
              Opening Cash
            </div>
            <div className="text-[18px] font-bold text-[var(--text-primary)] mt-0.5">
              {formatPkr(drawer.openingCash)}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald)]/25">
            <div className="text-[11px] uppercase font-semibold text-[var(--accent-emerald)]">
              + Cash Sales &amp; Receipts
            </div>
            <div className="text-[18px] font-bold text-[var(--accent-emerald)] mt-0.5">
              {formatPkr(drawer.cashInflows)}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[var(--accent-coral-soft)] border border-[var(--accent-coral)]/25">
            <div className="text-[11px] uppercase font-semibold text-[var(--accent-coral)]">
              − Total Cash Outflows
            </div>
            <div className="text-[18px] font-bold text-[var(--accent-coral)] mt-0.5">
              {formatPkr(drawer.totalCashOutflows)}
            </div>
          </div>
        </div>

        {/* Itemized Cash Outflows — reconciles every rupee including reversals */}
        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5 text-[12.5px] tabular-nums">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
            Cash Outflow Breakdown
          </div>
          {cashOutItems.length === 0 ? (
            <div className="text-[var(--text-muted)]">No cash outflows recorded yet.</div>
          ) : (
            cashOutItems.map((item) => (
              <div key={item.label} className="flex items-center justify-between py-1 border-b border-dashed border-[var(--border-subtle)] last:border-b-0">
                <span className="text-[var(--text-secondary)]">{item.label}</span>
                <span className="font-semibold text-[var(--accent-coral)]">
                  −{formatPkr(item.value)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Physical Drawer Count Form (No "Match Drawer" shortcut button) */}
      <form onSubmit={handleCloseShift} className="cadra-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
            Count &amp; Close Daily Cash Drawer
          </h2>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer no-print"
          >
            <Printer size={14} />
            <span>Print Summary</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-4 space-y-1">
            <label
              htmlFor="drawer-counted"
              className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
            >
              Physical Cash Counted (Rs)
            </label>
            <input
              id="drawer-counted"
              type="number"
              min={0}
              value={countedCashInput}
              onChange={(e) => setCountedCashInput(e.target.value)}
              placeholder="Enter counted cash..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[14px] font-semibold tabular-nums"
            />
          </div>

          <div className="sm:col-span-3 space-y-1">
            <label
              htmlFor="drawer-date"
              className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
            >
              Closing Date
            </label>
            <input
              id="drawer-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] tabular-nums"
            />
          </div>

          <div className="sm:col-span-5 space-y-1">
            <div className="text-[11.5px] font-semibold text-[var(--text-secondary)]">
              Drawer Variance
            </div>
            <div
              className={`px-3.5 py-2.5 rounded-xl border text-[14px] font-bold tabular-nums ${
                variance === null
                  ? 'bg-[var(--bg-surface-subtle)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                  : variance === 0
                    ? 'bg-[var(--accent-emerald-soft)] border-[var(--accent-emerald)]/30 text-[var(--accent-emerald)]'
                    : 'bg-[var(--accent-coral-soft)] border-[var(--accent-coral)]/30 text-[var(--accent-coral)]'
              }`}
            >
              {variance === null
                ? 'Type counted cash to calculate'
                : variance === 0
                  ? 'Balanced (Rs 0)'
                  : `${variance > 0 ? 'Over' : 'Short'} ${formatPkr(Math.abs(variance))}`}
            </div>
          </div>

          <div className="sm:col-span-9 space-y-1">
            <label
              htmlFor="drawer-note"
              className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
            >
              Closing Note (optional)
            </label>
            <input
              id="drawer-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Explain any shortage or excess cash..."
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
            />
          </div>

          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={!hasCount}
              className="w-full py-2.5 rounded-xl bg-[var(--brand-navy)] text-white text-[13px] font-semibold cursor-pointer btn-press disabled:opacity-45"
            >
              Save Shift Close
            </button>
          </div>
        </div>
      </form>

      {/* Shift History */}
      <div className="cadra-card p-4 space-y-3">
        <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
          Past Drawer Closings ({shifts.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-2 pr-2">Shift #</th>
                <th className="py-2 px-2">Date</th>
                <th className="py-2 px-2">Operator</th>
                <th className="py-2 px-2 text-right">Expected</th>
                <th className="py-2 px-2 text-right">Counted</th>
                <th className="py-2 px-2 text-right">Variance</th>
                <th className="py-2 pl-2">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
              {shifts.map((sh) => (
                <tr key={sh.id}>
                  <td className="py-2 pr-2 font-mono font-bold">{sh.id}</td>
                  <td className="py-2 px-2 text-[var(--text-muted)]">{sh.date}</td>
                  <td className="py-2 px-2 font-medium">{sh.operatorName}</td>
                  <td className="py-2 px-2 text-right">{formatPkr(sh.expectedCash)}</td>
                  <td className="py-2 px-2 text-right font-semibold">{formatPkr(sh.countedCash)}</td>
                  <td
                    className={`py-2 px-2 text-right font-bold ${
                      sh.variance === 0
                        ? 'text-[var(--accent-emerald)]'
                        : 'text-[var(--accent-coral)]'
                    }`}
                  >
                    {formatPkr(sh.variance)}
                  </td>
                  <td className="py-2 pl-2 text-[var(--text-muted)]">{sh.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
