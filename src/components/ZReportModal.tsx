import React, { useEffect } from 'react';
import { Printer, X } from '@phosphor-icons/react';
import type { ExpenseRecord, ShiftClosing } from '../schemas/erpSchemas';
import type { CashDrawerSummary } from '../engine/ledger';
import { isEditableTarget } from '../utils/keyboard';
import { fmtNum } from '../utils/format';

interface ZReportModalProps {
  shift: ShiftClosing | null;
  drawer: CashDrawerSummary;
  expenses: ExpenseRecord[];
  onClose: () => void;
}

export const ZReportModal: React.FC<ZReportModalProps> = ({
  shift,
  drawer,
  expenses,
  onClose,
}) => {
  useEffect(() => {
    if (!shift) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (!isEditableTarget(e.target) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        window.print();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shift, onClose]);

  if (!shift) return null;

  const dayExpenses = expenses.filter((ex) => ex.date === shift.date && ex.method === 'Cash');
  const dayExpensesTotal = dayExpenses.reduce((s, ex) => s + ex.amount, 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Shift Z-Report ${shift.id}`}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md cadra-card overflow-hidden animate-[modalIn_180ms_ease-out]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between no-print">
          <span className="text-[13px] font-bold text-[var(--text-primary)]">
            80mm Thermal Shift Z-Report · {shift.id}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-crimson)] text-white text-[11px] font-semibold cursor-pointer btn-press"
            >
              <Printer size={13} />
              <span>Print [P]</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Z-Report"
              className="w-7 h-7 rounded-full bg-[var(--bg-surface-subtle)] flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--brand-crimson)] hover:text-white cursor-pointer"
            >
              <X size={14} weight="bold" />
            </button>
          </div>
        </div>

        <div className="p-4 bg-[#e5e7eb] flex justify-center">
          <div
            id="umair-zreport-sheet"
            className="w-[302px] bg-white text-[#181b20] p-4 border border-[#d1d5db] font-mono text-[11px] space-y-2.5"
          >
            <div className="text-center border-b-2 border-[#181b20] pb-2">
              <div className="font-bold text-[12.5px] text-[#181b20]">
                UMAIR AUTOS &middot; KARACHI
              </div>
              <div className="text-[9px] text-[#68707d]">
                Madina Plaza, Shop # G-11, M.A. Jinnah Rd
              </div>
              <div className="mt-1 py-0.5 bg-[#181b20] text-[#ebd080] text-[10px] font-bold uppercase tracking-wider">
                DAILY Z-REPORT
              </div>
            </div>

            <div className="space-y-0.5 border-b border-dashed border-[#6b7280] pb-2 text-[10.5px]">
              <div className="flex justify-between">
                <span>Shift ID:</span>
                <strong>{shift.id}</strong>
              </div>
              <div className="flex justify-between">
                <span>Date:</span>
                <span>{shift.date}</span>
              </div>
              <div className="flex justify-between">
                <span>Operator:</span>
                <strong className="truncate max-w-[165px]">{shift.operatorName}</strong>
              </div>
            </div>

            <div className="space-y-1 border-b border-dashed border-[#6b7280] pb-2 tabular-nums text-[10.5px]">
              <div className="font-bold text-[#0f2a4d] uppercase text-[9.5px]">
                Cash &amp; Bank Reconciliation
              </div>
              <div className="flex justify-between">
                <span>Cash Inflows:</span>
                <span>Rs {fmtNum(drawer.cashInflows)}</span>
              </div>
              <div className="flex justify-between">
                <span>Cash Expenses ({dayExpenses.length} on date):</span>
                <span className="text-[#c62828]">-Rs {fmtNum(dayExpensesTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Bank Balance:</span>
                <span>Rs {fmtNum(shift.bankTotal)}</span>
              </div>
            </div>

            <div className="space-y-1 tabular-nums text-[11px] border-b border-dashed border-[#6b7280] pb-2">
              <div className="flex justify-between">
                <span>Expected Drawer:</span>
                <strong>Rs {fmtNum(shift.expectedCash)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Physical Counted:</span>
                <strong>Rs {fmtNum(shift.countedCash)}</strong>
              </div>
              <div
                className={`flex justify-between font-bold p-1 border ${
                  shift.variance === 0
                    ? 'bg-[#f3f4f6] border-[#111827]'
                    : 'bg-[#fef2f2] border-[#c62828] text-[#c62828]'
                }`}
              >
                <span>VARIANCE:</span>
                <span>
                  {shift.variance > 0 ? '+' : ''}Rs {fmtNum(shift.variance)}
                </span>
              </div>
              {shift.note && <div className="text-[9.5px] italic text-[#4b5563]">Note: {shift.note}</div>}
            </div>

            <div className="pt-4 flex justify-between gap-4 text-[9px] text-center">
              <div className="flex-1 border-t border-[#111827] pt-1 font-bold">Cashier Sign</div>
              <div className="flex-1 border-t border-[#111827] pt-1 font-bold">Owner Sign</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
