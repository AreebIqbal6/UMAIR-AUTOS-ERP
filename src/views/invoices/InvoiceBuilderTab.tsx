import React, { useState } from 'react';
import {
  Eye,
  EyeSlash,
  MagnifyingGlass,
  Plus,
  Receipt,
  Trash,
  UserPlus,
  Warning,
} from '@phosphor-icons/react';
import {
  BrandMeta,
  Customer,
  GodamId,
  Invoice,
  Product,
  UnitMode,
  Warehouse,
} from '../../schemas/erpSchemas';
import type { LineAmountResult } from '../../engine/costing';
import {
  getCustomerLastRate,
  pickBestGodam,
  type GodamAvailabilityCheck,
} from '../../engine/inventory';
import { DatePickerInput } from '../../components/DatePickerInput';
import { ProductSearchCombobox, SearchableSelect } from '../../components/ProductSearchCombobox';
import { LiveReceiptPreview } from '../../components/LiveReceiptPreview';
import { AmountInWordsHint } from '../../components/AmountInWordsHint';
import { fmtNum } from '../../utils/format';

export interface DraftLine {
  key: string;
  productId: string;
  godam: GodamId;
  unitMode: UnitMode;
  qty: string;
  weightKg: number;
  sellRate: string;
}

export interface LineCalculationRow {
  line: DraftLine;
  prod?: Product;
  availability: GodamAvailabilityCheck | null;
  amounts: LineAmountResult;
}

interface InvoiceBuilderTabProps {
  showProfitAllowed: boolean;
  builderFormRef: React.RefObject<HTMLFormElement | null>;
  builderCustomerRef: React.RefObject<HTMLSelectElement | null>;
  warehouses: Warehouse[];
  brandConfigs?: Record<string, BrandMeta>;
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  customerId: string;
  onChangeCustomerId: (id: string) => void;
  walkInName: string;
  onChangeWalkInName: (v: string) => void;
  comment: string;
  onChangeComment: (v: string) => void;
  previousLedgerBalance: number;
  onOpenQuickAddCustomer: () => void;
  selectedBuilderCustomer?: Customer;
  paymentMethod: 'Cash' | 'Bank' | 'Credit';
  onChangePaymentMethod: (m: 'Cash' | 'Bank' | 'Credit') => void;
  paidAmount: string;
  onChangePaidAmount: (v: string) => void;
  date: string;
  onChangeDate: (d: string) => void;
  isAdmin1: boolean;
  dateUnlocked: boolean;
  onLockDate: () => void;
  onUnlockDateWithPassword: (pwd: string) => Promise<boolean>;
  dueDate: string;
  onChangeDueDate: (d: string) => void;
  skuScanInput: string;
  onChangeSkuScanInput: (v: string) => void;
  onQuickSkuScan: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  lines: DraftLine[];
  lineCalculations: LineCalculationRow[];
  onAddDraftLine: () => void;
  onUpdateLine: (key: string, patch: Partial<DraftLine>) => void;
  onRemoveLine: (key: string) => void;
  onSplitLine: (key: string, keepQty: number, altGodam: GodamId) => void;
  hasInsufficientGodamLine: boolean;
  isSubmitting: boolean;
  invoiceSubtotal: number;
  invoiceProfit: number;
  onSubmit: (e: React.FormEvent) => void;
}

export const InvoiceBuilderTab: React.FC<InvoiceBuilderTabProps> = ({
  showProfitAllowed,
  builderFormRef,
  builderCustomerRef: _builderCustomerRef,
  warehouses,
  brandConfigs,
  products,
  customers,
  invoices,
  customerId,
  onChangeCustomerId,
  walkInName,
  onChangeWalkInName,
  comment,
  onChangeComment,
  previousLedgerBalance,
  onOpenQuickAddCustomer,
  selectedBuilderCustomer,
  paymentMethod,
  onChangePaymentMethod,
  paidAmount,
  onChangePaidAmount,
  date,
  onChangeDate,
  isAdmin1,
  dateUnlocked,
  onLockDate,
  onUnlockDateWithPassword,
  dueDate,
  onChangeDueDate,
  skuScanInput,
  onChangeSkuScanInput,
  onQuickSkuScan,
  lines,
  lineCalculations,
  onAddDraftLine,
  onUpdateLine,
  onRemoveLine,
  onSplitLine,
  hasInsufficientGodamLine,
  isSubmitting,
  invoiceSubtotal,
  invoiceProfit,
  onSubmit,
}) => {
  // Cost & profit masked by default for customer-facing privacy
  const [revealProfit, setRevealProfit] = useState(false);
  const [showDateUnlock, setShowDateUnlock] = useState(false);
  const [dateUnlockPwd, setDateUnlockPwd] = useState('');
  const [showDateUnlockPwd, setShowDateUnlockPwd] = useState(false);
  const canShowProfit = showProfitAllowed && revealProfit;
  const hasNamedWalkIn = Boolean(selectedBuilderCustomer?.isWalking && walkInName.trim().length > 0);

  const totalPieces = lines.reduce((s, l) => s + Math.max(0, Number(l.qty) || 0), 0);
  const numericPaid =
    paymentMethod === 'Credit'
      ? Number(paidAmount || 0)
      : Number(paidAmount || invoiceSubtotal);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <form
        ref={builderFormRef}
        onSubmit={onSubmit}
        className="lg:col-span-7 cadra-card p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
            <Receipt size={16} />
            <span>Create New Bill</span>
          </div>
          <div className="flex items-center gap-2">
            {showProfitAllowed && (
              <button
                type="button"
                onClick={() => setRevealProfit((v) => !v)}
                aria-label={canShowProfit ? 'Hide cost and profit' : 'Show cost and profit'}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {canShowProfit ? <EyeSlash size={13} /> : <Eye size={13} />}
                <span>{canShowProfit ? 'Hide Profit' : 'Show Profit'}</span>
              </button>
            )}
          </div>
        </div>

        {/* 1-Click Presets + Hardware SKU Scanner */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {customers.slice(0, 4).map((c) => {
              const isCur = customerId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onChangeCustomerId(c.id);
                    onChangePaymentMethod(c.isWalking ? 'Cash' : 'Credit');
                  }}
                  className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer transition-colors ${
                    isCur
                      ? 'bg-[var(--brand-navy)] text-white'
                      : 'bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {c.isWalking ? 'Walking (Cash)' : `${c.name}`}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] min-w-[235px]">
            <MagnifyingGlass size={13} className="text-[var(--text-muted)] shrink-0" />
            <input
              type="text"
              data-sku-scanner="true"
              value={skuScanInput}
              onChange={(e) => onChangeSkuScanInput(e.target.value)}
              onKeyDown={onQuickSkuScan}
              placeholder="Scan or type SKU (KI-2625)"
              aria-label="Quick scan or type SKU"
              className="w-full bg-transparent text-[11.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            />
          </div>
        </div>

        {/* Customer (+ Add Customer Inline) / Payment / Date */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-[12px]">
          <div className="sm:col-span-5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Customer / Party
            </span>
            <div className="flex items-center gap-1.5">
              <div className="flex-1 min-w-0">
                <SearchableSelect
                  ariaLabel="Select Customer / Party"
                  value={customerId}
                  onChange={(nextId) => {
                    onChangeCustomerId(nextId);
                    const c = customers.find((x) => x.id === nextId);
                    if (c?.isWalking && paymentMethod === 'Credit') {
                      onChangePaymentMethod('Cash');
                    }
                  }}
                  placeholder="Type customer name..."
                  options={customers.map((c) => ({
                    value: c.id,
                    label: c.name,
                    sublabel: c.city,
                  }))}
                />
              </div>
              <button
                type="button"
                onClick={onOpenQuickAddCustomer}
                title="Add new customer immediately"
                aria-label="Add new customer"
                className="px-2.5 py-2 rounded-xl bg-[var(--brand-navy)] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 btn-press"
              >
                <UserPlus size={13} weight="bold" />
                <span>New</span>
              </button>
            </div>
            {selectedBuilderCustomer?.isWalking && (
              <input
                type="text"
                value={walkInName}
                onChange={(e) => onChangeWalkInName(e.target.value)}
                placeholder="Optional walk-in buyer / shop name"
                className="mt-1.5 w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-strong)] text-[11.5px]"
              />
            )}
          </div>

          <label className="sm:col-span-3 block">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Payment Mode
            </span>
            <select
              value={
                selectedBuilderCustomer?.isWalking && !hasNamedWalkIn && paymentMethod === 'Credit'
                  ? 'Cash'
                  : paymentMethod
              }
              onChange={(e) => onChangePaymentMethod(e.target.value as 'Cash' | 'Bank' | 'Credit')}
              className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <option value="Cash">Cash (Drawer)</option>
              <option value="Bank">Bank Transfer</option>
              {(!selectedBuilderCustomer?.isWalking || hasNamedWalkIn) && (
                <option value="Credit">
                  {hasNamedWalkIn ? 'End-of-Day Pending (Named Walk-In)' : 'Khata / Credit'}
                </option>
              )}
            </select>
          </label>

          <div className="sm:col-span-4">
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)] whitespace-nowrap">
                Bill Date
              </span>
              {!isAdmin1 ? (
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[9.5px] font-semibold text-[var(--text-muted)] whitespace-nowrap">
                  Today
                </span>
              ) : !dateUnlocked ? (
                <button
                  type="button"
                  onClick={() => setShowDateUnlock((v) => !v)}
                  className="text-[10px] font-semibold text-[var(--brand-crimson)] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Unlock Date
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onLockDate}
                  className="text-[10px] font-semibold text-[var(--accent-emerald)] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Lock Date
                </button>
              )}
            </div>
            <DatePickerInput
              ariaLabel="Invoice Date"
              disabled={!dateUnlocked}
              value={date}
              onChange={onChangeDate}
            />
            {showDateUnlock && !dateUnlocked && (
              <div className="mt-1.5 flex items-center gap-1">
                <div className="relative flex-1 min-w-0">
                  <input
                    type={showDateUnlockPwd ? 'text' : 'password'}
                    value={dateUnlockPwd}
                    onChange={(e) => setDateUnlockPwd(e.target.value)}
                    placeholder="Admin password"
                    aria-label="Admin password to unlock invoice date"
                    className="w-full px-2 py-1 pr-7 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDateUnlockPwd((v) => !v)}
                    aria-label={showDateUnlockPwd ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] cursor-pointer"
                  >
                    {showDateUnlockPwd ? <EyeSlash size={12} /> : <Eye size={12} />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await onUnlockDateWithPassword(dateUnlockPwd);
                    if (ok) {
                      setShowDateUnlock(false);
                      setDateUnlockPwd('');
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[var(--brand-navy)] text-white text-[10.5px] font-semibold cursor-pointer"
                >
                  Unlock
                </button>
              </div>
            )}
          </div>

          {paymentMethod === 'Credit' && (!selectedBuilderCustomer?.isWalking || hasNamedWalkIn) && (
            <div className="sm:col-span-4 block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Agreed Due Date
              </span>
              <DatePickerInput
                ariaLabel="Agreed Due Date"
                value={dueDate}
                onChange={onChangeDueDate}
              />
            </div>
          )}
        </div>

        {/* Invoice Lines with Universal Combobox Search & Open Sell Rate */}
        <div className="space-y-2.5">
          {lineCalculations.map(({ line, prod, availability, amounts }) => {
            const lastSold = prod ? getCustomerLastRate(invoices, customerId, prod.id) : null;
            return (
              <div
                key={line.key}
                className="p-3 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-2 text-[12px]"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-6">
                    <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                      Search Item (Brand · Size · KI-2625 · Godown)
                    </span>
                    <ProductSearchCombobox
                      products={products}
                      warehouses={warehouses}
                      brandConfigs={brandConfigs}
                      value={line.productId}
                      showCostHint={canShowProfit}
                      onSelect={(nextProd) => {
                        const qtyNum = Math.max(0, Number(line.qty) || 0);
                        onUpdateLine(line.key, {
                          productId: nextProd.id,
                          godam: pickBestGodam(nextProd, warehouses),
                          unitMode: nextProd.unitMode,
                          sellRate: '',
                          weightKg: nextProd.kgPerPc * qtyNum,
                        });
                      }}
                    />
                  </div>

                  <label className="sm:col-span-3 block">
                    <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                      Godown
                    </span>
                    <select
                      value={line.godam}
                      onChange={(e) => onUpdateLine(line.key, { godam: e.target.value as GodamId })}
                      className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                    >
                      <option value="">Select Godown</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {prod ? `${w.code} (${prod.stockByGodam[w.id] ?? 0} pcs)` : `${w.code} · ${w.name}`}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="sm:col-span-2 block">
                    <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                      Qty (pcs)
                    </span>
                    <input
                      type="number"
                      min={1}
                      placeholder="Qty"
                      value={line.qty}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        const rawVal = e.target.value;
                        const q = Math.max(0, Number(rawVal) || 0);
                        onUpdateLine(line.key, {
                          qty: rawVal,
                          weightKg: prod ? prod.kgPerPc * q : line.weightKg,
                        });
                      }}
                      className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] tabular-nums"
                    />
                  </label>

                  <div className="sm:col-span-1 flex justify-end">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        aria-label="Remove line"
                        onClick={() => onRemoveLine(line.key)}
                        className="p-2 rounded-lg text-[var(--accent-coral)] hover:bg-[var(--accent-coral-soft)] cursor-pointer"
                      >
                        <Trash size={14} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center">
                  <label className="sm:col-span-3 block">
                    <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                      Unit Mode
                    </span>
                    <select
                      value={line.unitMode}
                      onChange={(e) =>
                        onUpdateLine(line.key, { unitMode: e.target.value as UnitMode })
                      }
                      className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                    >
                      <option value="pc">Per Pc</option>
                      <option value="kg">Per Kg</option>
                    </select>
                  </label>

                  {line.unitMode === 'kg' && (
                    <label className="sm:col-span-3 block">
                      <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                        Weight (kg)
                      </span>
                      <input
                        type="number"
                        min={1}
                        step="0.5"
                        value={line.weightKg}
                        onChange={(e) =>
                          onUpdateLine(line.key, { weightKg: Number(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] tabular-nums"
                      />
                    </label>
                  )}

                  <label className={line.unitMode === 'kg' ? 'sm:col-span-3 block' : 'sm:col-span-4 block'}>
                    <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                      Open Sell Rate (Rs/{line.unitMode})
                    </span>
                    <input
                      type="number"
                      min={1}
                      placeholder="Rate"
                      value={line.sellRate}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => onUpdateLine(line.key, { sellRate: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold tabular-nums"
                    />
                    <AmountInWordsHint value={line.sellRate} />
                  </label>

                  <div
                    className={
                      line.unitMode === 'kg'
                        ? 'sm:col-span-3 text-right tabular-nums'
                        : 'sm:col-span-5 text-right tabular-nums'
                    }
                  >
                    <div className="font-semibold text-[var(--text-primary)]">
                      Rs {fmtNum(amounts.lineTotal)}
                    </div>
                    {canShowProfit && (
                      <div className="text-[10.5px] text-[var(--accent-emerald)] font-medium">
                        Cost Rs {fmtNum(prod?.avgCost ?? 0)} · +Rs{' '}
                        {fmtNum(amounts.lineProfit)}
                      </div>
                    )}
                  </div>
                </div>

                {lastSold && (
                  <div className="text-[10.5px] text-[var(--accent-blue)] flex items-center justify-between">
                    <span>
                      Last sold to {selectedBuilderCustomer?.name}:{' '}
                      <strong>Rs {fmtNum(lastSold.rate)}</strong> ({lastSold.date})
                    </span>
                    {Number(line.sellRate) !== lastSold.rate && (
                      <button
                        type="button"
                        onClick={() => onUpdateLine(line.key, { sellRate: String(lastSold.rate) })}
                        className="underline font-semibold cursor-pointer"
                      >
                        Apply Last Rate
                      </button>
                    )}
                  </div>
                )}

                {availability && !availability.canFulfillFromSelected && (
                  <div className="p-2.5 rounded-xl bg-[var(--brand-crimson-soft)] border border-[var(--brand-crimson)]/35 space-y-2 text-[11.5px]">
                    <div className="flex items-start gap-1.5 font-semibold text-[var(--brand-crimson)]">
                      <Warning size={14} weight="fill" className="mt-0.5 shrink-0" />
                      <span>
                        Insufficient stock in {line.godam}: {availability.availableInSelected} pcs
                        available ({Number(line.qty) || 0} requested). Switch or split below:
                      </span>
                    </div>
                    {availability.alternateGodams.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 pl-5">
                        {availability.alternateGodams.map((alt) => (
                          <button
                            key={alt.godam}
                            type="button"
                            onClick={() => onUpdateLine(line.key, { godam: alt.godam })}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer btn-press ${
                              alt.available >= (Number(line.qty) || 0)
                                ? 'bg-[var(--brand-navy)] text-white'
                                : 'bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-primary)]'
                            }`}
                          >
                            Switch to {alt.godam} ({alt.available} pcs)
                          </button>
                        ))}
                        {availability.availableInSelected > 0 &&
                          availability.alternateGodams[0] &&
                          availability.alternateGodams[0].available >= availability.shortfall && (
                            <button
                              type="button"
                              onClick={() =>
                                onSplitLine(
                                  line.key,
                                  availability.availableInSelected,
                                  availability.alternateGodams[0].godam
                                )
                              }
                              className="px-2.5 py-1 rounded-full bg-[var(--accent-emerald)] text-white text-[11px] font-semibold cursor-pointer btn-press"
                            >
                              Split: {availability.availableInSelected} ({line.godam}) +{' '}
                              {availability.shortfall} ({availability.alternateGodams[0].godam})
                            </button>
                          )}
                      </div>
                    ) : (
                      <div className="pl-5 text-[11px] text-[var(--brand-crimson)]">
                        Zero stock remaining across all {warehouses.length} godowns.
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onAddDraftLine}
              title="Shortcut: F2"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              <Plus size={13} weight="bold" />
              <span>Add Line [F2]</span>
            </button>
          </div>
        </div>

        {/* Overall Invoice Comment / Remarks */}
        <label className="block text-[12px]">
          <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
            Invoice Comment / Remarks (printed at bottom of receipt)
          </span>
          <input
            type="text"
            maxLength={240}
            value={comment}
            onChange={(e) => onChangeComment(e.target.value)}
            placeholder="e.g. Bilty #, delivery note, or special packing instruction"
            className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
          />
        </label>

        {/* Footer Totals (Total Pieces + Masked Profit + Post) */}
        <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 text-[12px] tabular-nums">
            <span className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] font-semibold text-[var(--text-primary)]">
              Total Pieces: {totalPieces} pcs
            </span>
            <div>
              <span className="text-[var(--text-muted)]">Subtotal: </span>
              <strong className="text-[16px] text-[var(--text-primary)]">
                Rs {fmtNum(invoiceSubtotal)}
              </strong>
              <AmountInWordsHint value={invoiceSubtotal} />
            </div>
            {canShowProfit && (
              <div>
                <span className="text-[var(--text-muted)]">Est. Profit: </span>
                <strong className="text-[var(--accent-emerald)]">
                  Rs {fmtNum(invoiceProfit)}
                </strong>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {paymentMethod === 'Credit' && (
              <div className="flex flex-col">
                <input
                  type="number"
                  min={0}
                  max={invoiceSubtotal}
                  value={paidAmount}
                  onChange={(e) => onChangePaidAmount(e.target.value)}
                  placeholder="Advance paid (Rs)"
                  aria-label="Advance paid amount"
                  className="w-36 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] tabular-nums"
                />
                <AmountInWordsHint value={paidAmount} className="max-w-[160px] px-1" />
              </div>
            )}
            <button
              type="submit"
              disabled={hasInsufficientGodamLine || isSubmitting}
              title="Shortcut: Ctrl+Enter"
              className="px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[12.5px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              {isSubmitting ? 'Saving...' : 'Post Invoice [Ctrl+Enter]'}
            </button>
          </div>
        </div>
      </form>

      {/* Right Column: Live Sticky Receipt Preview Updating as You Build */}
      <div className="lg:col-span-5">
        <LiveReceiptPreview
          customer={selectedBuilderCustomer}
          walkInName={walkInName}
          comment={comment}
          previousLedgerBalance={previousLedgerBalance}
          paymentMethod={
            selectedBuilderCustomer?.isWalking && paymentMethod === 'Credit'
              ? 'Cash'
              : paymentMethod
          }
          date={date}
          dueDate={paymentMethod === 'Credit' ? dueDate : undefined}
          lines={lineCalculations.map((c) => ({
            key: c.line.key,
            prod: c.prod,
            unitMode: c.line.unitMode,
            qty: Math.max(0, Number(c.line.qty) || 0),
            weightKg: c.line.weightKg,
            sellRate: Math.max(0, Number(c.line.sellRate) || 0),
            amounts: c.amounts,
          }))}
          subtotal={invoiceSubtotal}
          paidAmount={numericPaid}
        />
      </div>
    </div>
  );
};
