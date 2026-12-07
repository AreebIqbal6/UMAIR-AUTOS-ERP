import React from 'react';
import { MagnifyingGlass, Plus, Receipt, Trash, Warning } from '@phosphor-icons/react';
import {
  Customer,
  GodamId,
  Product,
  UnitMode,
  Warehouse,
} from '../../schemas/erpSchemas';
import type { LineAmountResult } from '../../engine/costing';
import { pickBestGodam, type GodamAvailabilityCheck } from '../../engine/inventory';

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
  builderFormRef: React.RefObject<HTMLFormElement | null>;
  builderCustomerRef: React.RefObject<HTMLSelectElement | null>;
  warehouses: Warehouse[];
  products: Product[];
  customers: Customer[];
  customerId: string;
  onChangeCustomerId: (id: string) => void;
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
  builderFormRef,
  builderCustomerRef,
  warehouses,
  products,
  customers,
  customerId,
  onChangeCustomerId,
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
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <form ref={builderFormRef} onSubmit={onSubmit} className="lg:col-span-8 cadra-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
            <Receipt size={16} />
            <span>Create New Bill (Karachi Stock Check &amp; Per-Pc / Per-Kg)</span>
          </div>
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

        {/* 1-Click Fast Party & Mode Presets + Hardware SKU Scanner */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-[var(--text-muted)] mr-1">1-Click Preset:</span>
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
                  {c.isWalking ? 'Walking (Cash)' : `${c.name} (Khata)`}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] min-w-[200px]">
            <MagnifyingGlass size={13} className="text-[var(--text-muted)] shrink-0" />
            <input
              type="text"
              data-sku-scanner="true"
              value={skuScanInput}
              onChange={(e) => onChangeSkuScanInput(e.target.value)}
              onKeyDown={onQuickSkuScan}
              placeholder="Scan SKU / type code + Enter..."
              aria-label="Quick scan or type SKU"
              className="w-full bg-transparent text-[11.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12px]">
          <label className="block">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Customer / Walking
            </span>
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
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.city})
                </option>
              ))}
            </select>
          </label>

          <label className="block">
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
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <option value="Cash">Cash (Drawer)</option>
              <option value="Bank">Bank Transfer</option>
              {!selectedBuilderCustomer?.isWalking && (
                <option value="Credit">Ledger Credit / Partial</option>
              )}
            </select>
          </label>

          <label className="block">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Invoice Date
            </span>
            <input
              type="date"
              value={date}
              onChange={(e) => onChangeDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            />
          </label>

          {paymentMethod === 'Credit' && !selectedBuilderCustomer?.isWalking && (
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Agreed Due Date
              </span>
              <input
                type="date"
                value={dueDate}
                min={date}
                onChange={(e) => onChangeDueDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
            </label>
          )}
        </div>

        <div className="space-y-3">
          {lineCalculations.map(({ line, prod, availability, amounts }) => (
            <div
              key={line.key}
              className="p-3.5 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-2.5 text-[12px]"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <label className="sm:col-span-5 block">
                  <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                    Product
                  </span>
                  <select
                    value={line.productId}
                    onChange={(e) => {
                      const nextProd = products.find((p) => p.id === e.target.value);
                      if (nextProd) {
                        onUpdateLine(line.key, {
                          productId: nextProd.id,
                          godam: pickBestGodam(nextProd, warehouses),
                          unitMode: nextProd.unitMode,
                          sellRate: nextProd.sellPrice,
                          weightKg: nextProd.kgPerPc * line.qty,
                        });
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.brand} · {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="sm:col-span-2 block">
                  <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                    Godam
                  </span>
                  <select
                    value={line.godam}
                    onChange={(e) => onUpdateLine(line.key, { godam: e.target.value as GodamId })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.name} ({prod?.stockByGodam[w.id] ?? 0})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="sm:col-span-2 block">
                  <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                    Unit
                  </span>
                  <select
                    value={line.unitMode}
                    onChange={(e) => onUpdateLine(line.key, { unitMode: e.target.value as UnitMode })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  >
                    <option value="pc">Per Pc</option>
                    <option value="kg">Per Kg</option>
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
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] tabular-nums"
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

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-center">
                {line.unitMode === 'kg' && (
                  <label className="block">
                    <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                      Total Weight (kg)
                    </span>
                    <input
                      type="number"
                      min={1}
                      step="0.5"
                      value={line.weightKg}
                      onChange={(e) =>
                        onUpdateLine(line.key, { weightKg: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] tabular-nums"
                    />
                  </label>
                )}

                <label className="block">
                  <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                    Sell Rate (Rs/{line.unitMode})
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={line.sellRate}
                    onChange={(e) =>
                      onUpdateLine(line.key, { sellRate: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] tabular-nums"
                  />
                </label>

                <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  Avg Cost:{' '}
                  <strong className="text-[var(--text-primary)]">
                    Rs {prod?.avgCost.toLocaleString()}
                  </strong>
                </div>

                <div className="text-right tabular-nums">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Rs {amounts.lineTotal.toLocaleString()}
                  </div>
                  <div className="text-[10.5px] text-[var(--accent-emerald)] font-medium">
                    Profit Rs {amounts.lineProfit.toLocaleString()}
                  </div>
                </div>
              </div>

              {availability && !availability.canFulfillFromSelected && (
                <div className="p-2.5 rounded-xl bg-[var(--brand-crimson-soft)] border border-[var(--brand-crimson)]/35 space-y-2 text-[11.5px]">
                  <div className="flex items-start gap-1.5 font-semibold text-[var(--brand-crimson)]">
                    <Warning size={14} weight="fill" className="mt-0.5 shrink-0" />
                    <span>
                      Insufficient stock in {line.godam}: only {availability.availableInSelected}{' '}
                      pcs available ({line.qty} requested, short by {availability.shortfall} pcs).
                      Select another Godam below:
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
                      Zero stock remaining across all {warehouses.length} warehouses for this SKU. Reduce quantity or record a stock intake batch first.
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 text-[12px] tabular-nums">
            <div>
              <span className="text-[var(--text-muted)]">Subtotal: </span>
              <strong className="text-[16px] text-[var(--text-primary)]">
                Rs {invoiceSubtotal.toLocaleString()}
              </strong>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Est. Profit: </span>
              <strong className="text-[var(--accent-emerald)]">
                Rs {invoiceProfit.toLocaleString()}
              </strong>
            </div>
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
              disabled={hasInsufficientGodamLine || isSubmitting}
              title="Shortcut: Ctrl+Enter"
              className="px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[12.5px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              {isSubmitting ? 'Saving...' : 'Post Invoice [Ctrl+Enter]'}
            </button>
          </div>
        </div>
      </form>

      <aside className="lg:col-span-4 cadra-card p-5 space-y-3">
        <h3 className="maxim-bar text-[14px] font-bold text-[var(--text-primary)]">
          Karachi Godam Stock Summary
        </h3>
        <p className="text-[12px] text-[var(--text-muted)] leading-relaxed">
          Every bill locks live Weighted Average Cost automatically and checks your selected Karachi
          warehouse, offering 1-click switch or split if stock is in another warehouse.
        </p>
        <div className="space-y-2 text-[12px] pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Selected Account</span>
            <strong className="text-[var(--text-primary)]">{selectedBuilderCustomer?.name}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">City / Route</span>
            <strong className="text-[var(--text-primary)]">{selectedBuilderCustomer?.city}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Total Lines</span>
            <strong className="text-[var(--text-primary)] tabular-nums">{lines.length}</strong>
          </div>
        </div>
      </aside>
    </div>
  );
};
