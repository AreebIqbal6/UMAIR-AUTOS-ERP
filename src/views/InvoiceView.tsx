import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DownloadSimple, Plus } from '@phosphor-icons/react';
import { canEditRecords, canSeeProfit, GodamId, Invoice } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { computeLineAmounts } from '../engine/costing';
import {
  checkGodamStockAvailability,
  matchesProductQuery,
  pickBestGodam,
} from '../engine/inventory';
import { computeCustomerBalance } from '../engine/ledger';
import { computeInvoiceAgingSummary } from '../engine/analytics';
import { SlidingTabs } from '../components/SlidingTabs';
import { ReceiptModal } from '../components/ReceiptModal';
import { QuickCreateModals } from '../components/QuickCreateModals';
import { isEditableTarget } from '../utils/keyboard';
import { addDaysToIso, getKarachiTodayIso } from '../utils/date';
import { DeskFilter, InvoiceDeskTab } from './invoices/InvoiceDeskTab';
import { DraftLine, InvoiceBuilderTab } from './invoices/InvoiceBuilderTab';
import { InvoiceAgingTab } from './invoices/InvoiceAgingTab';

type InvoiceTab = 'desk' | 'builder' | 'aging';

export const InvoiceView: React.FC<{
  initialTab?: InvoiceTab;
  initialInvoiceId?: string;
  onShowToast: (msg: string) => void;
}> = ({ initialTab = 'desk', initialInvoiceId, onShowToast }) => {
  const {
    warehouses,
    brandConfigs,
    products,
    customers,
    invoices,
    ledgerEntries,
    expenses,
    operatorRole,
    profileVisibility,
    createInvoice,
    recordPayment,
    processInvoiceReturn,
    voidInvoice,
    verifyAdminPassword,
  } = useErpStore();

  const showProfitAllowed = canSeeProfit(operatorRole, profileVisibility);
  const isAdmin1 = canEditRecords(operatorRole);

  const [activeTab, setActiveTab] = useState<InvoiceTab>(initialTab);
  const [deskFilter, setDeskFilter] = useState<DeskFilter>('all');
  const [deskSearch, setDeskSearch] = useState('');
  const [deskDateFrom, setDeskDateFrom] = useState('');
  const [deskDateTo, setDeskDateTo] = useState('');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>(initialInvoiceId || '');
  const [activeReceipt, setActiveReceipt] = useState<Invoice | null>(null);
  const [receiptInitialLayout, setReceiptInitialLayout] = useState<'a4' | 'parchi'>('a4');
  const [receiptAutoPrint, setReceiptAutoPrint] = useState(false);
  const [payingInvoiceId, setPayingInvoiceId] = useState<string | null>(null);
  const [quickPayAmount, setQuickPayAmount] = useState('');
  const [quickPayMethod, setQuickPayMethod] = useState<'Cash' | 'Bank'>('Cash');
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);

  const deskSearchRef = useRef<HTMLInputElement>(null);
  const builderFormRef = useRef<HTMLFormElement>(null);
  const builderCustomerRef = useRef<HTMLSelectElement>(null);

  const warehouseIds = useMemo(() => warehouses.map((w) => w.id), [warehouses]);

  const [customerId, setCustomerId] = useState(
    customers.find((c) => c.isWalking)?.id ?? customers[0]?.id ?? ''
  );
  const [walkInName, setWalkInName] = useState('');
  const [comment, setComment] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Bank' | 'Credit'>('Cash');
  const [paidAmount, setPaidAmount] = useState('');
  const [date, setDate] = useState(() => getKarachiTodayIso());
  const [dateUnlocked, setDateUnlocked] = useState(false);
  const [dueDate, setDueDate] = useState(() => addDaysToIso(getKarachiTodayIso(), 14));
  const [skuScanInput, setSkuScanInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>([
    {
      key: 'l-1',
      productId: '',
      godam: '',
      unitMode: 'pc',
      qty: '',
      weightKg: 0,
      sellRate: '',
    },
  ]);

  const aging = useMemo(
    () => computeInvoiceAgingSummary({ invoices, customers, ledgerEntries }),
    [invoices, customers, ledgerEntries]
  );

  const filteredDeskInvoices = useMemo(() => {
    const q = deskSearch.trim().toLowerCase();
    return invoices.filter((inv) => {
      const meta = aging.invoiceStatuses[inv.id];
      if (deskFilter === 'overdue' && !(inv.isWalking && (meta?.balanceDue ?? 0) > 0)) {
        return false;
      }
      if (deskFilter === 'paid' && meta?.status !== 'paid') return false;
      if (deskDateFrom && inv.date < deskDateFrom) return false;
      if (deskDateTo && inv.date > deskDateTo) return false;
      if (!q) return true;
      return `${inv.id} ${inv.customerName} ${inv.walkInName ?? ''} ${inv.date}`.toLowerCase().includes(q);
    });
  }, [invoices, aging.invoiceStatuses, deskFilter, deskSearch, deskDateFrom, deskDateTo]);

  const selectedInvoice = selectedInvoiceId
    ? (filteredDeskInvoices.find((i) => i.id === selectedInvoiceId) ??
      invoices.find((i) => i.id === selectedInvoiceId) ??
      null)
    : null;

  const selectedStatusMeta = selectedInvoice ? aging.invoiceStatuses[selectedInvoice.id] : undefined;
  const selectedCustomerObj = selectedInvoice
    ? customers.find((c) => c.id === selectedInvoice.customerId)
    : undefined;

  const selectedBuilderCustomer = customers.find((c) => c.id === customerId);
  const previousLedgerBalance = useMemo(() => {
    if (!selectedBuilderCustomer || selectedBuilderCustomer.isWalking) return 0;
    return computeCustomerBalance(selectedBuilderCustomer, ledgerEntries).netReceivable;
  }, [selectedBuilderCustomer, ledgerEntries]);

  const lineCalculations = useMemo(
    () =>
      lines.map((line) => {
        const prod = products.find((p) => p.id === line.productId);
        const qtyNum = Math.max(0, Number(line.qty) || 0);
        const rateNum = Math.max(0, Number(line.sellRate) || 0);
        const availability =
          prod && line.godam
            ? checkGodamStockAvailability(prod, line.godam, qtyNum, warehouseIds)
            : null;
        const amounts = computeLineAmounts({
          unitMode: line.unitMode,
          qty: qtyNum,
          weightKg: line.weightKg,
          sellRate: rateNum,
          avgCost: prod?.avgCost ?? 0,
        });
        return { line, prod, availability, amounts };
      }),
    [lines, products, warehouseIds]
  );

  const hasInsufficientGodamLine = lineCalculations.some(
    (c) => c.prod && c.availability && !c.availability.canFulfillFromSelected
  );
  const invoiceSubtotal = lineCalculations.reduce((s, r) => s + r.amounts.lineTotal, 0);
  const invoiceProfit = lineCalculations.reduce((s, r) => s + r.amounts.lineProfit, 0);

  const hasUnsavedBuilderDraft =
    activeTab === 'builder' &&
    (lines.length > 1 || Boolean(lines[0]?.productId) || Boolean(paidAmount) || Boolean(comment));

  useEffect(() => {
    if (!hasUnsavedBuilderDraft) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedBuilderDraft]);

  const addDraftLine = useCallback(() => {
    setLines((prev) => [
      ...prev,
      {
        key: `l-${Date.now()}`,
        productId: '',
        godam: '',
        unitMode: 'pc',
        qty: '',
        weightKg: 0,
        sellRate: '',
      },
    ]);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (activeReceipt || showAddCustomerModal) return;
      if (activeTab === 'builder') {
        if (e.key === 'F2') {
          e.preventDefault();
          addDraftLine();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          builderFormRef.current?.requestSubmit();
          return;
        }
      }
      if (e.key === 'Escape' && document.activeElement === deskSearchRef.current) {
        deskSearchRef.current?.blur();
        return;
      }
      if (isEditableTarget(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;

      if (activeTab === 'desk') {
        const lower = e.key.toLowerCase();
        if (lower === 'n') {
          e.preventDefault();
          setActiveTab('builder');
          window.setTimeout(() => builderCustomerRef.current?.focus(), 40);
          return;
        }
        if (filteredDeskInvoices.length > 0) {
          const curIdx = filteredDeskInvoices.findIndex((i) => i.id === selectedInvoice?.id);
          if (e.key === 'ArrowDown' || lower === 'j') {
            e.preventDefault();
            const next = filteredDeskInvoices[(Math.max(0, curIdx) + 1) % filteredDeskInvoices.length];
            if (next) setSelectedInvoiceId(next.id);
            return;
          }
          if (e.key === 'ArrowUp' || lower === 'k') {
            e.preventDefault();
            const prev =
              filteredDeskInvoices[
                (Math.max(0, curIdx) - 1 + filteredDeskInvoices.length) % filteredDeskInvoices.length
              ];
            if (prev) setSelectedInvoiceId(prev.id);
            return;
          }
          if ((lower === 'r' || e.key === 'Enter') && selectedInvoice) {
            e.preventDefault();
            setActiveReceipt(selectedInvoice);
            return;
          }
          if (lower === 'p' && selectedInvoice && !selectedCustomerObj?.isWalking) {
            e.preventDefault();
            setPayingInvoiceId(selectedInvoice.id);
            setQuickPayAmount(String(selectedStatusMeta?.balanceDue || 25000));
            return;
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    activeReceipt,
    showAddCustomerModal,
    activeTab,
    addDraftLine,
    filteredDeskInvoices,
    selectedInvoice,
    selectedCustomerObj,
    selectedStatusMeta,
  ]);

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const splitLine = (key: string, keepQty: number, altGodam: GodamId) => {
    setLines((prev) =>
      prev.flatMap((l) => {
        if (l.key !== key) return [l];
        const origQty = Math.max(1, Number(l.qty) || 1);
        const remQty = origQty - keepQty;
        const ratioKeep = keepQty / origQty;
        return [
          {
            ...l,
            qty: String(keepQty),
            weightKg: l.unitMode === 'kg' ? Number((l.weightKg * ratioKeep).toFixed(2)) : l.weightKg,
          },
          {
            ...l,
            key: `l-${Date.now()}-split`,
            godam: altGodam,
            qty: String(remQty),
            weightKg:
              l.unitMode === 'kg' ? Number((l.weightKg * (1 - ratioKeep)).toFixed(2)) : l.weightKg,
          },
        ];
      })
    );
  };

  const handleQuickSkuScan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    const q = skuScanInput.trim();
    if (!q) return;
    const match =
      products.find((p) => p.sku.toLowerCase() === q.toLowerCase()) ??
      products.find((p) => matchesProductQuery(p, q, warehouses));
    if (!match) {
      onShowToast(`No SKU found matching "${skuScanInput}"`);
      return;
    }
    const existing = lines.find((l) => l.productId === match.id);
    if (existing) {
      const nextQty = (Number(existing.qty) || 0) + 1;
      updateLine(existing.key, {
        qty: String(nextQty),
        weightKg: match.unitMode === 'kg' ? match.kgPerPc * nextQty : existing.weightKg,
      });
    } else {
      const emptyFirst = lines.length === 1 && !lines[0].productId ? lines[0] : null;
      if (emptyFirst) {
        updateLine(emptyFirst.key, {
          productId: match.id,
          godam: pickBestGodam(match, warehouses),
          unitMode: match.unitMode,
          qty: '1',
          weightKg: match.kgPerPc,
          sellRate: String(match.sellPrice),
        });
      } else {
        setLines((prev) => [
          ...prev,
          {
            key: `l-${Date.now()}`,
            productId: match.id,
            godam: pickBestGodam(match, warehouses),
            unitMode: match.unitMode,
            qty: '1',
            weightKg: match.kgPerPc,
            sellRate: String(match.sellPrice),
          },
        ]);
      }
    }
    setSkuScanInput('');
    onShowToast(`Added ${match.brand} ${match.name} (${match.sku})`);
  };

  const handleBuilderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (document.activeElement?.getAttribute('data-sku-scanner') === 'true') return;
    const nonBlankLines = lines.filter((l) => l.productId.trim() !== '');
    if (nonBlankLines.length === 0) {
      onShowToast('Select at least one product before posting an invoice.');
      return;
    }
    setIsSubmitting(true);
    try {
      const numericPaid =
        paymentMethod === 'Credit'
          ? Number(paidAmount || 0)
          : Number(paidAmount || invoiceSubtotal);

      const res = createInvoice({
        customerId,
        walkInName: selectedBuilderCustomer?.isWalking ? walkInName : undefined,
        comment: comment.trim() || undefined,
        paymentMethod:
          selectedBuilderCustomer?.isWalking && paymentMethod === 'Credit' ? 'Cash' : paymentMethod,
        paidAmount: numericPaid,
        date,
        dueDate: paymentMethod === 'Credit' ? dueDate : undefined,
        lines: nonBlankLines.map((l) => ({
          productId: l.productId,
          godam: l.godam,
          unitMode: l.unitMode,
          qty: Math.max(0, Number(l.qty) || 0),
          weightKg: l.weightKg,
          sellRate: Math.max(0, Number(l.sellRate) || 0),
        })),
      });

      if (res.ok) {
        onShowToast(res.message);
        setPaidAmount('');
        setWalkInName('');
        setComment('');
        setDate(getKarachiTodayIso());
        setDateUnlocked(false);
        setLines([
          {
            key: `l-${Date.now()}`,
            productId: '',
            godam: '',
            unitMode: 'pc',
            qty: '',
            weightKg: 0,
            sellRate: '',
          },
        ]);
        if (res.invoice) {
          setSelectedInvoiceId(res.invoice.id);
          setActiveTab('desk');
          setActiveReceipt(res.invoice);
        }
      } else {
        onShowToast(res.error);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportExcel = async () => {
    const { exportErpWorkbookExcel } = await import('../utils/exportExcel');
    await exportErpWorkbookExcel({
      warehouses,
      products,
      customers,
      invoices,
      ledgerEntries,
      expenses,
      openingPayable: 0,
    });
    onShowToast('Exported Umair Autos Bills & Stock Workbook (.xlsx)');
  };

  const handleQuickSettle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    const amt = Math.max(0, Number(quickPayAmount) || 0);
    const res = recordPayment({
      customerId: selectedInvoice.customerId,
      invoiceId: selectedInvoice.id,
      amount: amt,
      method: quickPayMethod,
      entryType: 'Payment',
      date: getKarachiTodayIso(),
      note: `Settlement against ${selectedInvoice.id}`,
    });
    if (res.ok) {
      onShowToast(res.message);
      setPayingInvoiceId(null);
      setQuickPayAmount('');
    } else {
      onShowToast(res.error);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="maxim-bar text-[26px] sm:text-[30px] font-bold tracking-[-0.025em] text-[var(--text-primary)] leading-tight">
            Bills &amp; Invoices
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
            Live receipt preview, open sell rates &amp; {warehouses.length}-godown Karachi stock checks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer btn-press shadow-xs"
          >
            <DownloadSimple size={14} weight="bold" />
            <span>Export</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('builder')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-[var(--shadow-pill)]"
          >
            <Plus size={14} weight="bold" />
            <span>New invoice</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingTabs
          variant="segment"
          activeId={activeTab}
          onChange={setActiveTab}
          items={[
            { id: 'desk', label: 'Invoice desk', badge: invoices.length },
            { id: 'builder', label: 'New Invoice Builder' },
            { id: 'aging', label: 'Aging (AR)', badge: aging.overdueCount },
          ]}
        />
      </div>

      {/* Top Total Unpaid Summary Card (Interactive KPI Controls) */}
      <section className="cadra-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setActiveTab('aging')}
            className="text-left group cursor-pointer rounded-xl p-1.5 -m-1.5 hover:bg-[var(--bg-surface-subtle)] transition-colors"
          >
            <div className="text-[11.5px] font-medium text-[var(--text-muted)] group-hover:text-[var(--text-primary)]">
              Total unpaid khata · View Aging &gt;
            </div>
            <div className="text-[28px] sm:text-[32px] font-bold text-[var(--text-primary)] tabular-nums leading-tight mt-0.5">
              Rs {aging.totalUnpaid.toLocaleString()}
            </div>
          </button>

          <div className="flex-1 max-w-xl space-y-2">
            <div className="h-2.5 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden flex">
              <div
                className="h-full bg-[var(--accent-emerald)]"
                style={{ width: `${aging.segments.paidPct}%` }}
                title={`Settled ${aging.segments.paidPct}%`}
              />
              <div
                className="h-full bg-[var(--brand-navy)]"
                style={{ width: `${aging.segments.currentPct}%` }}
                title={`Current Khata ${aging.segments.currentPct}%`}
              />
              <div
                className="h-full bg-[var(--accent-amber)]"
                style={{ width: `${aging.segments.aging8to15Pct}%` }}
                title={`8–15d ${aging.segments.aging8to15Pct}%`}
              />
              <div
                className="h-full bg-[var(--brand-crimson)]"
                style={{ width: `${aging.segments.overdue16PlusPct}%` }}
                title={`16d+ Overdue ${aging.segments.overdue16PlusPct}%`}
              />
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-muted)] tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[var(--accent-emerald)]" />
                Settled ({aging.segments.paidPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[var(--brand-navy)]" />
                Current ({aging.segments.currentPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[var(--accent-amber)]" />
                8–15d ({aging.segments.aging8to15Pct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[var(--brand-crimson)]" />
                16d+ ({aging.segments.overdue16PlusPct}%)
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-[12px] tabular-nums">
          <button
            type="button"
            onClick={() => {
              setActiveTab('desk');
              setDeskFilter('overdue');
            }}
            className="text-left p-2.5 -m-2 rounded-xl hover:bg-[var(--brand-crimson-soft)]/50 transition-colors cursor-pointer"
          >
            <div className="text-[var(--text-muted)]">Overdue khata · Click to filter</div>
            <div className="text-[20px] font-bold text-[var(--brand-crimson)] mt-0.5">
              Rs {aging.overdueAmount.toLocaleString()}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">{aging.overdueCount} invoices</div>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('desk');
              setDeskFilter('all');
            }}
            className="text-left p-2.5 -m-2 rounded-xl hover:bg-[var(--bg-surface-subtle)] transition-colors cursor-pointer"
          >
            <div className="text-[var(--text-muted)]">Open current bills · View all</div>
            <div className="text-[20px] font-bold text-[var(--text-primary)] mt-0.5">
              Rs {aging.currentDueAmount.toLocaleString()}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">{aging.currentDueCount} current</div>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('aging')}
            className="text-left p-2.5 -m-2 rounded-xl hover:bg-[var(--bg-surface-subtle)] transition-colors cursor-pointer"
          >
            <div className="text-[var(--text-muted)]">Avg days to settle · Party aging</div>
            <div className="text-[20px] font-bold text-[var(--text-primary)] mt-0.5">
              {aging.avgDaysToPay} days
            </div>
            <div className="text-[11px] text-[var(--accent-emerald)]">Karachi shop turnaround</div>
          </button>
        </div>
      </section>

      {activeTab === 'desk' && (
        <InvoiceDeskTab
          warehouses={warehouses}
          showProfitAllowed={showProfitAllowed}
          filteredDeskInvoices={filteredDeskInvoices}
          deskFilter={deskFilter}
          onChangeDeskFilter={setDeskFilter}
          deskSearch={deskSearch}
          onChangeDeskSearch={setDeskSearch}
          deskDateFrom={deskDateFrom}
          deskDateTo={deskDateTo}
          onChangeDeskDateFrom={setDeskDateFrom}
          onChangeDeskDateTo={setDeskDateTo}
          deskSearchRef={deskSearchRef}
          selectedInvoice={selectedInvoice}
          onSelectInvoiceId={setSelectedInvoiceId}
          onCloseInvoice={() => setSelectedInvoiceId('')}
          invoiceStatuses={aging.invoiceStatuses}
          selectedStatusMeta={selectedStatusMeta}
          selectedCustomerObj={selectedCustomerObj}
          payingInvoiceId={payingInvoiceId}
          onStartPay={(inv) => {
            setPayingInvoiceId(inv.id);
            setQuickPayAmount(String(selectedStatusMeta?.balanceDue || 25000));
          }}
          onCancelPay={() => setPayingInvoiceId(null)}
          quickPayAmount={quickPayAmount}
          onChangeQuickPayAmount={setQuickPayAmount}
          quickPayMethod={quickPayMethod}
          onChangeQuickPayMethod={setQuickPayMethod}
          onQuickSettle={handleQuickSettle}
          onProcessReturn={processInvoiceReturn}
          onVoidInvoice={isAdmin1 ? voidInvoice : undefined}
          onOpenReceipt={(inv) => {
            setReceiptInitialLayout('a4');
            setReceiptAutoPrint(false);
            setActiveReceipt(inv);
          }}
          onPrintGodownParchi={(inv) => {
            setReceiptInitialLayout('parchi');
            setReceiptAutoPrint(true);
            setActiveReceipt(inv);
          }}
          onShowToast={onShowToast}
        />
      )}

      {activeTab === 'builder' && (
        <InvoiceBuilderTab
          showProfitAllowed={showProfitAllowed}
          builderFormRef={builderFormRef}
          builderCustomerRef={builderCustomerRef}
          warehouses={warehouses}
          brandConfigs={brandConfigs}
          products={products}
          customers={customers}
          invoices={invoices}
          customerId={customerId}
          onChangeCustomerId={setCustomerId}
          walkInName={walkInName}
          onChangeWalkInName={setWalkInName}
          comment={comment}
          onChangeComment={setComment}
          previousLedgerBalance={previousLedgerBalance}
          onOpenQuickAddCustomer={() => setShowAddCustomerModal(true)}
          selectedBuilderCustomer={selectedBuilderCustomer}
          paymentMethod={paymentMethod}
          onChangePaymentMethod={setPaymentMethod}
          paidAmount={paidAmount}
          onChangePaidAmount={setPaidAmount}
          date={date}
          onChangeDate={setDate}
          isAdmin1={isAdmin1}
          dateUnlocked={dateUnlocked}
          onLockDate={() => {
            setDateUnlocked(false);
            setDate(getKarachiTodayIso());
            onShowToast('Invoice date locked to today');
          }}
          onUnlockDateWithPassword={async (pwd) => {
            const ok = await verifyAdminPassword(pwd);
            if (ok) {
              setDateUnlocked(true);
              onShowToast('Invoice date unlocked for this bill (Owner)');
              return true;
            }
            onShowToast('Incorrect Owner password — invoice date remains locked to today');
            return false;
          }}
          dueDate={dueDate}
          onChangeDueDate={setDueDate}
          skuScanInput={skuScanInput}
          onChangeSkuScanInput={setSkuScanInput}
          onQuickSkuScan={handleQuickSkuScan}
          lines={lines}
          lineCalculations={lineCalculations}
          onAddDraftLine={addDraftLine}
          onUpdateLine={updateLine}
          onRemoveLine={(key) => setLines((prev) => prev.filter((l) => l.key !== key))}
          onSplitLine={splitLine}
          hasInsufficientGodamLine={hasInsufficientGodamLine}
          isSubmitting={isSubmitting}
          invoiceSubtotal={invoiceSubtotal}
          invoiceProfit={invoiceProfit}
          onSubmit={handleBuilderSubmit}
        />
      )}

      {activeTab === 'aging' && (
        <InvoiceAgingTab customers={customers} ledgerEntries={ledgerEntries} />
      )}

      <QuickCreateModals
        type={showAddCustomerModal ? 'customer' : null}
        onClose={() => setShowAddCustomerModal(false)}
        onShowToast={onShowToast}
        onCustomerCreated={(cust) => {
          setCustomerId(cust.id);
          setPaymentMethod('Credit');
        }}
      />

      <ReceiptModal
        invoice={activeReceipt}
        customerPhone={
          activeReceipt ? customers.find((x) => x.id === activeReceipt.customerId)?.phone : undefined
        }
        customerCity={
          activeReceipt ? customers.find((x) => x.id === activeReceipt.customerId)?.city : undefined
        }
        netLedgerDue={
          activeReceipt
            ? (() => {
                const c = customers.find((x) => x.id === activeReceipt.customerId);
                return c ? computeCustomerBalance(c, ledgerEntries).netReceivable : 0;
              })()
            : 0
        }
        initialLayout={receiptInitialLayout}
        autoPrint={receiptAutoPrint}
        onClose={() => {
          setActiveReceipt(null);
          setReceiptAutoPrint(false);
          setReceiptInitialLayout('a4');
        }}
        onShowToast={onShowToast}
      />
    </div>
  );
};
