import React, { useMemo, useState } from 'react';
import {
  Bank,
  BookOpen,
  CalendarBlank,
  Coins,
  FilePdf,
  Plus,
  UserPlus,
  WhatsappLogo,
} from '@phosphor-icons/react';
import { ExpenseRecord, GodamId, LedgerEntry } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { getProductMaxSellingPrice } from '../engine/inventory';
import {
  computeCashDrawerSummary,
  computeCashFlowTransactions,
  computeCustomerBalance,
  computePartyRunningStatement,
} from '../engine/ledger';
import { exportPartyLedgerPdf } from '../utils/exportPdf';
import { buildWhatsAppUrl, generateLedgerWhatsAppText } from '../utils/whatsapp';
import { PartyPaymentDots } from '../components/ActivityDotMatrix';
import { DataTable, ErpColumnDef } from '../components/DataTable';
import { ProductSearchCombobox } from '../components/ProductSearchCombobox';
import { QuickCreateType } from '../components/QuickCreateModals';
import { SlidingTabs } from '../components/SlidingTabs';
import { getKarachiTodayIso } from '../utils/date';

export const LedgerView: React.FC<{
  initialPartyId?: string;
  onOpenQuickModal?: (modal: QuickCreateType) => void;
  onShowToast: (msg: string) => void;
}> = ({ initialPartyId = 'ALL', onOpenQuickModal, onShowToast }) => {
  const {
    warehouses,
    products,
    customers,
    suppliers,
    invoices,
    ledgerEntries,
    expenses,
    openingCash,
    openingBank,
    recordPayment,
    recordSupplierPayment,
    recordExpense,
    recordLedgerAdjustment,
    processInvoiceReturn,
    addCustomer,
  } = useErpStore();

  const [ledgerTab, setLedgerTab] = useState<'flow' | 'receivables' | 'payables'>(
    initialPartyId !== 'ALL' ? 'receivables' : 'flow'
  );
  const [selectedPartyId, setSelectedPartyId] = useState<string>(initialPartyId);
  const [flowPreset, setFlowPreset] = useState<'all' | 'today' | '7d' | 'month' | 'custom'>('all');
  const [flowFromDate, setFlowFromDate] = useState<string>('');
  const [flowToDate, setFlowToDate] = useState<string>('');
  const [khataFromDate, setKhataFromDate] = useState<string>('');
  const [khataToDate, setKhataToDate] = useState<string>('');
  const [expMethod, setExpMethod] = useState<'Cash' | 'Bank'>('Bank');
  const [adjType, setAdjType] = useState<'Loan' | 'Cash Reversal'>('Loan');
  const [adjMethod, setAdjMethod] = useState<'Cash' | 'Bank'>('Cash');
  const [adjAmount, setAdjAmount] = useState<string>('');
  const [adjNotes, setAdjNotes] = useState<string>('');
  const [khataActionMode, setKhataActionMode] = useState<'payment' | 'return' | 'adjustment'>('payment');
  const [retProductId, setRetProductId] = useState<string>(products[0]?.id ?? '');
  const [retGodam, setRetGodam] = useState<GodamId>(warehouses[0]?.id ?? '1FA');
  const [retQty, setRetQty] = useState<string>('1');
  const [retUnitAmount, setRetUnitAmount] = useState<string>(String(products[0]?.sellPrice ?? ''));
  const [retRefundMethod, setRetRefundMethod] = useState<'Ledger' | 'Cash' | 'Bank'>('Ledger');
  const [retIsLeak, setRetIsLeak] = useState<boolean>(true);
  const [retReason, setRetReason] = useState<string>('Customer return');
  const [payCustomerId, setPayCustomerId] = useState(
    initialPartyId !== 'ALL' ? initialPartyId : (customers[1]?.id ?? customers[0]?.id ?? '')
  );
  const [payAmount, setPayAmount] = useState('50000');
  const [payMethod, setPayMethod] = useState<'Cash' | 'Bank'>('Cash');
  const [payType, setPayType] = useState<'Payment' | 'Advance'>('Payment');
  const [payDate, setPayDate] = useState(() => getKarachiTodayIso());
  const [payNote, setPayNote] = useState('');

  const [bankExpTitle, setBankExpTitle] = useState('');
  const [bankExpCategory, setBankExpCategory] =
    useState<ExpenseRecord['category']>('Rent & Overhead');
  const [bankExpAmount, setBankExpAmount] = useState('');
  const [bankExpDate, setBankExpDate] = useState(() => getKarachiTodayIso());

  const [supId, setSupId] = useState(suppliers[0]?.id ?? '');
  const [supAmount, setSupAmount] = useState('25000');
  const [supMethod, setSupMethod] = useState<'Cash' | 'Bank'>('Bank');
  const [supNote, setSupNote] = useState('');

  const [newCustName, setNewCustName] = useState('');
  const [newCustCity, setNewCustCity] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustOpening, setNewCustOpening] = useState('0');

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
  const totalPayables = suppliers.reduce(
    (s, sup) => s + Math.max(0, sup.totalBilled - sup.totalPaid),
    0
  );

  const visibleEntries = useMemo(() => {
    if (ledgerTab === 'payables') {
      return ledgerEntries.filter((e) => e.partyType === 'Supplier');
    }
    return selectedPartyId === 'ALL'
      ? ledgerEntries.filter((e) => e.partyType !== 'Supplier')
      : ledgerEntries.filter((e) => e.partyId === selectedPartyId);
  }, [ledgerEntries, selectedPartyId, ledgerTab]);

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
            {row.original.debit > 0 ? `Rs ${row.original.debit.toLocaleString()}` : '—'}
          </div>
        ),
      },
      {
        accessorKey: 'credit',
        header: 'Credit (Paid)',
        cell: ({ row }) => (
          <div className="text-right font-semibold text-[var(--accent-emerald)]">
            {row.original.credit > 0 ? `Rs ${row.original.credit.toLocaleString()}` : '—'}
          </div>
        ),
      },
    ],
    []
  );

  const handlePayment = (e: React.FormEvent) => {
    e.preventDefault();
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
      setPayNote('');
    } else {
      onShowToast(res.error);
    }
  };

  const handleSupplierSettlement = (e: React.FormEvent) => {
    e.preventDefault();
    const res = recordSupplierPayment({
      supplierId: supId,
      amount: Number(supAmount),
      method: supMethod,
      date: payDate,
      note: supNote,
    });
    if (res.ok) {
      onShowToast(res.message);
      setSupNote('');
    } else {
      onShowToast(res.error);
    }
  };

  const handleAddCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addCustomer(newCustName, newCustCity, Number(newCustOpening), newCustPhone);
    if (res.ok) {
      onShowToast(res.message);
      setNewCustName('');
      setNewCustCity('');
      setNewCustPhone('');
      setNewCustOpening('0');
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

  const selectedReturnProd = products.find((p) => p.id === retProductId);
  const selectedReturnMaxSold = selectedReturnProd
    ? getProductMaxSellingPrice(invoices, selectedReturnProd)
    : 0;

  const handleStandaloneReturn = (e: React.FormEvent) => {
    e.preventDefault();
    const res = processInvoiceReturn({
      customerId: payCustomerId,
      productId: retProductId,
      godam: retGodam,
      qty: Math.max(1, Number(retQty) || 1),
      returnUnitAmount: Number(retUnitAmount) || 0,
      refundMethod: retRefundMethod,
      date: payDate,
      reason: retReason.trim() || 'Customer return',
      isLeak: retIsLeak,
    });
    if (res.ok) {
      onShowToast(res.message);
      setRetQty('1');
      setRetReason('Customer return');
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
            { id: 'flow', label: 'Cash Flow & Bank Sheet' },
            { id: 'receivables', label: 'Customer Khata', badge: customers.length },
            { id: 'payables', label: 'Supplier Khata', badge: suppliers.length },
          ]}
        />

        {onOpenQuickModal && (
          <button
            type="button"
            onClick={() => onOpenQuickModal('customer')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press shadow-xs"
          >
            <UserPlus size={13} weight="bold" />
            <span>+ Add Customer</span>
          </button>
        )}
      </div>

      {/* 4 Unambiguous Financial Clarity Cards ("what u have and what u dont") */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <article className="cadra-kpi-hero p-5">
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-kpi-hero-muted)]">
            <Coins size={14} /> Cash in Drawer Now
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums mt-1.5">
            Rs {drawer.cashInDrawer.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-kpi-hero-muted)] mt-1 tabular-nums">
            Physical cash after drawer expenses
          </div>
        </article>

        <article className="cadra-kpi-accent p-5">
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-kpi-accent-muted)]">
            <Bank size={14} /> Bank Balance
          </div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] tabular-nums mt-1.5">
            Rs {drawer.bankBalance.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-kpi-accent-muted)] mt-1 tabular-nums">
            In Rs {drawer.bankInflows.toLocaleString()} − Out Rs{' '}
            {(drawer.bankExpenses + drawer.supplierBankOutflows).toLocaleString()}
          </div>
        </article>

        <article className="cadra-card p-5">
          <div className="text-[12px] text-[var(--text-secondary)]">Customers Owe You</div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--accent-emerald)] tabular-nums mt-1.5">
            Rs {totalReceivable.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
            Advances held: Rs {totalAdvance.toLocaleString()}
          </div>
        </article>

        <article className="cadra-card p-5">
          <div className="text-[12px] text-[var(--text-secondary)]">Payable to Suppliers</div>
          <div className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--brand-crimson)] tabular-nums mt-1.5">
            Rs {totalPayables.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">{suppliers.length} raw material mills</div>
        </article>
      </div>

      {ledgerTab === 'flow' && (
        <div className="space-y-4">
          <section className="cadra-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="inline-flex items-center gap-2 text-[14.5px] font-bold maxim-bar text-[var(--text-primary)] m-0">
                  <CalendarBlank size={16} />
                  <span>Bank-Statement Cash Flow Filter</span>
                </h2>
                <p className="text-[11.5px] text-[var(--text-muted)] m-0 mt-0.5">
                  Every Cash &amp; Bank transaction shown individually (never summed by day)
                </p>
              </div>
              <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                Total Liquid: <strong>Rs {drawer.totalLiquid.toLocaleString()}</strong>
              </span>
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
                  <input
                    type="date"
                    value={flowFromDate}
                    onChange={(e) => setFlowFromDate(e.target.value)}
                    aria-label="Cash flow from date"
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  <span className="text-[var(--text-muted)]">to</span>
                  <input
                    type="date"
                    value={flowToDate}
                    onChange={(e) => setFlowToDate(e.target.value)}
                    aria-label="Cash flow to date"
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  {(flowFromDate || flowToDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFlowFromDate('');
                        setFlowToDate('');
                      }}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[var(--brand-crimson)] hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-8 cadra-card p-5 overflow-x-auto">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-[13.5px] font-bold text-[var(--text-primary)] m-0">
                  Cash &amp; Bank Transaction Statement ({filteredCashFlowTx.length} entries)
                </h3>
              </div>
              <table className="w-full text-left border-collapse text-[11.5px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                    <th className="py-2 pr-2.5">Date</th>
                    <th className="py-2 pr-2.5">Voucher</th>
                    <th className="py-2 pr-2.5">Party / Details</th>
                    <th className="py-2 pr-2.5">Mode</th>
                    <th className="py-2 pr-2.5 text-right">Cash In</th>
                    <th className="py-2 pr-2.5 text-right">Cash Out</th>
                    <th className="py-2 pr-2.5 text-right">Bank In</th>
                    <th className="py-2 pr-2.5 text-right">Bank Out</th>
                    <th className="py-2 pr-2.5 text-right">Cash Bal</th>
                    <th className="py-2 text-right">Bank Bal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                  {[...filteredCashFlowTx].reverse().map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2 pr-2.5 text-[var(--text-muted)] whitespace-nowrap">{tx.date}</td>
                      <td className="py-2 pr-2.5 font-mono text-[10.5px] text-[var(--text-secondary)] whitespace-nowrap">
                        {tx.refLabel}
                      </td>
                      <td className="py-2 pr-2.5">
                        <div className="font-semibold text-[var(--text-primary)]">{tx.partyOrTitle}</div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">{tx.typeLabel}</div>
                      </td>
                      <td className="py-2 pr-2.5">
                        <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-muted)] text-[10px] font-semibold">
                          {tx.method}
                        </span>
                      </td>
                      <td className="py-2 pr-2.5 text-right text-[var(--accent-emerald)] font-semibold">
                        {tx.cashIn > 0 ? `+Rs ${tx.cashIn.toLocaleString()}` : '—'}
                      </td>
                      <td className="py-2 pr-2.5 text-right text-[var(--brand-crimson)]">
                        {tx.cashOut > 0 ? `−Rs ${tx.cashOut.toLocaleString()}` : '—'}
                      </td>
                      <td className="py-2 pr-2.5 text-right text-[var(--accent-emerald)] font-semibold">
                        {tx.bankIn > 0 ? `+Rs ${tx.bankIn.toLocaleString()}` : '—'}
                      </td>
                      <td className="py-2 pr-2.5 text-right text-[var(--brand-crimson)]">
                        {tx.bankOut > 0 ? `−Rs ${tx.bankOut.toLocaleString()}` : '—'}
                      </td>
                      <td className="py-2 pr-2.5 text-right font-semibold text-[var(--text-primary)]">
                        Rs {tx.runningCash.toLocaleString()}
                      </td>
                      <td className="py-2 text-right font-semibold text-[var(--accent-blue)]">
                        Rs {tx.runningBank.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                  {filteredCashFlowTx.length === 0 && (
                    <tr>
                      <td colSpan={10} className="py-6 text-center text-[var(--text-muted)]">
                        No cash or bank transactions match this date filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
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
                </label>
                <label className="block">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    Date
                  </span>
                  <input
                    type="date"
                    value={bankExpDate}
                    onChange={(e) => setBankExpDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                </label>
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
        <div className="lg:col-span-5 space-y-4">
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
                    <span className="tabular-nums">Rs {totalReceivable.toLocaleString()}</span>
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
                      }),
                      cust?.phone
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
                              Billed Rs {b.totalBilled.toLocaleString()} · Paid Rs {b.totalPaid.toLocaleString()}
                            </div>
                            <PartyPaymentDots partyId={b.partyId} entries={ledgerEntries} />
                          </div>
                          <div className="text-right tabular-nums">
                            {b.advanceCredit > 0 ? (
                              <span className="text-[11.5px] font-semibold text-[var(--accent-emerald)]">
                                Adv Rs {b.advanceCredit.toLocaleString()}
                              </span>
                            ) : (
                              <span
                                className={`text-[12px] font-semibold ${
                                  b.netReceivable > 0 ? 'text-[var(--brand-crimson)]' : 'text-[var(--text-muted)]'
                                }`}
                              >
                                Rs {b.netReceivable.toLocaleString()}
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
                        Full Due (Rs {activeBal.toLocaleString()})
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
                  <select
                    value={payCustomerId}
                    onChange={(e) => setPayCustomerId(e.target.value)}
                    aria-label="Payment customer"
                    className="col-span-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  >
                    {customers.filter((c) => !c.isWalking).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.city})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="Amount (Rs)"
                    aria-label="Payment amount"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                  />
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as 'Cash' | 'Bank')}
                    aria-label="Payment method"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    <option value="Cash">Cash (Drawer)</option>
                    <option value="Bank">Bank Transfer</option>
                  </select>
                  <select
                    value={payType}
                    onChange={(e) => setPayType(e.target.value as 'Payment' | 'Advance')}
                    aria-label="Entry type"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    <option value="Payment">Payment</option>
                    <option value="Advance">Advance</option>
                  </select>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    aria-label="Payment date"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  <input
                    type="text"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder="Note (e.g. Meezan Bank slip #)"
                    aria-label="Payment note"
                    className="col-span-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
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
                      <select
                        value={payCustomerId}
                        onChange={(e) => setPayCustomerId(e.target.value)}
                        aria-label="Return customer"
                        className="col-span-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                      >
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.city})
                          </option>
                        ))}
                      </select>
                      <div className="col-span-2">
                        <ProductSearchCombobox
                          products={products}
                          warehouses={warehouses}
                          value={retProductId}
                          onSelect={(prod) => {
                            setRetProductId(prod.id);
                            setRetUnitAmount(String(prod.sellPrice));
                          }}
                          placeholder="Search returned SKU, Brand, 26*25..."
                        />
                      </div>
                      <select
                        value={retGodam}
                        onChange={(e) => setRetGodam(e.target.value as GodamId)}
                        aria-label="Return godown"
                        className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      >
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
                        className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                      />
                      <div>
                        <input
                          type="number"
                          min={1}
                          required
                          value={retUnitAmount}
                          onChange={(e) => setRetUnitAmount(e.target.value)}
                          placeholder="Return Price (Rs)"
                          aria-label="Return unit amount"
                          className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                        />
                        {selectedReturnMaxSold > 0 && (
                          <div className="text-[10px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                            Max Sold Cap: Rs {selectedReturnMaxSold.toLocaleString()}
                          </div>
                        )}
                      </div>
                      <select
                        value={retRefundMethod}
                        onChange={(e) => setRetRefundMethod(e.target.value as 'Ledger' | 'Cash' | 'Bank')}
                        aria-label="Return refund mode"
                        className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] self-start"
                      >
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
                      <input
                        type="date"
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                        aria-label="Return date"
                        className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      />
                      <input
                        type="text"
                        value={retReason}
                        onChange={(e) => setRetReason(e.target.value)}
                        placeholder="Reason (e.g. Leak core / party returned)"
                        aria-label="Return reason"
                        className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
                    >
                      Post Return Goods ({retRefundMethod})
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleLedgerAdjustment} className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <select
                        value={payCustomerId}
                        onChange={(e) => setPayCustomerId(e.target.value)}
                        aria-label="Adjustment customer"
                        className="col-span-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                      >
                        {customers.filter((c) => !c.isWalking).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.city})
                          </option>
                        ))}
                      </select>
                      <select
                        value={adjType}
                        onChange={(e) => setAdjType(e.target.value as 'Loan' | 'Cash Reversal')}
                        aria-label="Adjustment type"
                        className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      >
                        <option value="Loan">Misc Loan (Add to Khata)</option>
                        <option value="Cash Reversal">Cash Reversal (Refund)</option>
                      </select>
                      <select
                        value={adjMethod}
                        onChange={(e) => setAdjMethod(e.target.value as 'Cash' | 'Bank')}
                        aria-label="Adjustment method"
                        className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      >
                        <option value="Cash">Cash Drawer</option>
                        <option value="Bank">Bank Transfer</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        required
                        value={adjAmount}
                        onChange={(e) => setAdjAmount(e.target.value)}
                        placeholder="Amount (Rs)"
                        aria-label="Adjustment amount"
                        className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                      />
                      <input
                        type="date"
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                        aria-label="Adjustment date"
                        className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      />
                      <input
                        type="text"
                        value={adjNotes}
                        onChange={(e) => setAdjNotes(e.target.value)}
                        placeholder="Reason (e.g. Misc loan / cash return without goods)"
                        aria-label="Adjustment note"
                        className="col-span-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
                    >
                      Post {adjType} to Khata &amp; {adjMethod}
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
                  <input
                    type="number"
                    min={0}
                    value={newCustOpening}
                    onChange={(e) => setNewCustOpening(e.target.value)}
                    placeholder="Opening Rs"
                    aria-label="Opening balance"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                  />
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
              <section className="cadra-card p-5 space-y-3">
                <h3 className="maxim-bar text-[14px] font-bold text-[var(--text-primary)]">
                  Supplier &amp; Raw Material Mills
                </h3>
                <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
                  {suppliers.map((sup) => {
                    const due = Math.max(0, sup.totalBilled - sup.totalPaid);
                    return (
                      <div key={sup.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">{sup.vendorName}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {sup.city} · {sup.note}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-bold text-[var(--brand-crimson)]">
                            Rs {due.toLocaleString()}
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)]">
                            Paid Rs {sup.totalPaid.toLocaleString()}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <form onSubmit={handleSupplierSettlement} className="cadra-card p-5 space-y-3 text-[12px]">
                <div className="inline-flex items-center gap-2 text-[13.5px] font-bold maxim-bar text-[var(--text-primary)]">
                  <Plus size={15} />
                  <span>Pay Supplier / Mill</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={supId}
                    onChange={(e) => setSupId(e.target.value)}
                    aria-label="Supplier"
                    className="col-span-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.vendorName} ({s.city})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={supAmount}
                    onChange={(e) => setSupAmount(e.target.value)}
                    placeholder="Amount (Rs)"
                    aria-label="Supplier payment amount"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                  />
                  <select
                    value={supMethod}
                    onChange={(e) => setSupMethod(e.target.value as 'Cash' | 'Bank')}
                    aria-label="Supplier payment method"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    <option value="Bank">Bank Transfer</option>
                    <option value="Cash">Cash Drawer</option>
                  </select>
                  <input
                    type="text"
                    value={supNote}
                    onChange={(e) => setSupNote(e.target.value)}
                    placeholder="Challan / IBFT slip reference"
                    aria-label="Supplier payment note"
                    className="col-span-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
                >
                  Settle Supplier Payable
                </button>
              </form>
            </>
          )}
        </div>

        {/* Right: Ledger Journal / Party Running Statement */}
        <section className="lg:col-span-7 cadra-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)]">
              <BookOpen size={16} />
              <span>
                {ledgerTab === 'payables'
                  ? 'Supplier Settlement Ledger'
                  : selectedCustomer
                  ? `${selectedCustomer.name} — Party Khata Statement`
                  : 'Auto-Ledger Statement'}{' '}
                ({partyStatement ? partyStatement.rows.length : visibleEntries.length} entries)
              </span>
            </div>

            {selectedCustomer && partyStatement && (
              <button
                type="button"
                onClick={() => {
                  exportPartyLedgerPdf({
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
                <span>Share / Download Khata PDF</span>
              </button>
            )}
          </div>

          {selectedCustomer && partyStatement ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                <span className="text-[var(--text-muted)] font-medium">Filter Range:</span>
                <input
                  type="date"
                  value={khataFromDate}
                  onChange={(e) => setKhataFromDate(e.target.value)}
                  aria-label="Khata from date"
                  className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
                <span className="text-[var(--text-muted)]">to</span>
                <input
                  type="date"
                  value={khataToDate}
                  onChange={(e) => setKhataToDate(e.target.value)}
                  aria-label="Khata to date"
                  className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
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
                        Rs {partyStatement.openingBeforeRange.toLocaleString()}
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
                          {r.refNo}
                        </td>
                        <td className="py-2 pr-2.5 font-mono text-[10.5px] text-[var(--text-muted)]">
                          {r.voucherNo}
                        </td>
                        <td className="py-2 pr-2.5 text-right font-medium text-[var(--text-primary)]">
                          {r.entry.debit > 0 ? `Rs ${r.entry.debit.toLocaleString()}` : '—'}
                        </td>
                        <td className="py-2 pr-2.5 text-right font-semibold text-[var(--accent-emerald)]">
                          {r.entry.credit > 0 ? `Rs ${r.entry.credit.toLocaleString()}` : '—'}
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
                          Rs {r.runningBalance.toLocaleString()}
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
                        Rs {partyStatement.totalDebit.toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-2.5 text-right text-[var(--accent-emerald)]">
                        Rs {partyStatement.totalCredit.toLocaleString()}
                      </td>
                      <td className="py-2.5 text-right text-[var(--brand-crimson)]">
                        Rs {partyStatement.closingBalance.toLocaleString()}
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
                          ? `+Rs ${entry.credit.toLocaleString()}`
                          : `Rs ${entry.debit.toLocaleString()}`}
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
