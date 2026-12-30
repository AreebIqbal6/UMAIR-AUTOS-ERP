import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FloppyDisk,
  Plus,
  Printer,
  Trash,
  UserPlus,
  WhatsappLogo,
} from '@phosphor-icons/react';
import { GodamId, Invoice } from '../../schemas/erpSchemas';
import { computeLineAmounts } from '../../engine/costing';
import { getTotalStock, pickBestGodam } from '../../engine/inventory';
import { computeCustomerBalance } from '../../engine/ledger';
import { useErpStore } from '../../store/useErpStore';
import { ProductSearchCombobox } from '../../components/ProductSearchCombobox';
import { LiveReceiptPreview } from '../../components/LiveReceiptPreview';
import { ReceiptModal } from '../../components/ReceiptModal';
import { QuickCreateModals } from '../../components/QuickCreateModals';
import { getKarachiTodayIso } from '../../utils/date';
import { formatPkr, pluralize, WALKING_CUSTOMER_LABEL } from '../../utils/format';
import { buildWhatsAppUrl, generateInvoiceWhatsAppText } from '../../utils/whatsapp';

interface DraftLine {
  key: string;
  productId: string;
  godam: GodamId;
  qty: string;
  sellRate: string;
}

interface NewBillViewProps {
  onShowToast: (msg: string) => void;
}

const WALKING_ID = 'c-walking';

export const NewBillView: React.FC<NewBillViewProps> = ({ onShowToast }) => {
  const {
    warehouses,
    brandConfigs,
    products,
    customers,
    ledgerEntries,
    bankAccounts,
    shopSettings,
    operatorRole,
    createInvoice,
  } = useErpStore();

  const activeProducts = useMemo(() => products.filter((p) => !p.archivedAt), [products]);
  const activeBanks = useMemo(() => bankAccounts.filter((b) => b.isActive), [bankAccounts]);
  const walkingCustomer = customers.find((c) => c.isWalking) ?? customers[0];
  const defaultCustomerId = walkingCustomer?.id ?? WALKING_ID;

  const [customerId, setCustomerId] = useState<string>(defaultCustomerId);
  const [walkInName, setWalkInName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<
    'Cash' | 'Bank Transfer' | 'JazzCash' | 'Easypaisa' | 'Credit'
  >('Cash');
  const [bankAccountId, setBankAccountId] = useState<string>(activeBanks[0]?.id ?? '');
  const [paidNow, setPaidNow] = useState('');
  const [date, setDate] = useState<string>(() => getKarachiTodayIso());
  const [dueDate, setDueDate] = useState<string>(() => getKarachiTodayIso());
  const [comment, setComment] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([
    { key: 'l-1', productId: '', godam: warehouses[0]?.id ?? '1FA', qty: '1', sellRate: '' },
  ]);
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [receiptInvoice, setReceiptInvoice] = useState<Invoice | null>(null);
  const lineKeySeq = useRef(2);
  const linesContainerRef = useRef<HTMLDivElement>(null);

  const selectedCustomer = customers.find((c) => c.id === customerId) ?? walkingCustomer;
  const previousBalance = useMemo(() => {
    if (!selectedCustomer || selectedCustomer.isWalking) return 0;
    return computeCustomerBalance(selectedCustomer, ledgerEntries).netReceivable;
  }, [selectedCustomer, ledgerEntries]);

  const addEmptyLine = () => {
    const key = `l-${lineKeySeq.current++}`;
    setLines((prev) => [
      ...prev,
      { key, productId: '', godam: warehouses[0]?.id ?? '1FA', qty: '1', sellRate: '' },
    ]);
    window.setTimeout(() => {
      const inputs = linesContainerRef.current?.querySelectorAll<HTMLInputElement>(
        'input[role="combobox"]'
      );
      inputs?.[inputs.length - 1]?.focus();
    }, 30);
  };

  // F2 keyboard shortcut adds & focuses a new product line
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        addEmptyLine();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouses]);

  const computedLines = useMemo(() => {
    return lines.map((l) => {
      const prod = activeProducts.find((p) => p.id === l.productId);
      const qtyNum = Math.max(0, Math.floor(Number(l.qty) || 0));
      const rateNum = Math.max(0, Math.round(Number(l.sellRate) || 0));
      const avail = prod ? (prod.stockByGodam[l.godam] ?? 0) : 0;
      const amounts = computeLineAmounts({
        unitMode: 'pc',
        qty: qtyNum,
        weightKg: 0,
        sellRate: rateNum,
        avgCost: 0, // Zero cost/profit calculation exposed on Counter
      });
      return {
        ...l,
        prod,
        qtyNum,
        rateNum,
        avail,
        amounts,
      };
    });
  }, [lines, activeProducts]);

  const validLines = computedLines.filter((l) => l.prod && l.qtyNum > 0 && l.rateNum > 0);
  const subtotal = validLines.reduce((s, l) => s + l.amounts.lineTotal, 0);
  const totalPieces = validLines.reduce((s, l) => s + l.qtyNum, 0);
  const isCredit = paymentMethod === 'Credit';
  const effectivePaid = isCredit
    ? Math.min(subtotal, Math.max(0, Math.round(Number(paidNow) || 0)))
    : subtotal;

  const resetForm = () => {
    setCustomerId(defaultCustomerId);
    setWalkInName('');
    setPaymentMethod('Cash');
    setPaidNow('');
    setComment('');
    setLines([
      {
        key: `l-${lineKeySeq.current++}`,
        productId: '',
        godam: warehouses[0]?.id ?? '1FA',
        qty: '1',
        sellRate: '',
      },
    ]);
  };

  const handleSubmit = (status: 'draft' | 'posted', openWhatsApp = false) => {
    if (validLines.length === 0) {
      onShowToast('Add at least one item with quantity and sell rate.');
      return;
    }
    const res = createInvoice({
      customerId,
      walkInName: selectedCustomer?.isWalking ? walkInName.trim() || undefined : undefined,
      comment: comment.trim() || undefined,
      status,
      paymentMethod,
      bankAccountId:
        paymentMethod === 'Bank Transfer' ||
        paymentMethod === 'JazzCash' ||
        paymentMethod === 'Easypaisa'
          ? bankAccountId
          : undefined,
      paidAmount: status === 'draft' ? 0 : effectivePaid,
      date,
      dueDate: isCredit ? dueDate : undefined,
      lines: validLines.map((l) => ({
        productId: l.productId,
        godam: l.godam,
        unitMode: 'pc',
        qty: l.qtyNum,
        weightKg: 0,
        sellRate: l.rateNum,
      })),
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    if (res.invoice) {
      if (openWhatsApp) {
        const netDue =
          selectedCustomer && !selectedCustomer.isWalking
            ? previousBalance + Math.max(0, res.invoice.subtotal - res.invoice.paidAmount)
            : undefined;
        window.open(
          buildWhatsAppUrl(
            generateInvoiceWhatsAppText(res.invoice, netDue),
            selectedCustomer?.phone
          ),
          '_blank',
          'noopener,noreferrer'
        );
      } else if (status === 'posted') {
        setReceiptInvoice(res.invoice);
      }
    }
    resetForm();
  };

  const nonCashMethod =
    paymentMethod === 'Bank Transfer' ||
    paymentMethod === 'JazzCash' ||
    paymentMethod === 'Easypaisa';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-8 space-y-4">
        <div className="cadra-card p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7 space-y-1">
              <label
                htmlFor="bill-customer"
                className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
              >
                Customer
              </label>
              <div className="flex items-center gap-2">
                <select
                  id="bill-customer"
                  value={customerId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setCustomerId(nextId);
                    const c = customers.find((x) => x.id === nextId);
                    if (c?.isWalking && paymentMethod === 'Credit') setPaymentMethod('Cash');
                  }}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.isWalking ? WALKING_CUSTOMER_LABEL : `${c.name} (${c.city})`}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowAddCustomer(true)}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--brand-navy)] text-[12px] font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  <UserPlus size={14} />
                  <span>New</span>
                </button>
              </div>
            </div>

            <div className="sm:col-span-5 space-y-1">
              <label
                htmlFor="bill-date"
                className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
              >
                Bill Date
              </label>
              <input
                id="bill-date"
                type="date"
                value={date}
                disabled={operatorRole !== 'admin'}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] tabular-nums disabled:opacity-65"
              />
            </div>
          </div>

          {selectedCustomer?.isWalking && (
            <div className="space-y-1">
              <label
                htmlFor="walkin-buyer"
                className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
              >
                Buyer Name (optional)
              </label>
              <input
                id="walkin-buyer"
                type="text"
                value={walkInName}
                onChange={(e) => setWalkInName(e.target.value)}
                placeholder="Optional name for receipt"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
              />
            </div>
          )}

          {/* Line Items */}
          <div className="space-y-2.5" ref={linesContainerRef}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Items ({pluralize(totalPieces, 'pc')})
              </span>
              <button
                type="button"
                onClick={addEmptyLine}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--brand-navy)] text-[12px] font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                <Plus size={13} weight="bold" />
                <span>Add Item</span>
                <kbd className="text-[10px] px-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[var(--text-muted)]">
                  F2
                </kbd>
              </button>
            </div>

            {computedLines.map((line, idx) => (
              <div
                key={line.key}
                className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-6 space-y-1">
                    <span className="block text-[10.5px] font-semibold text-[var(--text-muted)]">
                      Item #{idx + 1} (Search SKU, brand, size)
                    </span>
                    <ProductSearchCombobox
                      products={activeProducts}
                      warehouses={warehouses}
                      brandConfigs={brandConfigs}
                      value={line.productId}
                      showCostHint={false}
                      onSelect={(prod) => {
                        const best = pickBestGodam(prod, warehouses);
                        setLines((prev) =>
                          prev.map((x) =>
                            x.key === line.key
                              ? {
                                  ...x,
                                  productId: prod.id,
                                  godam: best,
                                  sellRate: prod.sellPrice > 0 ? String(prod.sellPrice) : x.sellRate,
                                }
                              : x
                          )
                        );
                      }}
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-1">
                    <label
                      htmlFor={`godam-${line.key}`}
                      className="block text-[10.5px] font-semibold text-[var(--text-muted)]"
                    >
                      Godown
                    </label>
                    <select
                      id={`godam-${line.key}`}
                      value={line.godam}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) =>
                            x.key === line.key ? { ...x, godam: e.target.value } : x
                          )
                        )
                      }
                      className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12px]"
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} ({line.prod ? (line.prod.stockByGodam[w.id] ?? 0) : 0})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2 space-y-1">
                    <label
                      htmlFor={`qty-${line.key}`}
                      className="block text-[10.5px] font-semibold text-[var(--text-muted)]"
                    >
                      Qty
                    </label>
                    <input
                      id={`qty-${line.key}`}
                      type="number"
                      min={1}
                      value={line.qty}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) =>
                            x.key === line.key ? { ...x, qty: e.target.value } : x
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-1">
                    <label
                      htmlFor={`rate-${line.key}`}
                      className="block text-[10.5px] font-semibold text-[var(--text-muted)]"
                    >
                      Sell Rate (Rs)
                    </label>
                    <input
                      id={`rate-${line.key}`}
                      type="number"
                      min={1}
                      value={line.sellRate}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x) =>
                            x.key === line.key ? { ...x, sellRate: e.target.value } : x
                          )
                        )
                      }
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <span>
                    {line.prod ? (
                      <>
                        Available in <strong>{line.godam}</strong>:{' '}
                        <strong
                          className={
                            line.avail < line.qtyNum
                              ? 'text-[var(--accent-coral)]'
                              : 'text-[var(--accent-emerald)]'
                          }
                        >
                          {pluralize(line.avail, 'pc')}
                        </strong>{' '}
                        · Total stock: {pluralize(getTotalStock(line.prod), 'pc')}
                      </>
                    ) : (
                      'Pick a product above'
                    )}
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-[var(--text-primary)] tabular-nums">
                      {formatPkr(line.amounts.lineTotal)}
                    </span>
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((x) => x.key !== line.key))}
                        aria-label={`Remove item ${idx + 1}`}
                        className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-coral)] cursor-pointer"
                      >
                        <Trash size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Payment Row */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2 border-t border-[var(--border-subtle)]">
            <div className="sm:col-span-4 space-y-1">
              <label
                htmlFor="bill-payment-method"
                className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
              >
                Payment Method
              </label>
              <select
                id="bill-payment-method"
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(
                    e.target.value as
                      | 'Cash'
                      | 'Bank Transfer'
                      | 'JazzCash'
                      | 'Easypaisa'
                      | 'Credit'
                  )
                }
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
              >
                <option value="Cash">Cash</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="JazzCash">JazzCash</option>
                <option value="Easypaisa">Easypaisa</option>
                {!selectedCustomer?.isWalking && <option value="Credit">Credit (Khata)</option>}
              </select>
            </div>

            {nonCashMethod && (
              <div className="sm:col-span-4 space-y-1">
                <label
                  htmlFor="bill-bank-account"
                  className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
                >
                  Account / Wallet
                </label>
                <select
                  id="bill-bank-account"
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
                >
                  {activeBanks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.type})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {isCredit && (
              <>
                <div className="sm:col-span-4 space-y-1">
                  <label
                    htmlFor="bill-paid-now"
                    className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
                  >
                    Paid Now (Rs)
                  </label>
                  <input
                    id="bill-paid-now"
                    type="number"
                    min={0}
                    max={subtotal}
                    value={paidNow}
                    onChange={(e) => setPaidNow(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] tabular-nums"
                  />
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <label
                    htmlFor="bill-due-date"
                    className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
                  >
                    Due Date
                  </label>
                  <input
                    id="bill-due-date"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] tabular-nums"
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-12 space-y-1">
              <label
                htmlFor="bill-note"
                className="block text-[11.5px] font-semibold text-[var(--text-secondary)]"
              >
                Bill Note (optional)
              </label>
              <input
                id="bill-note"
                type="text"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Bilty #, vehicle, or delivery note..."
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => handleSubmit('draft')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px] font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              <FloppyDisk size={15} />
              <span>Save Draft</span>
            </button>
            <button
              type="button"
              onClick={() => handleSubmit('posted', true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-whatsapp)] hover:bg-[var(--brand-whatsapp-hover)] text-[#072613] text-[12.5px] font-bold cursor-pointer btn-press"
            >
              <WhatsappLogo size={16} weight="fill" />
              <span>Post &amp; WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => handleSubmit('posted', false)}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[var(--brand-navy)] hover:bg-[var(--brand-navy-mid)] text-white text-[12.5px] font-semibold cursor-pointer btn-press"
            >
              <Printer size={15} weight="bold" />
              <span>Post &amp; Print</span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Sticky Receipt Preview */}
      <div className="lg:col-span-4">
        <LiveReceiptPreview
          customer={selectedCustomer}
          walkInName={walkInName}
          comment={comment}
          previousLedgerBalance={previousBalance}
          paymentMethod={paymentMethod}
          date={date}
          dueDate={isCredit ? dueDate : undefined}
          lines={computedLines.map((l) => ({
            key: l.key,
            prod: l.prod,
            unitMode: 'pc',
            qty: l.qtyNum,
            weightKg: 0,
            sellRate: l.rateNum,
            amounts: l.amounts,
          }))}
          subtotal={subtotal}
          paidAmount={effectivePaid}
          shopSettings={shopSettings}
        />
      </div>

      <QuickCreateModals
        type={showAddCustomer ? 'customer' : null}
        onClose={() => setShowAddCustomer(false)}
        onShowToast={onShowToast}
        onCustomerCreated={(c) => setCustomerId(c.id)}
      />

      <ReceiptModal
        invoice={receiptInvoice}
        customerPhone={customers.find((c) => c.id === receiptInvoice?.customerId)?.phone}
        customerCity={customers.find((c) => c.id === receiptInvoice?.customerId)?.city}
        onClose={() => setReceiptInvoice(null)}
        onShowToast={onShowToast}
      />
    </div>
  );
};
