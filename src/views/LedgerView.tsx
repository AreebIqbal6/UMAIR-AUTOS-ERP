import React, { useMemo, useState } from 'react';
import {
  Bank,
  BookOpen,
  CalendarBlank,
  Coins,
  FilePdf,
  PencilSimple,
  Plus,
  ShareNetwork,
  Trash,
  UserPlus,
  WhatsappLogo,
} from '@phosphor-icons/react';
import { ExpenseRecord, GodamId, isMainAdmin, LedgerEntry } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { getProductMaxSellingPrice } from '../engine/inventory';
import {
  computeCashDrawerSummary,
  computeCashFlowTransactions,
  computeCustomerBalance,
  computePartyRunningStatement,
  computeSupplierBalance,
  computeSupplierRunningStatement,
} from '../engine/ledger';
import {
  exportCashFlowPdf,
  exportPartyLedgerPdf,
  exportSupplierLedgerPdf,
  sharePartyLedgerPdf,
  shareSupplierLedgerPdf,
} from '../utils/exportPdf';
import { buildWhatsAppUrl, generateLedgerWhatsAppText } from '../utils/whatsapp';
import { PartyPaymentDots } from '../components/ActivityDotMatrix';
import { DataTable, ErpColumnDef } from '../components/DataTable';
import { DatePickerInput } from '../components/DatePickerInput';
import { ProductSearchCombobox, SearchableSelect } from '../components/ProductSearchCombobox';
import { QuickCreateType } from '../components/QuickCreateModals';
import { SlidingTabs } from '../components/SlidingTabs';
import { AmountInWordsHint } from '../components/AmountInWordsHint';
import { getKarachiTodayIso } from '../utils/date';
import { fmtNum, formatVoucherId } from '../utils/format';

export const LedgerView: React.FC<{
  initialPartyId?: string;
  initialTab?: 'flow' | 'receivables' | 'payables';
  onOpenQuickModal?: (modal: QuickCreateType) => void;
  onOpenInvoice?: (invoiceId: string) => void;
  onShowToast: (msg: string) => void;
}> = ({ initialPartyId = 'ALL', initialTab, onOpenQuickModal, onOpenInvoice, onShowToast }) => {
  const {
    warehouses,
    brandConfigs,
    products,
    customers,
    suppliers,
    invoices,
    ledgerEntries,
    expenses,
    openingCash,
    openingBank,
    openingPayable,
    operatorRole,
    recordPayment,
    recordSupplierPayment,
    recordExpense,
    recordLedgerAdjustment,
    processInvoiceReturn,
    addCustomer,
    updateSupplier,
    deleteSupplier,
  } = useErpStore();
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [editSupName, setEditSupName] = useState('');
  const [editSupCity, setEditSupCity] = useState('');
  const [editSupPhone, setEditSupPhone] = useState('');

  const [ledgerTab, setLedgerTab] = useState<'flow' | 'receivables' | 'payables'>(
    initialTab ?? (initialPartyId !== 'ALL' ? 'receivables' : 'flow')
  );
  const [selectedPartyId, setSelectedPartyId] = useState<string>(initialPartyId);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('ALL');
  const [flowPreset, setFlowPreset] = useState<'all' | 'today' | '7d' | 'month' | 'custom'>('all');
  const [flowFromDate, setFlowFromDate] = useState<string>('');
  const [flowToDate, setFlowToDate] = useState<string>('');
  const [khataFromDate, setKhataFromDate] = useState<string>('');
  const [khataToDate, setKhataToDate] = useState<string>('');
  const [supFromDate, setSupFromDate] = useState<string>('');
  const [supToDate, setSupToDate] = useState<string>('');
  const [expMethod, setExpMethod] = useState<'Cash' | 'Bank'>('Bank');
  const [adjType, setAdjType] = useState<'' | 'Loan' | 'Cash Reversal'>('');
  const [adjMethod, setAdjMethod] = useState<'' | 'Cash' | 'Bank'>('');
  const [adjAmount, setAdjAmount] = useState<string>('');
  const [adjNotes, setAdjNotes] = useState<string>('');
  const [khataActionMode, setKhataActionMode] = useState<'payment' | 'return' | 'adjustment'>('payment');
  const [retWalkInName, setRetWalkInName] = useState<string>('');
  const [retProductId, setRetProductId] = useState<string>('');
  const [retGodam, setRetGodam] = useState<GodamId>('');
  const [retQty, setRetQty] = useState<string>('');
  const [retUnitAmount, setRetUnitAmount] = useState<string>('');
  const [retRefundMethod, setRetRefundMethod] = useState<'' | 'Ledger' | 'Cash' | 'Bank'>('');
  const [retIsLeak, setRetIsLeak] = useState<boolean>(true);
  const [retReason, setRetReason] = useState<string>('');
  const [payCustomerId, setPayCustomerId] = useState(
    initialPartyId !== 'ALL' ? initialPartyId : ''
  );
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'' | 'Cash' | 'Bank'>('');
  const [payType, setPayType] = useState<'' | 'Payment' | 'Advance'>('');
  const [payDate, setPayDate] = useState(() => getKarachiTodayIso());
  const [payNote, setPayNote] = useState('');

  const [bankExpTitle, setBankExpTitle] = useState('');
  const [bankExpCategory, setBankExpCategory] =
    useState<ExpenseRecord['category']>('Rent & Overhead');
  const [bankExpAmount, setBankExpAmount] = useState('');
  const [bankExpDate, setBankExpDate] = useState(() => getKarachiTodayIso());

  const [newCustName, setNewCustName] = useState('');
  const [newCustCity, setNewCustCity] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustOpening, setNewCustOpening] = useState('');

  const [supPayId, setSupPayId] = useState('');
  const [supPayAmount, setSupPayAmount] = useState('');
  const [supPayMethod, setSupPayMethod] = useState<'' | 'Cash' | 'Bank'>('');
  const [supPayDate, setSupPayDate] = useState(() => getKarachiTodayIso());
  const [supPayNote, setSupPayNote] = useState('');

  const drawer = useMemo(
    () => computeCashDrawerSummary(openingCash, openingBank, ledgerEntries, expenses),
    [openingCash, openingBank, ledgerEntries, expenses]
  );

  const allCashFlowTx = useMemo(
    () => computeCashFlowTransactions(openingCash, openingBank, ledgerEntries, expenses),
    [openingCash, openingBank, ledgerEntries, expenses]
  );

  const effectiveFlowRange = useMemo(() => {
    const today = getKarachiTodayIso();
    if (flowPreset === 'today') return { from: today, to: today };
    if (flowPreset === '7d') {
      const d = new Date(`${today}T00:00:00`);
      d.setDate(d.getDate() - 6);
      return { from: d.toISOString().slice(0, 10), to: today };
    }
    if (flowPreset === 'month') {
      return { from: `${today.slice(0, 7)}-01`, to: today };
    }
    if (flowPreset === 'custom') {
      return { from: flowFromDate, to: flowToDate };
    }
    return { from: '', to: '' };
  }, [flowPreset, flowFromDate, flowToDate]);

  const filteredCashFlowTx = useMemo(() => {
    const { from, to } = effectiveFlowRange;
    return allCashFlowTx.filter((tx) => {
      if (from && tx.date < from) return false;
      if (to && tx.date > to) return false;
      return true;
    });
  }, [allCashFlowTx, effectiveFlowRange]);

  const cashFlowPeriodTotals = useMemo(
    () =>
      filteredCashFlowTx.reduce(
        (acc, tx) => ({
          cashIn: acc.cashIn + tx.cashIn,
          cashOut: acc.cashOut + tx.cashOut,
          bankIn: acc.bankIn + tx.bankIn,
          bankOut: acc.bankOut + tx.bankOut,
        }),
        { cashIn: 0, cashOut: 0, bankIn: 0, bankOut: 0 }
      ),
    [filteredCashFlowTx]
  );

  const selectedCustomer = useMemo(
    () =>
      ledgerTab === 'receivables' && selectedPartyId !== 'ALL'
        ? customers.find((c) => c.id === selectedPartyId) ?? null
        : null,
    [ledgerTab, selectedPartyId, customers]
  );

  const partyStatement = useMemo(() => {
    if (!selectedCustomer) return null;
    return computePartyRunningStatement(selectedCustomer, ledgerEntries, {
      startDate: khataFromDate || undefined,
      endDate: khataToDate || undefined,
    });
  }, [selectedCustomer, ledgerEntries, khataFromDate, khataToDate]);

  const balances = useMemo(
    () => customers.map((c) => ({ customer: c, ...computeCustomerBalance(c, ledgerEntries) })),
    [customers, ledgerEntries]
  );

  const totalReceivable = balances.reduce((s, b) => s + b.netReceivable, 0);
  const totalAdvance = balances.reduce((s, b) => s + b.advanceCredit, 0);

  const supplierBalances = useMemo(
    () => suppliers.map((s) => ({ supplier: s, ...computeSupplierBalance(s, ledgerEntries) })),
    [suppliers, ledgerEntries]
  );

  const totalSupplierPayable = useMemo(() => {
    const partyPayables = supplierBalances.reduce((sum, b) => sum + b.netPayable, 0);
    return suppliers.length > 0 ? partyPayables : openingPayable;
  }, [supplierBalances, suppliers.length, openingPayable]);

  const selectedSupplier = useMemo(
    () =>
      ledgerTab === 'payables' && selectedSupplierId !== 'ALL'
        ? suppliers.find((s) => s.id === selectedSupplierId) ?? null
        : null,
    [ledgerTab, selectedSupplierId, suppliers]
  );

  const supplierStatement = useMemo(() => {
    if (!selectedSupplier) return null;
    return computeSupplierRunningStatement(selectedSupplier, ledgerEntries, {
      startDate: supFromDate || undefined,
      endDate: supToDate || undefined,
    });
  }, [selectedSupplier, ledgerEntries, supFromDate, supToDate]);

  const customerSelectOptions = useMemo(
    () =>
      customers
        .filter((c) => !c.isWalking)
        .map((c) => ({ value: c.id, label: `${c.name} (${c.city})`, sub: c.phone })),
    [customers]
  );

  const allCustomerSelectOptions = useMemo(
    () => customers.map((c) => ({ value: c.id, label: `${c.name} (${c.city})`, sub: c.phone })),
    [customers]
  );

  const supplierSelectOptions = useMemo(
    () => suppliers.map((s) => ({ value: s.id, label: `${s.vendorName} (${s.city})`, sub: s.phone })),
    [suppliers]
  );

  const resolveInvoiceId = (ref?: string): string | null => {
    if (!ref) return null;
    const match = invoices.find((inv) => inv.id === ref);
    return match?.id ?? null;
  };

  const visibleEntries = useMemo(() => {
    if (ledgerTab === 'payables') {
      if (selectedSupplierId !== 'ALL') {
        return ledgerEntries.filter((e) => e.partyId === selectedSupplierId);
      }
      const combined: LedgerEntry[] = [];
      for (const sup of suppliers) {
        const stmt = computeSupplierRunningStatement(sup, ledgerEntries);
        for (const r of stmt.rows) {
          combined.push(r.entry);
        }
      }
      return combined.sort(
        (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
      );
    }
    return selectedPartyId === 'ALL'
      ? ledgerEntries.filter((e) => e.partyType !== 'Supplier')
      : ledgerEntries.filter((e) => e.partyId === selectedPartyId);
  }, [ledgerEntries, ledgerTab, selectedPartyId, selectedSupplierId, suppliers]);

  const ledgerColumns = useMemo<ErpColumnDef<LedgerEntry>[]>(
    () => [
      {
        accessorKey: 'date',
        header: 'Date',
        cell: ({ row }) => <span className="text-[var(--text-muted)]">{row.original.date}</span>,
      },
      {
        accessorKey: 'partyName',
        header: 'Party',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[var(--text-primary)]">{row.original.partyName}</div>
            <div className="text-[11px] text-[var(--text-muted)]">{row.original.note}</div>
          </div>
        ),
      },
      {
        accessorKey: 'entryType',
        header: 'Type · Method',
        cell: ({ row }) => (
          <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-muted)] text-[10.5px] font-medium">
            {row.original.entryType} · {row.original.method}
          </span>
        ),
      },
      {
        accessorKey: 'debit',
        header: 'Debit (Bill)',
        cell: ({ row }) => (
          <div className="text-right font-medium text-[var(--text-primary)]">
            {row.original.debit > 0 ? `Rs ${fmtNum(row.original.debit)}` : '—'}
          </div>
        ),
      },
      {
        accessorKey: 'credit',
        header: 'Credit (Paid)',
        cell: ({ row }) => (
          <div className="text-right font-semibold text-[var(--accent-emerald)]">
            {row.original.credit > 0 ? `Rs ${fmtNum(row.original.credit)}` : '—'}
          </div>
        ),
      },
    ],
    []
  );

  const handlePayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCustomerId || !payMethod || !payType || !payAmount) {
      onShowToast('Select customer, method, entry type, and amount first.');
      return;
    }
    const res = recordPayment({
      customerId: payCustomerId,
      amount: Number(payAmount),
      method: payMethod,
      entryType: payType,
      date: payDate,
      note: payNote,
    });
    if (res.ok) {
      onShowToast(res.message);
      setPayAmount('');
      setPayNote('');
    } else {
      onShowToast(res.error);
    }
  };

  const handleAddCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addCustomer(newCustName, newCustCity, Number(newCustOpening) || 0, newCustPhone);
    if (res.ok) {
      onShowToast(res.message);
      setNewCustName('');
      setNewCustCity('');
      setNewCustPhone('');
      setNewCustOpening('');
    } else {
      onShowToast(res.error);
    }
  };

  const handleSupplierPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supPayId || !supPayMethod || !supPayAmount) {
      onShowToast('Select supplier, payment channel, and amount first.');
      return;
    }
    const res = recordSupplierPayment({
      supplierId: supPayId,
      amount: Number(supPayAmount),
      method: supPayMethod,
      date: supPayDate,
      note: supPayNote,
    });
    if (res.ok) {
      onShowToast(res.message);
      setSupPayAmount('');
      setSupPayNote('');
    } else {
      onShowToast(res.error);
    }
  };

  const handleBankExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const res = recordExpense({
      title: bankExpTitle,
      category: bankExpCategory,
      amount: Number(bankExpAmount),
      method: expMethod,
      date: bankExpDate,
    });
    if (res.ok) {
      onShowToast(res.message);
      setBankExpTitle('');
      setBankExpAmount('');
    } else {
      onShowToast(res.error);
    }
  };

  const handleLedgerAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCustomerId || !adjType || !adjMethod || !adjAmount) {
      onShowToast('Select customer, adjustment type, channel, and amount first.');
      return;
    }
    const res = recordLedgerAdjustment({
      customerId: payCustomerId,
      entryType: adjType,
      method: adjMethod,
      amount: Number(adjAmount),
      date: payDate,
      note: adjNotes.trim() || `${adjType} issued to party`,
    });
    if (res.ok) {
      onShowToast(res.message);
      setAdjAmount('');
      setAdjNotes('');
    } else {
      onShowToast(res.error);
    }
  };

  const selectedReturnCustomer = customers.find((c) => c.id === payCustomerId);
  const selectedReturnProd = products.find((p) => p.id === retProductId);
  const selectedReturnMaxSold = selectedReturnProd
    ? getProductMaxSellingPrice(invoices, selectedReturnProd)
    : 0;
  const parsedRetRate = Number(retUnitAmount) || 0;
  const returnRateMismatch =
    Boolean(selectedReturnProd) &&
    retUnitAmount.trim() !== '' &&
    selectedReturnMaxSold > 0 &&
    parsedRetRate !== selectedReturnMaxSold;

  const handleStandaloneReturn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCustomerId || !retProductId || !retGodam || !retQty || !retUnitAmount || !retRefundMethod) {
      onShowToast('Select party, product, godown, qty, return rate, and refund mode first.');
      return;
    }
    if (selectedReturnCustomer?.isWalking && !retWalkInName.trim()) {
      onShowToast('Enter Walk-In customer name for return tracking.');
      return;
    }
    const res = processInvoiceReturn({
      customerId: payCustomerId,
      walkInName: selectedReturnCustomer?.isWalking ? retWalkInName.trim() : undefined,
      productId: retProductId,
      godam: retGodam,
      qty: Math.max(1, Number(retQty) || 1),
      returnUnitAmount: parsedRetRate,
      refundMethod: retRefundMethod,
      date: payDate,
      reason: retReason.trim() || 'Customer return',
      isLeak: retIsLeak,
    });
    if (res.ok) {
      onShowToast(res.message);
      setRetProductId('');
      setRetGodam('');
      setRetQty('');
      setRetUnitAmount('');
      setRetRefundMethod('');
      setRetReason('');
      setRetWalkInName('');
    } else {
      onShowToast(res.error);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingTabs
          variant="sub-tabs"
          activeId={ledgerTab}
          onChange={setLedgerTab}
          items={[
            { id: 'flow', label: 'Cash Flow Statement' },
            { id: 'receivables', label: 'Customer Khata', badge: customers.length },
            { id: 'payables', label: 'Supplier Khata', badge: suppliers.length },
          ]}
        />

        {onOpenQuickModal && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenQuickModal('customer')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-crimson)] text-white text-[11.5px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              <UserPlus size={13} weight="bold" />
              <span>+ Add Customer</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenQuickModal('supplier')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              <Plus size={13} weight="bold" />
              <span>+ Add Supplier</span>
            </button>
          </div>
        )}
      </div>

      {/* 4 Unambiguous Financial Clarity Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setLedgerTab('flow')}
          className="cadra-kpi-hero p-5 text-left cursor-pointer hover:ring-2 hover:ring-[var(--brand-gold)]/50 transition-[box-shadow,transform] active:scale-[0.99]"
        >
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-kpi-hero-muted)]">
            <Coins size={14} /> Cash in Drawer Now
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums mt-1.5">
            Rs {fmtNum(drawer.cashInDrawer)}
          </div>
          <div className="text-[11px] text-[var(--text-kpi-hero-muted)] mt-1 tabular-nums">
            View Cash Flow Statement &gt;
          </div>
        </button>

        <button
          type="button"
          onClick={() => setLedgerTab('flow')}
          className="cadra-kpi-accent p-5 text-left cursor-pointer hover:ring-2 hover:ring-[var(--brand-gold)]/50 transition-[box-shadow,transform] active:scale-[0.99]"
        >
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-kpi-accent-muted)]">
            <Bank size={14} /> Bank Balance
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums mt-1.5">
            Rs {fmtNum(drawer.bankBalance)}
          </div>
          <div className="text-[11px] text-[var(--text-kpi-accent-muted)] mt-1 tabular-nums">
            In Rs {fmtNum(drawer.bankInflows)} − Out Rs{' '}
            {fmtNum(drawer.bankExpenses + drawer.customerBankOutflows)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setLedgerTab('receivables')}
          className="cadra-card p-5 text-left cursor-pointer hover:border-[var(--brand-gold)] transition-[border-color,transform] active:scale-[0.99]"
        >
          <div className="text-[12px] text-[var(--text-secondary)]">Customers Owe You</div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--accent-emerald)] tabular-nums mt-1.5">
            Rs {fmtNum(totalReceivable)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
            Advances held: Rs {fmtNum(totalAdvance)} · Open Khata &gt;
          </div>
        </button>

        <button
          type="button"
          onClick={() => setLedgerTab('payables')}
          className="cadra-card p-5 text-left cursor-pointer hover:border-[var(--brand-crimson)] transition-[border-color,transform] active:scale-[0.99]"
        >
          <div className="text-[12px] text-[var(--text-secondary)]">You Owe Suppliers</div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--brand-crimson)] tabular-nums mt-1.5">
            Rs {fmtNum(totalSupplierPayable)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
            {suppliers.length} supplier account{suppliers.length === 1 ? '' : 's'} · View &gt;
          </div>
        </button>
      </div>

      {ledgerTab === 'flow' && (
        <div className="space-y-4">
          <section className="cadra-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="inline-flex items-center gap-2 text-[14.5px] font-bold maxim-bar text-[var(--text-primary)] m-0">
                  <CalendarBlank size={16} />
                  <span>Cash Flow Statement Filter</span>
                </h2>
                <p className="text-[11.5px] text-[var(--text-muted)] m-0 mt-0.5">
                  Every Cash &amp; Bank inflow, outflow, and expense listed individually by date
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                  Total Liquid: <strong>Rs {fmtNum(drawer.totalLiquid)}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void exportCashFlowPdf({
                      transactions: filteredCashFlowTx,
                      cashInHand: drawer.cashInDrawer,
                      bankBalance: drawer.bankBalance,
                      rangeLabel:
                        flowPreset === 'custom'
                          ? `${flowFromDate || 'Start'} to ${flowToDate || 'Today'}`
                          : flowPreset.toUpperCase(),
                    });
                    onShowToast('Downloaded Cash Flow Statement PDF');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--brand-crimson)] text-white text-[11px] font-semibold cursor-pointer btn-press"
                >
                  <FilePdf size={13} weight="bold" />
                  <span>Cash Flow PDF</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
              {(
                [
                  { id: 'all', label: 'All Dates' },
                  { id: 'today', label: 'Today' },
                  { id: '7d', label: 'Last 7 Days' },
                  { id: 'month', label: 'This Month' },
                  { id: 'custom', label: 'Custom Range' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setFlowPreset(preset.id)}
                  className={`px-3 py-1.5 rounded-full font-semibold cursor-pointer transition-colors ${
                    flowPreset === preset.id
                      ? 'bg-[var(--brand-navy)] text-white'
                      : 'bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}

              {flowPreset === 'custom' && (
                <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                  <DatePickerInput
                    value={flowFromDate}
                    onChange={setFlowFromDate}
                    placeholder="From YYYY-MM-DD"
                    allowClear
                    ariaLabel="Cash flow from date"
                    className="w-36"
                  />
                  <span className="text-[var(--text-muted)]">to</span>
                  <DatePickerInput
                    value={flowToDate}
                    onChange={setFlowToDate}
                    placeholder="To YYYY-MM-DD"
                    allowClear
                    ariaLabel="Cash flow to date"
                    className="w-36"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 text-[11.5px] tabular-nums">
              <div className="rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] px-3 py-2">
                <div className="text-[10px] uppercase tracking-[0.04em] text-[var(--text-muted)]">Period Cash In</div>
                <div className="text-[14px] font-bold text-[var(--accent-emerald)] mt-0.5">
                  +Rs {fmtNum(cashFlowPeriodTotals.cashIn)}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] px-3 py-2">
                <div className="text-[10px] uppercase tracking-[0.04em] text-[var(--text-muted)]">Period Cash Out</div>
                <div className="text-[14px] font-bold text-[var(--brand-crimson)] mt-0.5">
                  −Rs {fmtNum(cashFlowPeriodTotals.cashOut)}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] px-3 py-2">
                <div className="text-[10px] uppercase tracking-[0.04em] text-[var(--text-muted)]">Period Bank In</div>
                <div className="text-[14px] font-bold text-[var(--accent-emerald)] mt-0.5">
                  +Rs {fmtNum(cashFlowPeriodTotals.bankIn)}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] px-3 py-2">
                <div className="text-[10px] uppercase tracking-[0.04em] text-[var(--text-muted)]">Period Bank Out</div>
                <div className="text-[14px] font-bold text-[var(--brand-crimson)] mt-0.5">
                  −Rs {fmtNum(cashFlowPeriodTotals.bankOut)}
                </div>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-8 cadra-card p-5 overflow-x-auto">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-[13.5px] font-bold text-[var(--text-primary)] m-0">
                  Cash &amp; Bank Transaction Statement ({filteredCashFlowTx.length} entries)
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[9.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                      <th className="py-2 pr-1.5 whitespace-nowrap">Date</th>
                      <th className="py-2 pr-1.5 whitespace-nowrap">Voucher</th>
                      <th className="py-2 pr-1.5">Party / Details</th>
                      <th className="py-2 pr-1.5 whitespace-nowrap">Mode</th>
                      <th className="py-2 pr-1.5 text-right whitespace-nowrap">Cash In</th>
                      <th className="py-2 pr-1.5 text-right whitespace-nowrap">Cash Out</th>
                      <th className="py-2 pr-1.5 text-right whitespace-nowrap">Bank In</th>
                      <th className="py-2 pr-1.5 text-right whitespace-nowrap">Bank Out</th>
                      <th className="py-2 pr-1.5 text-right whitespace-nowrap">Cash Bal</th>
                      <th className="py-2 text-right whitespace-nowrap">Bank Bal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                    {[...filteredCashFlowTx].reverse().map((tx) => {
                      const invId = resolveInvoiceId(tx.refLabel);
                      const shortRef = formatVoucherId(tx.refLabel);
                      return (
                      <tr key={tx.id}>
                        <td className="py-2 pr-1.5 text-[var(--text-muted)] whitespace-nowrap">{tx.date}</td>
                        <td className="py-2 pr-1.5 font-mono text-[10px] text-[var(--text-secondary)] whitespace-nowrap" title={tx.refLabel}>
                          {invId && onOpenInvoice ? (
                            <button
                              type="button"
                              onClick={() => onOpenInvoice(invId)}
                              className="text-[var(--brand-crimson)] font-semibold hover:underline cursor-pointer"
                            >
                              {shortRef}
                            </button>
                          ) : (
                            shortRef
                          )}
                        </td>
                        <td className="py-2 pr-1.5">
                          <div className="font-semibold text-[var(--text-primary)]">{tx.partyOrTitle}</div>
                          <div className="text-[10px] text-[var(--text-muted)]">{tx.typeLabel}</div>
                        </td>
                        <td className="py-2 pr-1.5 whitespace-nowrap">
                          <span className="px-1.5 py-0.5 rounded-full bg-[var(--bg-surface-muted)] text-[10px] font-semibold">
                            {tx.method}
                          </span>
                        </td>
                        <td className="py-2 pr-1.5 text-right text-[var(--accent-emerald)] font-semibold whitespace-nowrap">
                          {tx.cashIn > 0 ? `+Rs ${fmtNum(tx.cashIn)}` : '—'}
                        </td>
                        <td className="py-2 pr-1.5 text-right text-[var(--brand-crimson)] whitespace-nowrap">
                          {tx.cashOut > 0 ? `−Rs ${fmtNum(tx.cashOut)}` : '—'}
                        </td>
                        <td className="py-2 pr-1.5 text-right text-[var(--accent-emerald)] font-semibold whitespace-nowrap">
                          {tx.bankIn > 0 ? `+Rs ${fmtNum(tx.bankIn)}` : '—'}
                        </td>
                        <td className="py-2 pr-1.5 text-right text-[var(--brand-crimson)] whitespace-nowrap">
                          {tx.bankOut > 0 ? `−Rs ${fmtNum(tx.bankOut)}` : '—'}
                        </td>
                        <td className="py-2 pr-1.5 text-right font-semibold text-[var(--text-primary)] whitespace-nowrap">
                          Rs {fmtNum(tx.runningCash)}
                        </td>
                        <td className="py-2 text-right font-semibold text-[var(--accent-blue)] whitespace-nowrap">
                          Rs {fmtNum(tx.runningBank)}
                        </td>
                      </tr>
                      );
                    })}
                    {filteredCashFlowTx.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-6 text-center text-[var(--text-muted)]">
                          No cash or bank transactions match this date filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <form onSubmit={handleBankExpense} className="lg:col-span-4 cadra-card p-5 space-y-3 text-[12px]">
              <div className="inline-flex items-center gap-2 text-[13.5px] font-bold maxim-bar text-[var(--text-primary)]">
                <Bank size={15} />
                <span>Record Expense (Cash or Bank)</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
                {(['Cash', 'Bank'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setExpMethod(m)}
                    className={`py-1.5 rounded-lg text-[11.5px] font-semibold cursor-pointer transition-colors ${
                      expMethod === m
                        ? 'bg-[var(--brand-navy)] text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {m === 'Cash' ? 'Cash Drawer' : 'Bank Account'}
                  </button>
                ))}
              </div>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Description
                </span>
                <input
                  type="text"
                  required
                  value={bankExpTitle}
                  onChange={(e) => setBankExpTitle(e.target.value)}
                  placeholder={expMethod === 'Cash' ? 'e.g. Tea, rickshaw freight, daily labor' : 'e.g. Shop rent IBFT, KE industrial bill'}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block col-span-2">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    Category
                  </span>
                  <select
                    value={bankExpCategory}
                    onChange={(e) => setBankExpCategory(e.target.value as ExpenseRecord['category'])}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    <option value="Rent & Overhead">Rent &amp; Overhead</option>
                    <option value="Electricity & Fuel">Electricity &amp; Fuel</option>
                    <option value="Factory Labor">Factory Labor</option>
                    <option value="Freight & Cartage">Freight &amp; Cartage</option>
                    <option value="Materials & Consumables">Materials &amp; Consumables</option>
                  </select>
                </label>
                <label className="block">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    Amount (Rs)
                  </span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={bankExpAmount}
                    onChange={(e) => setBankExpAmount(e.target.value)}
                    placeholder="25000"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                  />
                  <AmountInWordsHint value={bankExpAmount} />
                </label>
                <div className="block">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    Date
                  </span>
                  <DatePickerInput
                    value={bankExpDate}
                    onChange={setBankExpDate}
                    ariaLabel="Expense date"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press"
              >
                {expMethod === 'Cash' ? 'Deduct from Cash Drawer' : 'Deduct from Bank Account'}
              </button>
            </form>
          </div>
        </div>
      )}

      {ledgerTab !== 'flow' && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Balances & Entry Forms */}
        <div className="lg:col-span-5 min-w-0 space-y-4">
          {ledgerTab === 'receivables' ? (
            <>
              <section className="cadra-card p-5">
                <h3 className="maxim-bar text-[14px] font-bold text-[var(--text-primary)] mb-3">
                  Party Balances &amp; Activity Dots
                </h3>
                <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
                  <button
                    type="button"
                    onClick={() => setSelectedPartyId('ALL')}
                    className={`w-full py-2 px-2 -mx-2 rounded-lg text-left flex justify-between cursor-pointer ${
                      selectedPartyId === 'ALL' ? 'bg-[var(--bg-surface-subtle)] font-semibold' : ''
                    }`}
                  >
                    <span>All Customer Accounts</span>
                    <span className="tabular-nums">Rs {fmtNum(totalReceivable)}</span>
                  </button>
                  {balances.map((b) => {
                    const cust = customers.find((c) => c.id === b.partyId);
                    const waLedgerUrl = buildWhatsAppUrl(
                      generateLedgerWhatsAppText({
                        partyName: b.partyName,
                        city: cust?.city ?? 'Local',
                        totalBilled: b.totalBilled,
                        totalPaid: b.totalPaid,
                        netReceivable: b.netReceivable,
                        advanceCredit: b.advanceCredit,
                      })
                    );
                    return (
                      <div
                        key={b.partyId}
                        className={`py-2 px-2 -mx-2 rounded-lg flex items-center justify-between gap-2 ${
                          selectedPartyId === b.partyId ? 'bg-[var(--bg-surface-subtle)]' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPartyId(b.partyId);
                            if (!cust?.isWalking) setPayCustomerId(b.partyId);
                          }}
                          className="flex-1 text-left flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="space-y-1">
                            <div className="font-semibold text-[var(--text-primary)]">{b.partyName}</div>
                            <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                              Billed Rs {fmtNum(b.totalBilled)} · Paid Rs {fmtNum(b.totalPaid)}
                            </div>
                            <PartyPaymentDots partyId={b.partyId} entries={ledgerEntries} />
                          </div>
                          <div className="text-right tabular-nums">
                            {b.advanceCredit > 0 ? (
                              <span className="text-[11.5px] font-semibold text-[var(--accent-emerald)]">
                                Adv Rs {fmtNum(b.advanceCredit)}
                              </span>
                            ) : (
                              <span
                                className={`text-[12px] font-semibold ${
                                  b.netReceivable > 0 ? 'text-[var(--brand-crimson)]' : 'text-[var(--text-muted)]'
                                }`}
                              >
                                Rs {fmtNum(b.netReceivable)}
                              </span>
                            )}
                          </div>
                        </button>
                        {!cust?.isWalking && (
                          <a
                            href={waLedgerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Send ${b.partyName} statement on WhatsApp`}
                            aria-label={`Send ${b.partyName} statement on WhatsApp`}
                            className="w-8 h-8 rounded-full bg-[var(--brand-whatsapp)]/15 text-[var(--accent-emerald)] hover:bg-[var(--brand-whatsapp)]/30 flex items-center justify-center shrink-0 no-print"
                          >
                            <WhatsappLogo size={15} weight="fill" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              <div className="cadra-card p-5 space-y-3 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 text-[13.5px] font-bold maxim-bar text-[var(--text-primary)]">
                    <Plus size={15} />
                    <span>
                      {khataActionMode === 'payment'
                        ? 'Record Payment / Advance'
                        : khataActionMode === 'return'
                        ? 'Return Goods (Wapsi / Claim)'
                        : 'Misc Loan / Cash Reversal'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1 p-0.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => setKhataActionMode('payment')}
                      className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                        khataActionMode === 'payment'
                          ? 'bg-[var(--brand-crimson)] text-white'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Receipt
                    </button>
                    {isMainAdmin(operatorRole) && (
                      <button
                        type="button"
                        onClick={() => setKhataActionMode('return')}
                        className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                          khataActionMode === 'return'
                            ? 'bg-[var(--accent-amber)] text-white'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        Return Goods
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setKhataActionMode('adjustment')}
                      className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                        khataActionMode === 'adjustment'
                          ? 'bg-[var(--brand-navy)] text-white'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Loan / Reversal
                    </button>
                  </div>
                </div>

                {khataActionMode === 'payment' ? (
                  <form onSubmit={handlePayment} className="space-y-3">
                {(() => {
                  const activeBal = balances.find((x) => x.partyId === payCustomerId)?.netReceivable ?? 0;
                  if (activeBal <= 0) return null;
                  return (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-[var(--text-muted)] font-medium">Quick Fill:</span>
                      <button
                        type="button"
                        onClick={() => setPayAmount(String(activeBal))}
                        className="px-2 py-0.5 rounded-full bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)] font-semibold cursor-pointer tabular-nums"
                      >
                        Full Due (Rs {fmtNum(activeBal)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayAmount(String(Math.round(activeBal / 2)))}
                        className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold cursor-pointer tabular-nums"
                      >
                        Half
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayAmount('50000')}
                        className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold cursor-pointer tabular-nums"
                      >
                        50k
                      </button>
                    </div>
                  );
                })()}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="col-span-2 min-w-0">
                    <SearchableSelect
                      options={customerSelectOptions}
                      value={payCustomerId}
                      onChange={setPayCustomerId}
                      placeholder="-- Select Customer --"
                      ariaLabel="Payment customer"
                    />
                  </div>
                  <div className="min-w-0">
                    <input
                      type="number"
                      min={1}
                      required
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      placeholder="Amount (Rs)"
                      aria-label="Payment amount"
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                    />
                    <AmountInWordsHint value={payAmount} />
                  </div>
                  <select
                    required
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as '' | 'Cash' | 'Bank')}
                    aria-label="Payment method"
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    <option value="">-- Channel --</option>
                    <option value="Cash">Cash (Drawer)</option>
                    <option value="Bank">Bank Transfer</option>
                  </select>
                  <select
                    required
                    value={payType}
                    onChange={(e) => setPayType(e.target.value as '' | 'Payment' | 'Advance')}
                    aria-label="Entry type"
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    <option value="">-- Type --</option>
                    <option value="Payment">Payment</option>
                    <option value="Advance">Advance</option>
                  </select>
                  <DatePickerInput
                    value={payDate}
                    onChange={setPayDate}
                    ariaLabel="Payment date"
                  />
                  <input
                    type="text"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder="Note (e.g. Meezan Bank slip #)"
                    aria-label="Payment note"
                    className="col-span-2 w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                </div>
                  <button
                    type="submit"
                    className="w-full py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
                  >
                    Update Ledger &amp; Cash Drawer
                  </button>
                </form>
                ) : khataActionMode === 'return' ? (
                  <form onSubmit={handleStandaloneReturn} className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="col-span-2 min-w-0">
                        <SearchableSelect
                          options={allCustomerSelectOptions}
                          value={payCustomerId}
                          onChange={setPayCustomerId}
                          placeholder="-- Select Party or Walk-In Customer --"
                          ariaLabel="Return customer"
                        />
                      </div>
                      {selectedReturnCustomer?.isWalking && (
                        <input
                          type="text"
                          required
                          value={retWalkInName}
                          onChange={(e) => setRetWalkInName(e.target.value)}
                          placeholder="Walk-In Customer / Shop Name *"
                          aria-label="Walk-in customer name"
                          className="col-span-2 w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-strong)]"
                        />
                      )}
                      <div className="col-span-2 min-w-0">
                        <ProductSearchCombobox
                          products={products}
                          warehouses={warehouses}
                          brandConfigs={brandConfigs}
                          value={retProductId}
                          onSelect={(prod) => {
                            setRetProductId(prod.id);
                          }}
                          placeholder="Search returned SKU, Brand, Code (AC, KI), 26*25..."
                        />
                      </div>
                      <select
                        required
                        value={retGodam}
                        onChange={(e) => setRetGodam(e.target.value as GodamId)}
                        aria-label="Return godown"
                        className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      >
                        <option value="">-- Select Godown --</option>
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            Into {w.code} · {w.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        required
                        value={retQty}
                        onChange={(e) => setRetQty(e.target.value)}
                        placeholder="Qty (pcs)"
                        aria-label="Return quantity"
                        className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                      />
                      <div className="min-w-0">
                        <input
                          type="number"
                          min={1}
                          required
                          value={retUnitAmount}
                          onChange={(e) => setRetUnitAmount(e.target.value)}
                          placeholder="Return Price (Rs)"
                          aria-label="Return unit amount"
                          className={`w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border tabular-nums ${
                            returnRateMismatch
                              ? 'border-red-500 text-red-600 font-semibold ring-1 ring-red-500/30'
                              : 'border-[var(--border-subtle)]'
                          }`}
                        />
                        <AmountInWordsHint value={retUnitAmount} />
                        {selectedReturnMaxSold > 0 && (
                          <div
                            className={`text-[10px] mt-0.5 tabular-nums ${
                              returnRateMismatch
                                ? 'text-red-600 font-semibold'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {returnRateMismatch
                              ? `Check rate! Max Sold Cap: Rs ${fmtNum(selectedReturnMaxSold)}`
                              : `Max Sold Cap: Rs ${fmtNum(selectedReturnMaxSold)}`}
                          </div>
                        )}
                      </div>
                      <select
                        required
                        value={retRefundMethod}
                        onChange={(e) =>
                          setRetRefundMethod(e.target.value as '' | 'Ledger' | 'Cash' | 'Bank')
                        }
                        aria-label="Return refund mode"
                        className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] self-start"
                      >
                        <option value="">-- Refund Mode --</option>
                        <option value="Ledger">Minus from Khata</option>
                        <option value="Cash">Refund Cash Drawer</option>
                        <option value="Bank">Refund Bank Transfer</option>
                      </select>
                      <label className="col-span-2 inline-flex items-center gap-2 px-1 text-[11.5px] text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          checked={retIsLeak}
                          onChange={(e) => setRetIsLeak(e.target.checked)}
                        />
                        <span>Defective / Warranty Claim (routes to Scrap; uncheck for Fresh stock)</span>
                      </label>
                      <DatePickerInput
                        value={payDate}
                        onChange={setPayDate}
                        ariaLabel="Return date"
                      />
                      <input
                        type="text"
                        required
                        value={retReason}
                        onChange={(e) => setRetReason(e.target.value)}
                        placeholder="Reason (e.g. Leak core / party returned)"
                        aria-label="Return reason"
                        className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
                    >
                      Post Return Goods{retRefundMethod ? ` (${retRefundMethod})` : ''}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleLedgerAdjustment} className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="col-span-2 min-w-0">
                        <SearchableSelect
                          options={customerSelectOptions}
                          value={payCustomerId}
                          onChange={setPayCustomerId}
                          placeholder="-- Select Customer --"
                          ariaLabel="Adjustment customer"
                        />
                      </div>
                      <select
                        required
                        value={adjType}
                        onChange={(e) => setAdjType(e.target.value as '' | 'Loan' | 'Cash Reversal')}
                        aria-label="Adjustment type"
                        className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      >
                        <option value="">-- Adjustment Type --</option>
                        <option value="Loan">Misc Loan (Add to Khata)</option>
                        <option value="Cash Reversal">Cash Reversal (Refund)</option>
                      </select>
                      <select
                        required
                        value={adjMethod}
                        onChange={(e) => setAdjMethod(e.target.value as '' | 'Cash' | 'Bank')}
                        aria-label="Adjustment method"
                        className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      >
                        <option value="">-- Channel --</option>
                        <option value="Cash">Cash Drawer</option>
                        <option value="Bank">Bank Transfer</option>
                      </select>
                      <div className="min-w-0">
                        <input
                          type="number"
                          min={1}
                          required
                          value={adjAmount}
                          onChange={(e) => setAdjAmount(e.target.value)}
                          placeholder="Amount (Rs)"
                          aria-label="Adjustment amount"
                          className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                        />
                        <AmountInWordsHint value={adjAmount} />
                      </div>
                      <DatePickerInput
                        value={payDate}
                        onChange={setPayDate}
                        ariaLabel="Adjustment date"
                      />
                      <input
                        type="text"
                        required
                        value={adjNotes}
                        onChange={(e) => setAdjNotes(e.target.value)}
                        placeholder="Reason (e.g. Misc loan / cash return without goods)"
                        aria-label="Adjustment note"
                        className="col-span-2 w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
                    >
                      Post {adjType || 'Adjustment'} to Khata{adjMethod ? ` & ${adjMethod}` : ''}
                    </button>
                  </form>
                )}
              </div>

              <form onSubmit={handleAddCustomer} className="cadra-card p-5 space-y-3 text-[12px]">
                <div className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[var(--text-primary)]">
                  <UserPlus size={15} />
                  <span>Add Party Account</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    placeholder="Party Name"
                    aria-label="New customer name"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  <input
                    type="text"
                    value={newCustCity}
                    onChange={(e) => setNewCustCity(e.target.value)}
                    placeholder="City"
                    aria-label="New customer city"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  <input
                    type="tel"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    placeholder="WhatsApp (03xx-xxxxxxx)"
                    aria-label="Customer phone"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  <div className="min-w-0">
                    <input
                      type="number"
                      min={0}
                      value={newCustOpening}
                      onChange={(e) => setNewCustOpening(e.target.value)}
                      placeholder="Opening Rs"
                      aria-label="Opening balance"
                      className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                    />
                    <AmountInWordsHint value={newCustOpening} />
                  </div>
                </div>
                <button
                  type="submit"
                  className="w-full py-2 rounded-full border border-[var(--border-strong)] text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer btn-press"
                >
                  Create Party Ledger
                </button>
              </form>
            </>
          ) : (
            <>
              <section className="cadra-card p-5">
                <h3 className="maxim-bar text-[14px] font-bold text-[var(--text-primary)] mb-3">
                  Supplier Accounts ({suppliers.length})
                </h3>
                <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
                  <button
                    type="button"
                    onClick={() => setSelectedSupplierId('ALL')}
                    className={`w-full py-2 px-2 -mx-2 rounded-lg text-left flex justify-between cursor-pointer ${
                      selectedSupplierId === 'ALL' ? 'bg-[var(--bg-surface-subtle)] font-semibold' : ''
                    }`}
                  >
                    <span>All Supplier Accounts</span>
                    <span className="tabular-nums">Rs {fmtNum(totalSupplierPayable)}</span>
                  </button>
                  {supplierBalances.map((b) => (
                    <div
                      key={b.supplier.id}
                      className={`py-2 px-2 -mx-2 rounded-lg space-y-2 ${
                        selectedSupplierId === b.supplier.id ? 'bg-[var(--bg-surface-subtle)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSupplierId(b.supplier.id);
                            setSupPayId(b.supplier.id);
                          }}
                          className="flex-1 text-left cursor-pointer min-w-0"
                        >
                          <div className="font-semibold text-[var(--text-primary)] truncate">
                            {b.supplier.vendorName}
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)]">
                            {b.supplier.city} · Billed Rs {fmtNum(b.totalBilled)} · Paid Rs {fmtNum(b.totalPaid)}
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`font-semibold tabular-nums ${
                              b.netPayable > 0 ? 'text-[var(--brand-crimson)]' : 'text-[var(--accent-emerald)]'
                            }`}
                          >
                            Rs {fmtNum(b.netPayable)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSupplierId(b.supplier.id);
                              setEditSupName(b.supplier.vendorName);
                              setEditSupCity(b.supplier.city);
                              setEditSupPhone(b.supplier.phone || '');
                            }}
                            title="Edit supplier"
                            aria-label={`Edit ${b.supplier.vendorName}`}
                            className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                          >
                            <PencilSimple size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const res = deleteSupplier(b.supplier.id);
                              onShowToast(res.ok ? res.message : res.error);
                              if (res.ok && selectedSupplierId === b.supplier.id) {
                                setSelectedSupplierId('ALL');
                              }
                            }}
                            title="Delete supplier"
                            aria-label={`Delete ${b.supplier.vendorName}`}
                            className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-soft)] cursor-pointer"
                          >
                            <Trash size={12} />
                          </button>
                        </div>
                      </div>
                      {editingSupplierId === b.supplier.id && (
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5 pt-1 text-[11px]">
                          <input
                            type="text"
                            value={editSupName}
                            onChange={(e) => setEditSupName(e.target.value)}
                            placeholder="Vendor Name"
                            className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                          />
                          <input
                            type="text"
                            value={editSupCity}
                            onChange={(e) => setEditSupCity(e.target.value)}
                            placeholder="City"
                            className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                          />
                          <input
                            type="text"
                            value={editSupPhone}
                            onChange={(e) => setEditSupPhone(e.target.value)}
                            placeholder="Phone"
                            className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                          />
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const res = updateSupplier({
                                  id: b.supplier.id,
                                  vendorName: editSupName,
                                  city: editSupCity,
                                  phone: editSupPhone || undefined,
                                });
                                onShowToast(res.ok ? res.message : res.error);
                                if (res.ok) setEditingSupplierId(null);
                              }}
                              className="flex-1 px-2 py-1 rounded-full bg-[var(--brand-navy)] text-white font-semibold cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSupplierId(null)}
                              className="px-2 py-1 rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  {suppliers.length === 0 && (
                    <div className="py-4 text-center text-[var(--text-muted)]">
                      No suppliers added yet. Click + Add Supplier above.
                    </div>
                  )}
                </div>
              </section>

              <form onSubmit={handleSupplierPayment} className="cadra-card p-5 space-y-3 text-[12px]">
                <div className="inline-flex items-center gap-2 text-[13.5px] font-bold maxim-bar text-[var(--text-primary)]">
                  <Coins size={15} />
                  <span>Record Supplier Payment</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="col-span-2 min-w-0">
                    <SearchableSelect
                      options={supplierSelectOptions}
                      value={supPayId}
                      onChange={setSupPayId}
                      placeholder="-- Select Supplier --"
                      ariaLabel="Supplier for payment"
                    />
                  </div>
                  <div className="min-w-0">
                    <input
                      type="number"
                      min={1}
                      required
                      value={supPayAmount}
                      onChange={(e) => setSupPayAmount(e.target.value)}
                      placeholder="Amount (Rs)"
                      aria-label="Supplier payment amount"
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                    />
                    <AmountInWordsHint value={supPayAmount} />
                  </div>
                  <select
                    required
                    value={supPayMethod}
                    onChange={(e) => setSupPayMethod(e.target.value as '' | 'Cash' | 'Bank')}
                    aria-label="Supplier payment channel"
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    <option value="">-- Channel --</option>
                    <option value="Cash">Cash (Drawer)</option>
                    <option value="Bank">Bank Transfer</option>
                  </select>
                  <DatePickerInput
                    value={supPayDate}
                    onChange={setSupPayDate}
                    ariaLabel="Supplier payment date"
                  />
                  <input
                    type="text"
                    value={supPayNote}
                    onChange={(e) => setSupPayNote(e.target.value)}
                    placeholder="Note (e.g. IBFT / slip #)"
                    aria-label="Supplier payment note"
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
                >
                  Pay Supplier &amp; Update Khata
                </button>
              </form>
            </>
          )}
        </div>

        {/* Right: Ledger Journal / Party Running Statement */}
        <section className="lg:col-span-7 min-w-0 cadra-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)]">
              <BookOpen size={16} />
              <span>
                {ledgerTab === 'payables'
                  ? selectedSupplier
                    ? `${selectedSupplier.vendorName} — Supplier Khata Statement`
                    : 'Supplier Payable Statement'
                  : selectedCustomer
                  ? `${selectedCustomer.name} — Party Khata Statement`
                  : 'Auto-Ledger Statement'}{' '}
                ({ledgerTab === 'payables' && supplierStatement
                  ? supplierStatement.rows.length
                  : partyStatement
                  ? partyStatement.rows.length
                  : visibleEntries.length} entries)
              </span>
            </div>

            {ledgerTab === 'receivables' && selectedCustomer && partyStatement && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void sharePartyLedgerPdf({
                      customer: selectedCustomer,
                      statement: partyStatement,
                      startDate: khataFromDate || undefined,
                      endDate: khataToDate || undefined,
                    }).then((mode) =>
                      onShowToast(
                        mode === 'shared'
                          ? `Shared Khata PDF for ${selectedCustomer.name}`
                          : `Opened WhatsApp summary for ${selectedCustomer.name}`
                      )
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#128C7E] text-white text-[11px] font-semibold cursor-pointer btn-press"
                >
                  <ShareNetwork size={14} weight="bold" />
                  <span>Share PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void exportPartyLedgerPdf({
                      customer: selectedCustomer,
                      statement: partyStatement,
                      startDate: khataFromDate || undefined,
                      endDate: khataToDate || undefined,
                    });
                    onShowToast(`Downloaded Khata PDF for ${selectedCustomer.name}`);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-crimson)] text-white text-[11px] font-semibold cursor-pointer btn-press"
                >
                  <FilePdf size={14} weight="bold" />
                  <span>Download PDF</span>
                </button>
              </div>
            )}

            {ledgerTab === 'payables' && selectedSupplier && supplierStatement && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void shareSupplierLedgerPdf({
                      supplier: selectedSupplier,
                      statement: supplierStatement,
                      startDate: supFromDate || undefined,
                      endDate: supToDate || undefined,
                    }).then((mode) =>
                      onShowToast(
                        mode === 'shared'
                          ? `Shared Supplier Khata PDF for ${selectedSupplier.vendorName}`
                          : `Opened WhatsApp summary for ${selectedSupplier.vendorName}`
                      )
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#128C7E] text-white text-[11px] font-semibold cursor-pointer btn-press"
                >
                  <ShareNetwork size={14} weight="bold" />
                  <span>Share PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void exportSupplierLedgerPdf({
                      supplier: selectedSupplier,
                      statement: supplierStatement,
                      startDate: supFromDate || undefined,
                      endDate: supToDate || undefined,
                    });
                    onShowToast(`Downloaded Supplier Khata PDF for ${selectedSupplier.vendorName}`);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--brand-crimson)] text-white text-[11px] font-semibold cursor-pointer btn-press"
                >
                  <FilePdf size={14} weight="bold" />
                  <span>Download PDF</span>
                </button>
              </div>
            )}
          </div>

          {ledgerTab === 'payables' && selectedSupplier && supplierStatement ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                <span className="text-[var(--text-muted)] font-medium">Filter Range:</span>
                <DatePickerInput
                  value={supFromDate}
                  onChange={setSupFromDate}
                  placeholder="From YYYY-MM-DD"
                  allowClear
                  ariaLabel="Supplier khata from date"
                  className="w-36"
                />
                <span className="text-[var(--text-muted)]">to</span>
                <DatePickerInput
                  value={supToDate}
                  onChange={setSupToDate}
                  placeholder="To YYYY-MM-DD"
                  allowClear
                  ariaLabel="Supplier khata to date"
                  className="w-36"
                />
                {(supFromDate || supToDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSupFromDate('');
                      setSupToDate('');
                    }}
                    className="text-[11px] font-semibold text-[var(--brand-crimson)] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11.5px]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                      <th className="py-2 pr-2.5">Date</th>
                      <th className="py-2 pr-2.5">Details</th>
                      <th className="py-2 pr-2.5">Ref No.</th>
                      <th className="py-2 pr-2.5">V. No.</th>
                      <th className="py-2 pr-2.5 text-right">Paid (Dr)</th>
                      <th className="py-2 pr-2.5 text-right">Billed (Cr)</th>
                      <th className="py-2 text-right">Payable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                    <tr className="bg-[var(--bg-surface-subtle)]/60">
                      <td className="py-2 pr-2.5 text-[var(--text-muted)]">{supFromDate || 'Opening'}</td>
                      <td className="py-2 pr-2.5 font-semibold text-[var(--text-secondary)]" colSpan={3}>
                        Opening Payable Brought Forward
                      </td>
                      <td className="py-2 pr-2.5 text-right">—</td>
                      <td className="py-2 pr-2.5 text-right">—</td>
                      <td className="py-2 text-right font-bold text-[var(--text-primary)]">
                        Rs {fmtNum(supplierStatement.openingBeforeRange)}
                      </td>
                    </tr>
                    {supplierStatement.rows.map((r) => (
                      <tr key={r.entry.id}>
                        <td className="py-2 pr-2.5 text-[var(--text-muted)] whitespace-nowrap">{r.entry.date}</td>
                        <td className="py-2 pr-2.5">
                          <div className="font-semibold text-[var(--text-primary)]">
                            {r.entry.entryType} ({r.entry.method})
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)]">{r.entry.note}</div>
                        </td>
                        <td className="py-2 pr-2.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
                          {r.refNo}
                        </td>
                        <td className="py-2 pr-2.5 font-mono text-[10.5px] text-[var(--text-muted)] whitespace-nowrap" title={r.voucherNo}>
                          {formatVoucherId(r.voucherNo)}
                        </td>
                        <td className="py-2 pr-2.5 text-right font-semibold text-[var(--accent-emerald)]">
                          {r.entry.debit > 0 ? `Rs ${fmtNum(r.entry.debit)}` : '—'}
                        </td>
                        <td className="py-2 pr-2.5 text-right font-medium text-[var(--text-primary)]">
                          {r.entry.credit > 0 ? `Rs ${fmtNum(r.entry.credit)}` : '—'}
                        </td>
                        <td className="py-2 text-right font-bold text-[var(--brand-crimson)]">
                          Rs {fmtNum(r.runningBalance)}
                        </td>
                      </tr>
                    ))}
                    {supplierStatement.rows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[var(--text-muted)]">
                          No supplier entries in the selected date range.
                        </td>
                      </tr>
                    )}
                    <tr className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] font-bold">
                      <td className="py-2.5 pr-2.5" colSpan={4}>
                        Closing Totals
                      </td>
                      <td className="py-2.5 pr-2.5 text-right text-[var(--accent-emerald)]">
                        Rs {fmtNum(supplierStatement.totalDebit)}
                      </td>
                      <td className="py-2.5 pr-2.5 text-right">
                        Rs {fmtNum(supplierStatement.totalCredit)}
                      </td>
                      <td className="py-2.5 text-right text-[var(--brand-crimson)]">
                        Rs {fmtNum(supplierStatement.closingBalance)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ) : ledgerTab === 'receivables' && selectedCustomer && partyStatement ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                <span className="text-[var(--text-muted)] font-medium">Filter Range:</span>
                <DatePickerInput
                  value={khataFromDate}
                  onChange={setKhataFromDate}
                  placeholder="From YYYY-MM-DD"
                  allowClear
                  ariaLabel="Khata from date"
                  className="w-36"
                />
                <span className="text-[var(--text-muted)]">to</span>
                <DatePickerInput
                  value={khataToDate}
                  onChange={setKhataToDate}
                  placeholder="To YYYY-MM-DD"
                  allowClear
                  ariaLabel="Khata to date"
                  className="w-36"
                />
                {(khataFromDate || khataToDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setKhataFromDate('');
                      setKhataToDate('');
                    }}
                    className="text-[11px] font-semibold text-[var(--brand-crimson)] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11.5px]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                      <th className="py-2 pr-2.5">Date</th>
                      <th className="py-2 pr-2.5">Details</th>
                      <th className="py-2 pr-2.5">Ref No.</th>
                      <th className="py-2 pr-2.5">V. No.</th>
                      <th className="py-2 pr-2.5 text-right">Debit</th>
                      <th className="py-2 pr-2.5 text-right">Credit</th>
                      <th className="py-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                    <tr className="bg-[var(--bg-surface-subtle)]/60">
                      <td className="py-2 pr-2.5 text-[var(--text-muted)]">{khataFromDate || 'Opening'}</td>
                      <td className="py-2 pr-2.5 font-semibold text-[var(--text-secondary)]" colSpan={3}>
                        Opening Balance Brought Forward
                      </td>
                      <td className="py-2 pr-2.5 text-right">—</td>
                      <td className="py-2 pr-2.5 text-right">—</td>
                      <td className="py-2 text-right font-bold text-[var(--text-primary)]">
                        Rs {fmtNum(partyStatement.openingBeforeRange)}
                      </td>
                    </tr>
                    {partyStatement.rows.map((r) => (
                      <tr key={r.entry.id}>
                        <td className="py-2 pr-2.5 text-[var(--text-muted)] whitespace-nowrap">{r.entry.date}</td>
                        <td className="py-2 pr-2.5">
                          <div className="font-semibold text-[var(--text-primary)]">
                            {r.entry.entryType} ({r.entry.method})
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)]">{r.entry.note}</div>
                        </td>
                        <td className="py-2 pr-2.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
                          {(() => {
                            const invId = resolveInvoiceId(r.refNo);
                            return invId && onOpenInvoice ? (
                              <button
                                type="button"
                                onClick={() => onOpenInvoice(invId)}
                                className="text-[var(--brand-crimson)] font-semibold hover:underline cursor-pointer"
                              >
                                {r.refNo}
                              </button>
                            ) : (
                              r.refNo
                            );
                          })()}
                        </td>
                        <td className="py-2 pr-2.5 font-mono text-[10.5px] text-[var(--text-muted)] whitespace-nowrap" title={r.voucherNo}>
                          {formatVoucherId(r.voucherNo)}
                        </td>
                        <td className="py-2 pr-2.5 text-right font-medium text-[var(--text-primary)]">
                          {r.entry.debit > 0 ? `Rs ${fmtNum(r.entry.debit)}` : '—'}
                        </td>
                        <td className="py-2 pr-2.5 text-right font-semibold text-[var(--accent-emerald)]">
                          {r.entry.credit > 0 ? `Rs ${fmtNum(r.entry.credit)}` : '—'}
                        </td>
                        <td
                          className={`py-2 text-right font-bold ${
                            r.runningBalance > 0
                              ? 'text-[var(--brand-crimson)]'
                              : r.runningBalance < 0
                              ? 'text-[var(--accent-emerald)]'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          Rs {fmtNum(r.runningBalance)}
                        </td>
                      </tr>
                    ))}
                    {partyStatement.rows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[var(--text-muted)]">
                          No entries in the selected date range.
                        </td>
                      </tr>
                    )}
                    <tr className="border-t-2 border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] font-bold">
                      <td className="py-2.5 pr-2.5" colSpan={4}>
                        Closing Totals
                      </td>
                      <td className="py-2.5 pr-2.5 text-right">
                        Rs {fmtNum(partyStatement.totalDebit)}
                      </td>
                      <td className="py-2.5 pr-2.5 text-right text-[var(--accent-emerald)]">
                        Rs {fmtNum(partyStatement.totalCredit)}
                      </td>
                      <td className="py-2.5 text-right text-[var(--brand-crimson)]">
                        Rs {fmtNum(partyStatement.closingBalance)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <>
              <div className="md:hidden space-y-2.5 max-h-[540px] overflow-y-auto">
                {visibleEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] space-y-1 tabular-nums"
                  >
                    <div className="flex justify-between font-semibold text-[var(--text-primary)]">
                      <span>{entry.partyName}</span>
                      <span>
                        {entry.credit > 0
                          ? `+Rs ${fmtNum(entry.credit)}`
                          : `Rs ${fmtNum(entry.debit)}`}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                      <span>{entry.date} · {entry.entryType} ({entry.method})</span>
                      <span>{entry.note}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block">
                <DataTable
                  data={visibleEntries}
                  columns={ledgerColumns}
                  pageSize={25}
                  emptyMessage="No ledger entries match the current party filter."
                />
              </div>
            </>
          )}
        </section>
      </div>
      )}
    </div>
  );
};
