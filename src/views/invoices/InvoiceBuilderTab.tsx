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
import { ProductSearchCombobox } from '../../components/ProductSearchCombobox';
import { LiveReceiptPreview } from '../../components/LiveReceiptPreview';

export interface DraftLine {
  key: string;
  productId: string;
  godam: GodamId;
  unitMode: UnitMode;
  qty: number;
  weightKg: number;
  sellRate: number;
}

export interface LineCalculationRow {
  line: DraftLine;
  prod?: Product;
  availability: GodamAvailabilityCheck | null;
  amounts: LineAmountResult;
}

interface InvoiceBuilderTabProps {
  isCashier: boolean;
  builderFormRef: React.RefObject<HTMLFormElement | null>;
  builderCustomerRef: React.RefObject<HTMLSelectElement | null>;
  warehouses: Warehouse[];
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  customerId: string;
  onChangeCustomerId: (id: string) => void;
  onOpenQuickAddCustomer: () => void;
  selectedBuilderCustomer?: Customer;
  paymentMethod: 'Cash' | 'Bank' | 'Credit';
  onChangePaymentMethod: (m: 'Cash' | 'Bank' | 'Credit') => void;
  paidAmount: string;
  onChangePaidAmount: (v: string) => void;
  date: string;
  onChangeDate: (d: string) => void;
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
  isCashier,
  builderFormRef,
  builderCustomerRef,
  warehouses,
  products,
  customers,
  invoices,
  customerId,
  onChangeCustomerId,
  onOpenQuickAddCustomer,
  selectedBuilderCustomer,
  paymentMethod,
  onChangePaymentMethod,
  paidAmount,
  onChangePaidAmount,
  date,
  onChangeDate,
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
  const canShowProfit = !isCashier && revealProfit;

  const totalPieces = lines.reduce((s, l) => s + l.qty, 0);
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
            {!isCashier && (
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
            <button
              type="button"
              onClick={onAddDraftLine}
              title="Shortcut: F2"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] font-medium cursor-pointer btn-press"
            >
              <Plus size={13} />
              <span>Add Line [F2]</span>
            </button>
          </div>
        </div>

        {isCashier && (
          <div className="p-2.5 rounded-xl bg-[var(--accent-amber)]/15 border border-[var(--accent-amber)]/35 text-[11.5px] font-medium text-[var(--accent-amber)]">
            Cashier View-Only Mode: you can preview bills and check live open rates, while posting bills is restricted to Admin.
          </div>
        )}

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

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] min-w-[205px]">
            <MagnifyingGlass size={13} className="text-[var(--text-muted)] shrink-0" />
            <input
              type="text"
              data-sku-scanner="true"
              value={skuScanInput}
              onChange={(e) => onChangeSkuScanInput(e.target.value)}
              onKeyDown={onQuickSkuScan}
              placeholder="Scan KI-2625 / type 26*25 + Enter"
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
              <select
                ref={builderCustomerRef}
                autoFocus
                value={customerId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  onChangeCustomerId(nextId);
                  const c = customers.find((x) => x.id === nextId);
                  if (c?.isWalking && paymentMethod === 'Credit') {
                    onChangePaymentMethod('Cash');
                  }
                }}
                className="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.city})
                  </option>
                ))}
              </select>
              {!isCashier && (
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
              )}
            </div>
          </div>

          <label className="sm:col-span-3 block">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Payment Mode
            </span>
            <select
              value={
                selectedBuilderCustomer?.isWalking && paymentMethod === 'Credit'
                  ? 'Cash'
                  : paymentMethod
              }
              onChange={(e) => onChangePaymentMethod(e.target.value as 'Cash' | 'Bank' | 'Credit')}
              className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <option value="Cash">Cash (Drawer)</option>
              <option value="Bank">Bank Transfer</option>
              {!selectedBuilderCustomer?.isWalking && (
                <option value="Credit">Khata / Credit</option>
              )}
            </select>
          </label>

          <label className="sm:col-span-4 block">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Invoice Date
            </span>
            <input
              type="date"
              value={date}
              onChange={(e) => onChangeDate(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            />
          </label>

          {paymentMethod === 'Credit' && !selectedBuilderCustomer?.isWalking && (
            <label className="sm:col-span-4 block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Agreed Due Date
              </span>
              <input
                type="date"
                value={dueDate}
                min={date}
                onChange={(e) => onChangeDueDate(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
            </label>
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
                      Search Item (Brand · Size · KI-2625 · Godam)
                    </span>
                    <ProductSearchCombobox
                      products={products}
                      warehouses={warehouses}
                      value={line.productId}
                      showCostHint={canShowProfit}
                      onSelect={(nextProd) =>
                        onUpdateLine(line.key, {
                          productId: nextProd.id,
                          godam: pickBestGodam(nextProd, warehouses),
                          unitMode: nextProd.unitMode,
                          sellRate: nextProd.sellPrice,
                          weightKg: nextProd.kgPerPc * line.qty,
                        })
                      }
                    />
                  </div>

                  <label className="sm:col-span-3 block">
                    <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                      Warehouse
                    </span>
                    <select
                      value={line.godam}
                      onChange={(e) => onUpdateLine(line.key, { godam: e.target.value as GodamId })}
                      className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} ({prod?.stockByGodam[w.id] ?? 0})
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
                      value={line.qty}
                      onChange={(e) => {
                        const q = Math.max(1, Number(e.target.value) || 1);
                        onUpdateLine(line.key, {
                          qty: q,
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
                      value={line.sellRate}
                      onChange={(e) =>
                        onUpdateLine(line.key, { sellRate: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold tabular-nums"
                    />
                  </label>

                  <div
                    className={
                      line.unitMode === 'kg'
                        ? 'sm:col-span-3 text-right tabular-nums'
                        : 'sm:col-span-5 text-right tabular-nums'
                    }
                  >
                    <div className="font-semibold text-[var(--text-primary)]">
                      Rs {amounts.lineTotal.toLocaleString()}
                    </div>
                    {canShowProfit && (
                      <div className="text-[10.5px] text-[var(--accent-emerald)] font-medium">
                        Cost Rs {prod?.avgCost.toLocaleString()} · +Rs{' '}
                        {amounts.lineProfit.toLocaleString()}
                      </div>
                    )}
                  </div>
                </div>

                {lastSold && (
                  <div className="text-[10.5px] text-[var(--accent-blue)] flex items-center justify-between">
                    <span>
                      Last sold to {selectedBuilderCustomer?.name}:{' '}
                      <strong>Rs {lastSold.rate.toLocaleString()}</strong> ({lastSold.date})
                    </span>
                    {line.sellRate !== lastSold.rate && (
                      <button
                        type="button"
                        onClick={() => onUpdateLine(line.key, { sellRate: lastSold.rate })}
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
                        available ({line.qty} requested). Switch or split below:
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
                              alt.available >= line.qty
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
                        Zero stock remaining across all {warehouses.length} warehouses.
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer Totals (Total Pieces + Masked Profit + Post) */}
        <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 text-[12px] tabular-nums">
            <span className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] font-semibold text-[var(--text-primary)]">
              Total Pieces: {totalPieces} pcs
            </span>
            <div>
              <span className="text-[var(--text-muted)]">Subtotal: </span>
              <strong className="text-[16px] text-[var(--text-primary)]">
                Rs {invoiceSubtotal.toLocaleString()}
              </strong>
            </div>
            {canShowProfit && (
              <div>
                <span className="text-[var(--text-muted)]">Est. Profit: </span>
                <strong className="text-[var(--accent-emerald)]">
                  Rs {invoiceProfit.toLocaleString()}
                </strong>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {paymentMethod === 'Credit' && (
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
            )}
            <button
              type="submit"
              disabled={isCashier || hasInsufficientGodamLine || isSubmitting}
              title="Shortcut: Ctrl+Enter"
              className="px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[12.5px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              {isCashier
                ? 'View Only (Cashier)'
                : isSubmitting
                  ? 'Saving...'
                  : 'Post Invoice [Ctrl+Enter]'}
            </button>
          </div>
        </div>
      </form>

      {/* Right Column: Live Sticky Receipt Preview Updating as You Build */}
      <div className="lg:col-span-5">
        <LiveReceiptPreview
          customer={selectedBuilderCustomer}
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
            qty: c.line.qty,
            weightKg: c.line.weightKg,
            sellRate: c.line.sellRate,
            amounts: c.amounts,
          }))}
          subtotal={invoiceSubtotal}
          paidAmount={numericPaid}
        />
      </div>
    </div>
  );
};
