import React, { useMemo, useState } from 'react';
import { Check, Info, Plus, Truck, Warehouse, X } from '@phosphor-icons/react';
import { ProductCategory } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { SlidingTabs } from '../components/SlidingTabs';

type GodamCategoryFilter = 'All' | ProductCategory;

const COLOR_OPTIONS = ['#0f2a4d', '#0d7a4e', '#9a6d16', '#b45309', '#6d28d9', '#be123c'];

export const GodamsView: React.FC<{ onShowToast?: (msg: string) => void }> = ({
  onShowToast,
}) => {
  const { warehouses, products, inboundOrders, receiveInboundOrder, addWarehouse } = useErpStore();
  const [filter, setFilter] = useState<GodamCategoryFilter>('All');
  const [hoveredBin, setHoveredBin] = useState<{ godam: string; idx: number; status: string } | null>(
    null
  );

  // Add New Warehouse modal/panel state
  const [showAddForm, setShowAddForm] = useState(false);
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whSubtitle, setWhSubtitle] = useState('');
  const [whBins, setWhBins] = useState('120');
  const [whColor, setWhColor] = useState(COLOR_OPTIONS[0]);

  const visibleProducts = useMemo(
    () => (filter === 'All' ? products : products.filter((p) => p.category === filter)),
    [products, filter]
  );

  const handleAddWarehouse = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addWarehouse({
      code: whCode,
      name: whName,
      subtitle: whSubtitle,
      capacityBins: Number(whBins) || 120,
      accentColor: whColor,
    });
    if (res.ok) {
      onShowToast?.(res.message);
      setWhCode('');
      setWhName('');
      setWhSubtitle('');
      setWhBins('120');
      setShowAddForm(false);
    } else {
      onShowToast?.(res.error);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingTabs
          variant="segment"
          activeId={filter}
          onChange={setFilter}
          items={[
            { id: 'All', label: 'All stock' },
            { id: 'Radiator', label: 'Radiators' },
            { id: 'Aluminium', label: 'Aluminium' },
            { id: 'Aluminium Core', label: 'Cores' },
            { id: 'Frame & Patti', label: 'Frame & Patti' },
            { id: 'Coolant & Misc', label: 'Coolant' },
            { id: 'Scrap', label: 'Scrap' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
            <Info size={13} />
            <span>Live {warehouses.length} Warehouses synced with invoicing &amp; transfers</span>
          </span>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press shadow-xs"
          >
            <Plus size={13} weight="bold" />
            <span>New Warehouse</span>
          </button>
        </div>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleAddWarehouse}
          className="cadra-card p-5 space-y-4 border-2 border-[var(--brand-navy)]/20"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[14.5px] font-bold text-[var(--text-primary)]">
                Add New Warehouse / Shop Location
              </h3>
              <p className="text-[11.5px] text-[var(--text-muted)] m-0">
                Instantly available across Inventory, Stock Transfers, Invoices, Filters &amp; Excel exports.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              aria-label="Close warehouse form"
              className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[12px]">
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Short Code (2-12 chars)
              </span>
              <input
                type="text"
                value={whCode}
                onChange={(e) => setWhCode(e.target.value.toUpperCase())}
                placeholder="e.g. W8 or SHD"
                maxLength={12}
                required
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] uppercase"
              />
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Warehouse Name
              </span>
              <input
                type="text"
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                placeholder="e.g. Shershah Yard"
                maxLength={60}
                required
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Location / Note
              </span>
              <input
                type="text"
                value={whSubtitle}
                onChange={(e) => setWhSubtitle(e.target.value)}
                placeholder="e.g. Plot 14 · Heavy Stock"
                maxLength={100}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Rack Bays &amp; Tag Color
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={15}
                  max={500}
                  value={whBins}
                  onChange={(e) => setWhBins(e.target.value)}
                  className="w-20 px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
                <div className="flex items-center gap-1">
                  {COLOR_OPTIONS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setWhColor(hex)}
                      aria-label={`Select color ${hex}`}
                      className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                        whColor === hex ? 'scale-115 ring-2 ring-offset-1 ring-[var(--text-primary)]' : ''
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
            >
              Save Warehouse
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {warehouses.map((gMeta) => {
          const itemsInGodam = visibleProducts
            .map((p) => {
              const qty = p.stockByGodam[gMeta.id] || 0;
              const mult = p.unitMode === 'kg' ? p.kgPerPc : 1;
              return {
                id: p.id,
                label: `${p.brand} · ${p.name}`,
                units: qty,
                value: Math.round(qty * mult * p.avgCost),
              };
            })
            .filter((x) => x.units > 0)
            .sort((a, b) => b.value - a.value);

          const godamInbounds = inboundOrders.filter(
            (o) => o.targetGodam === gMeta.id && o.status === 'In Transit'
          );
          const totalUnits = itemsInGodam.reduce((s, x) => s + x.units, 0);
          const totalValue = itemsInGodam.reduce((s, x) => s + x.value, 0);
          const usedBins =
            totalUnits === 0
              ? 0
              : Math.min(gMeta.capacityBins, Math.max(itemsInGodam.length, Math.round(totalUnits * 0.45)));
          const inboundQty = godamInbounds.reduce((s, o) => s + o.qty, 0);
          const inboundBins = Math.min(
            Math.max(0, gMeta.capacityBins - usedBins),
            inboundQty > 0 ? Math.max(2, Math.ceil(inboundQty / 5)) : 0
          );
          const inboundStart = Math.max(usedBins, gMeta.capacityBins - inboundBins - 4);
          const usedPct = Math.min(100, Math.round((usedBins / gMeta.capacityBins) * 100));

          const cells = Array.from({ length: gMeta.capacityBins }, (_, i) => {
            if (i < usedBins) return 'used';
            if (i >= inboundStart && i < inboundStart + inboundBins) return 'inbound';
            return 'free';
          });

          return (
            <article key={gMeta.id} className="cadra-card overflow-hidden flex flex-col justify-between">
              <div>
                <div className="h-[3px] w-full" style={{ backgroundColor: gMeta.accentColor }} />
                <div className="p-5">
                  <div className="flex items-start gap-3 mb-4">
                    <span
                      className="min-w-9 h-9 px-2 rounded-xl flex items-center justify-center text-[11px] font-bold shrink-0"
                      style={{
                        backgroundColor: `${gMeta.accentColor}20`,
                        color: gMeta.accentColor,
                      }}
                    >
                      {gMeta.code}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-semibold text-[var(--text-primary)] leading-tight truncate">
                        {gMeta.name}
                      </h3>
                      <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate m-0">
                        {gMeta.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] mb-2">
                    <span className="text-[var(--text-secondary)] tabular-nums">
                      <strong className="font-semibold text-[var(--text-primary)]">{usedPct}%</strong> of{' '}
                      {gMeta.capacityBins} bays used
                    </span>
                    <div className="inline-flex items-center gap-2.5 text-[10.5px] text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: gMeta.accentColor }} />
                        Used
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-[2px] bg-[var(--bg-surface-muted)]" />
                        Free
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-[2px] bg-[var(--accent-amber)] opacity-85" />
                        Inbound
                      </span>
                    </div>
                  </div>

                  <div className="relative">
                    <div
                      className="grid gap-[2.5px]"
                      style={{ gridTemplateColumns: `repeat(${gMeta.cols}, minmax(0, 1fr))` }}
                    >
                      {cells.map((status, idx) => (
                        <div
                          key={idx}
                          onMouseEnter={() => setHoveredBin({ godam: gMeta.id, idx, status })}
                          onMouseLeave={() => setHoveredBin(null)}
                          className={`aspect-square rounded-[2px] ${
                            status === 'free'
                              ? 'bg-[var(--bg-surface-muted)]'
                              : status === 'inbound'
                                ? 'bg-[var(--accent-amber)] opacity-85'
                                : ''
                          }`}
                          style={
                            status === 'used'
                              ? { backgroundColor: gMeta.accentColor, opacity: idx % 5 === 0 ? 0.8 : 0.95 }
                              : undefined
                          }
                        />
                      ))}
                    </div>
                    {hoveredBin?.godam === gMeta.id && (
                      <div className="pointer-events-none absolute -top-7 right-0 px-2 py-0.5 rounded bg-[var(--bg-dock)] text-white text-[10px] font-medium tabular-nums">
                        {gMeta.code}-Bay-{hoveredBin.idx + 1} · {hoveredBin.status}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-4">
                    <div className="rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] px-2.5 py-2">
                      <div className="text-[10px] text-[var(--text-muted)]">Valuation</div>
                      <div className="text-[12.5px] font-semibold text-[var(--text-primary)] tabular-nums mt-0.5">
                        Rs {(totalValue / 1000).toFixed(0)}k
                      </div>
                    </div>
                    <div className="rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] px-2.5 py-2">
                      <div className="text-[10px] text-[var(--text-muted)]">Units</div>
                      <div className="text-[12.5px] font-semibold text-[var(--text-primary)] tabular-nums mt-0.5">
                        {totalUnits}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] px-2.5 py-2">
                      <div className="text-[10px] text-[var(--text-muted)]">SKUs</div>
                      <div className="text-[12.5px] font-semibold text-[var(--text-primary)] tabular-nums mt-0.5">
                        {itemsInGodam.length}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-[var(--border-subtle)]">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)] mb-2">
                      MOST VALUE IN {gMeta.code}
                    </div>
                    <div className="space-y-2">
                      {itemsInGodam.slice(0, 3).map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-2 text-[11.5px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 h-5 rounded-md bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
                              <Warehouse size={11} />
                            </span>
                            <span className="truncate font-medium text-[var(--text-primary)]">{item.label}</span>
                          </div>
                          <span className="font-semibold text-[var(--text-primary)] tabular-nums shrink-0">
                            {item.units} pcs
                          </span>
                        </div>
                      ))}
                      {itemsInGodam.length === 0 && (
                        <div className="text-[11.5px] text-[var(--text-muted)]">
                          No stock yet in {gMeta.code} — ready for intake or transfer.
                        </div>
                      )}
                    </div>
                  </div>

                  {godamInbounds.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-[0.07em] text-[var(--accent-amber)] flex items-center gap-1">
                        <Truck size={12} weight="bold" />
                        <span>Inbound Shipments ({godamInbounds.length})</span>
                      </div>
                      {godamInbounds.map((inb) => (
                        <div
                          key={inb.id}
                          className="flex items-center justify-between gap-2 text-[11px] p-2 rounded-xl bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/25"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--text-primary)] truncate">
                              {inb.productLabel}
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
                              +{inb.qty} pcs · ETA {inb.etaDate}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const res = receiveInboundOrder(inb.id);
                              onShowToast?.(res.ok ? res.message : res.error);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--accent-emerald)] text-white text-[10.5px] font-semibold shrink-0 cursor-pointer btn-press"
                          >
                            <Check size={11} weight="bold" />
                            <span>Receive</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
