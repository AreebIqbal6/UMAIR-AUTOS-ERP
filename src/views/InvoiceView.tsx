import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DownloadSimple, Plus } from '@phosphor-icons/react';
import { GodamId, Invoice } from '../schemas/erpSchemas';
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
    products,
    customers,
    suppliers,
    invoices,
    ledgerEntries,
    expenses,
    openingPayable,
    operatorRole,
    createInvoice,
    recordPayment,
    processInvoiceReturn,
  } = useErpStore();

  const isCashier = operatorRole === 'cashier';

  const [activeTab, setActiveTab] = useState<InvoiceTab>(initialTab);
  const [deskFilter, setDeskFilter] = useState<DeskFilter>('all');
  const [deskSearch, setDeskSearch] = useState('');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>(
    initialInvoiceId || invoices[0]?.id || ''
  );
  const [activeReceipt, setActiveReceipt] = useState<Invoice | null>(null);
  const [payingInvoiceId, setPayingInvoiceId] = useState<string | null>(null);
  const [quickPayAmount, setQuickPayAmount] = useState('');
  const [quickPayMethod, setQuickPayMethod] = useState<'Cash' | 'Bank'>('Cash');
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);

  const deskSearchRef = useRef<HTMLInputElement>(null);
  const builderFormRef = useRef<HTMLFormElement>(null);
  const builderCustomerRef = useRef<HTMLSelectElement>(null);

  const warehouseIds = useMemo(() => warehouses.map((w) => w.id), [warehouses]);

  const firstProd = products[0];
  const [customerId, setCustomerId] = useState(customers[1]?.id ?? customers[0]?.id ?? '');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Bank' | 'Credit'>('Cash');
  const [paidAmount, setPaidAmount] = useState('');
  const [date, setDate] = useState(() => getKarachiTodayIso());
  const [dueDate, setDueDate] = useState(() => addDaysToIso(getKarachiTodayIso(), 14));
  const [skuScanInput, setSkuScanInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>([
    {
      key: 'l-1',
      productId: firstProd?.id ?? '',
      godam: pickBestGodam(firstProd, warehouses),
      unitMode: firstProd?.unitMode ?? 'pc',
      qty: 1,
      weightKg: firstProd ? firstProd.kgPerPc : 0,
      sellRate: firstProd?.sellPrice ?? 53000,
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
      if (deskFilter === 'overdue' && meta?.status !== 'overdue') return false;
      if (deskFilter === 'partial' && meta?.status !== 'partial') return false;
      if (deskFilter === 'paid' && meta?.status !== 'paid') return false;
      if (!q) return true;
      return `${inv.id} ${inv.customerName} ${inv.date}`.toLowerCase().includes(q);
    });
  }, [invoices, aging.invoiceStatuses, deskFilter, deskSearch]);

  const selectedInvoice =
    filteredDeskInvoices.find((i) => i.id === selectedInvoiceId) ??
    invoices.find((i) => i.id === selectedInvoiceId) ??
    filteredDeskInvoices[0] ??
    invoices[0] ??
    null;

  const selectedStatusMeta = selectedInvoice ? aging.invoiceStatuses[selectedInvoice.id] : undefined;
  const selectedCustomerObj = selectedInvoice
    ? customers.find((c) => c.id === selectedInvoice.customerId)
    : undefined;

  const selectedBuilderCustomer = customers.find((c) => c.id === customerId);
  const lineCalculations = useMemo(
    () =>
      lines.map((line) => {
        const prod = products.find((p) => p.id === line.productId);
        const availability = prod
          ? checkGodamStockAvailability(prod, line.godam, line.qty, warehouseIds)
          : null;
        const amounts = computeLineAmounts({
          unitMode: line.unitMode,
          qty: line.qty,
          weightKg: line.weightKg,
          sellRate: line.sellRate,
          avgCost: prod?.avgCost ?? 0,
        });
        return { line, prod, availability, amounts };
      }),
    [lines, products, warehouseIds]
  );

  const hasInsufficientGodamLine = lineCalculations.some(
    (c) => c.availability && !c.availability.canFulfillFromSelected
  );
  const invoiceSubtotal = lineCalculations.reduce((s, r) => s + r.amounts.lineTotal, 0);
  const invoiceProfit = lineCalculations.reduce((s, r) => s + r.amounts.lineProfit, 0);

  const hasUnsavedBuilderDraft =
    activeTab === 'builder' &&
    (lines.length > 1 ||
      lines[0]?.qty !== 1 ||
      lines[0]?.productId !== (firstProd?.id ?? '') ||
      Boolean(paidAmount));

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
    const p = products[0];
    if (!p) return;
    setLines((prev) => [
      ...prev,
      {
        key: `l-${Date.now()}`,
        productId: p.id,
        godam: pickBestGodam(p, warehouses),
        unitMode: p.unitMode,
        qty: 1,
        weightKg: p.kgPerPc,
        sellRate: p.sellPrice,
      },
    ]);
  }, [products, warehouses]);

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
        if (e.key === '/') {
          e.preventDefault();
          e.stopPropagation();
          window.requestAnimationFrame(() => deskSearchRef.current?.focus());
          return;
        }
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
          if (lower === 'p' && selectedInvoice && !selectedCustomerObj?.isWalking && !isCashier) {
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
    isCashier,
  ]);

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const splitLine = (key: string, keepQty: number, altGodam: GodamId) => {
    setLines((prev) =>
      prev.flatMap((l) => {
        if (l.key !== key) return [l];
        const remQty = l.qty - keepQty;
        const ratioKeep = keepQty / l.qty;
        return [
          {
            ...l,
            qty: keepQty,
            weightKg: l.unitMode === 'kg' ? Number((l.weightKg * ratioKeep).toFixed(2)) : l.weightKg,
          },
          {
            ...l,
            key: `l-${Date.now()}-split`,
            godam: altGodam,
            qty: remQty,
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
      const nextQty = existing.qty + 1;
      updateLine(existing.key, {
        qty: nextQty,
        weightKg: match.unitMode === 'kg' ? match.kgPerPc * nextQty : existing.weightKg,
      });
    } else {
      setLines((prev) => [
        ...prev,
        {
          key: `l-${Date.now()}`,
          productId: match.id,
          godam: pickBestGodam(match, warehouses),
          unitMode: match.unitMode,
          qty: 1,
          weightKg: match.kgPerPc,
          sellRate: match.sellPrice,
        },
      ]);
    }
    setSkuScanInput('');
    onShowToast(`Added ${match.brand} ${match.name} (${match.sku})`);
  };

  const handleBuilderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (document.activeElement?.getAttribute('data-sku-scanner') === 'true') return;
    setIsSubmitting(true);
    try {
      const numericPaid =
        paymentMethod === 'Credit'
          ? Number(paidAmount || 0)
          : Number(paidAmount || invoiceSubtotal);

      const res = createInvoice({
        customerId,
        paymentMethod:
          selectedBuilderCustomer?.isWalking && paymentMethod === 'Credit' ? 'Cash' : paymentMethod,
        paidAmount: numericPaid,
        date,
        dueDate: paymentMethod === 'Credit' ? dueDate : undefined,
        lines: lines.map((l) => ({
          productId: l.productId,
          godam: l.godam,
          unitMode: l.unitMode,
          qty: l.qty,
          weightKg: l.weightKg,
          sellRate: l.sellRate,
        })),
      });

      if (res.ok) {
        onShowToast(res.message);
        setPaidAmount('');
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
      suppliers,
      invoices,
      ledgerEntries,
      expenses,
      openingPayable,
    });
    onShowToast('Exported Umair Autos Bills & Stock Workbook (.xlsx)');
  };

  const handleQuickSettle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    const amt = Math.max(0, Number(quickPayAmount) || 0);
    const res = recordPayment({
      customerId: selectedInvoice.customerId,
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
            Live receipt preview, open sell rates &amp; {warehouses.length}-warehouse Karachi stock checks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isCashier && (
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer btn-press shadow-xs"
            >
              <DownloadSimple size={14} weight="bold" />
              <span>Export</span>
            </button>
          )}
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

      {/* Top Total Unpaid Summary Card */}
      <section className="cadra-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <div className="text-[11.5px] font-medium text-[var(--text-muted)]">Total unpaid khata</div>
            <div className="text-[28px] sm:text-[32px] font-bold text-[var(--text-primary)] tabular-nums leading-tight mt-0.5">
              Rs {aging.totalUnpaid.toLocaleString()}
            </div>
          </div>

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
          <div>
            <div className="text-[var(--text-muted)]">Overdue khata</div>
            <div className="text-[20px] font-bold text-[var(--brand-crimson)] mt-0.5">
              Rs {aging.overdueAmount.toLocaleString()}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">{aging.overdueCount} invoices</div>
          </div>
          <div>
            <div className="text-[var(--text-muted)]">Open current bills</div>
            <div className="text-[20px] font-bold text-[var(--text-primary)] mt-0.5">
              Rs {aging.currentDueAmount.toLocaleString()}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">{aging.currentDueCount} current</div>
          </div>
          <div>
            <div className="text-[var(--text-muted)]">Avg days to settle</div>
            <div className="text-[20px] font-bold text-[var(--text-primary)] mt-0.5">
              {aging.avgDaysToPay} days
            </div>
            <div className="text-[11px] text-[var(--accent-emerald)]">Karachi shop turnaround</div>
          </div>
        </div>
      </section>

      {activeTab === 'desk' && (
        <InvoiceDeskTab
          warehouses={warehouses}
          isCashier={isCashier}
          filteredDeskInvoices={filteredDeskInvoices}
          deskFilter={deskFilter}
          onChangeDeskFilter={setDeskFilter}
          deskSearch={deskSearch}
          onChangeDeskSearch={setDeskSearch}
          deskSearchRef={deskSearchRef}
          selectedInvoice={selectedInvoice}
          onSelectInvoiceId={setSelectedInvoiceId}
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
          onOpenReceipt={setActiveReceipt}
          onShowToast={onShowToast}
        />
      )}

      {activeTab === 'builder' && (
        <InvoiceBuilderTab
          isCashier={isCashier}
          builderFormRef={builderFormRef}
          builderCustomerRef={builderCustomerRef}
          warehouses={warehouses}
          products={products}
          customers={customers}
          invoices={invoices}
          customerId={customerId}
          onChangeCustomerId={setCustomerId}
          onOpenQuickAddCustomer={() => setShowAddCustomerModal(true)}
          selectedBuilderCustomer={selectedBuilderCustomer}
          paymentMethod={paymentMethod}
          onChangePaymentMethod={setPaymentMethod}
          paidAmount={paidAmount}
          onChangePaidAmount={setPaidAmount}
          date={date}
          onChangeDate={setDate}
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
        onClose={() => setActiveReceipt(null)}
        onShowToast={onShowToast}
      />
    </div>
  );
};
