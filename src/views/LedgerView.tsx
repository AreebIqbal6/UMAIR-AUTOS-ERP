import React, { useMemo, useState } from 'react';
import {
  Bank,
  BookOpen,
  ChartBar,
  Coins,
  Lock,
  Plus,
  UserPlus,
  WhatsappLogo,
} from '@phosphor-icons/react';
import { ExpenseRecord, LedgerEntry } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import {
  computeCashDrawerSummary,
  computeCashFlowTimeline,
  computeCustomerBalance,
} from '../engine/ledger';
import { buildWhatsAppUrl, generateLedgerWhatsAppText } from '../utils/whatsapp';
import { PartyPaymentDots } from '../components/ActivityDotMatrix';
import { LiveCashFlowChart } from '../components/Charts';
import { DataTable, ErpColumnDef } from '../components/DataTable';
import { QuickCreateType } from '../components/QuickCreateModals';
import { SlidingTabs } from '../components/SlidingTabs';
import { getKarachiTodayIso } from '../utils/date';

export const LedgerView: React.FC<{
  initialPartyId?: string;
  onOpenQuickModal?: (modal: QuickCreateType) => void;
  onShowToast: (msg: string) => void;
}> = ({ initialPartyId = 'ALL', onOpenQuickModal, onShowToast }) => {
  const {
    customers,
    suppliers,
    ledgerEntries,
    expenses,
    openingCash,
    openingBank,
    operatorRole,
    recordPayment,
    recordSupplierPayment,
    recordExpense,
    addCustomer,
  } = useErpStore();
  const isCashier = operatorRole === 'cashier';

  const [ledgerTab, setLedgerTab] = useState<'flow' | 'receivables' | 'payables'>(
    initialPartyId !== 'ALL' ? 'receivables' : 'flow'
  );
  const [selectedPartyId, setSelectedPartyId] = useState<string>(initialPartyId);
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

  const cashFlowTimeline = useMemo(
    () => computeCashFlowTimeline(openingCash, openingBank, ledgerEntries, expenses),
    [openingCash, openingBank, ledgerEntries, expenses]
  );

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
      method: 'Bank',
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

  return (
    <div className="space-y-4">
      {isCashier && (
        <div className="cadra-card px-4 py-2.5 flex items-center gap-2 bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 text-[12px] font-medium text-[var(--text-primary)]">
          <Lock size={14} weight="bold" className="text-[var(--accent-amber)]" />
          <span>Cashier View-Only Mode — Ledger balances &amp; Cash Flow sheet are visible, but posting receipts or payouts requires Manager/Owner access.</span>
        </div>
      )}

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

        {!isCashier && onOpenQuickModal && (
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="inline-flex items-center gap-2 text-[14.5px] font-bold maxim-bar text-[var(--text-primary)] m-0">
                  <ChartBar size={16} />
                  <span>Graphical Cash Flow, Expenses &amp; Bank Balance Sheet</span>
                </h2>
                <p className="text-[11.5px] text-[var(--text-muted)] m-0 mt-0.5">
                  Daily Cash Inflow, Cash Outflow, Expenses &amp; Running Bank Balance across real ledger vouchers
                </p>
              </div>
              <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                Total Liquid: <strong>Rs {drawer.totalLiquid.toLocaleString()}</strong>
              </span>
            </div>

            <LiveCashFlowChart timeline={cashFlowTimeline} />
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className={`${isCashier ? 'lg:col-span-12' : 'lg:col-span-8'} cadra-card p-5 overflow-x-auto`}>
              <h3 className="text-[13.5px] font-bold text-[var(--text-primary)] mb-3">
                Daily Cash Flow &amp; Bank Sheet ({cashFlowTimeline.length} active days)
              </h3>
              <table className="w-full text-left border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3 text-right">Cash In</th>
                    <th className="py-2 pr-3 text-right">Cash Out</th>
                    <th className="py-2 pr-3 text-right">Expenses</th>
                    <th className="py-2 pr-3 text-right">Cash Bal</th>
                    <th className="py-2 text-right">Bank Bal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                  {[...cashFlowTimeline].reverse().map((row) => (
                    <tr key={row.date}>
                      <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">{row.date}</td>
                      <td className="py-2.5 pr-3 text-right text-[var(--accent-emerald)] font-semibold">
                        +Rs {row.cashIn.toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-3 text-right text-[var(--brand-crimson)]">
                        −Rs {row.cashOut.toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-3 text-right text-[var(--accent-amber)]">
                        −Rs {row.cashExpense.toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-[var(--text-primary)]">
                        Rs {row.runningCash.toLocaleString()}
                      </td>
                      <td className="py-2.5 text-right font-semibold text-[var(--accent-blue)]">
                        Rs {row.runningBank.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                  {cashFlowTimeline.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                        No cash flow transactions recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>

            {!isCashier && (
              <form onSubmit={handleBankExpense} className="lg:col-span-4 cadra-card p-5 space-y-3 text-[12px]">
                <div className="inline-flex items-center gap-2 text-[13.5px] font-bold maxim-bar text-[var(--text-primary)]">
                  <Bank size={15} />
                  <span>Record Bank Expense / Transfer</span>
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
                    placeholder="e.g. Shop rent IBFT, KE industrial bill"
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
                  Deduct from Bank Account
                </button>
              </form>
            )}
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

              {!isCashier && (
              <>
              <form onSubmit={handlePayment} className="cadra-card p-5 space-y-3 text-[12px]">
                <div className="inline-flex items-center gap-2 text-[13.5px] font-bold maxim-bar text-[var(--text-primary)]">
                  <Plus size={15} />
                  <span>Record Payment / Advance</span>
                </div>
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
              )}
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

              {!isCashier && (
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
              )}
            </>
          )}
        </div>

        {/* Right: Ledger Journal (Responsive Cards on Phone + Table on PC) */}
        <section className="lg:col-span-7 cadra-card p-5">
          <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)] mb-3">
            <BookOpen size={16} />
            <span>
              {ledgerTab === 'payables' ? 'Supplier Settlement Ledger' : 'Auto-Ledger Statement'} (
              {visibleEntries.length} entries)
            </span>
          </div>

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
        </section>
      </div>
      )}
    </div>
  );
};
