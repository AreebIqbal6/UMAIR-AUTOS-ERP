import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsLeftRight,
  ChartPieSlice,
  Cube,
  MagnifyingGlass,
  Package,
  PencilSimple,
  Plus,
  Warning,
  X,
} from '@phosphor-icons/react';
import {
  GodamId,
  PRODUCT_CATEGORIES,
  Product,
  ProductCategory,
  UnitMode,
} from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { filterProducts, getStockValuation, getTotalStock } from '../engine/inventory';
import { GodamsView } from './GodamsView';
import { GodamFiveDotStrip } from '../components/ActivityDotMatrix';
import { DataTable, ErpColumnDef } from '../components/DataTable';
import { SlidingTabs } from '../components/SlidingTabs';
import { getKarachiTodayIso } from '../utils/date';
import { isEditableTarget } from '../utils/keyboard';

interface InventoryViewProps {
  initialSubTab?: 'stock' | 'godams' | 'intake' | 'new-sku';
  onOpenTransfer: (productId?: string) => void;
  onShowToast: (msg: string) => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  initialSubTab = 'stock',
  onOpenTransfer,
  onShowToast,
}) => {
  const { warehouses, products, addStockIntake, addProduct, updateProductPricing } = useErpStore();
  const [subTab, setSubTab] = useState<'stock' | 'godams' | 'intake' | 'new-sku'>(initialSubTab);

  // Quick Price Edit Modal state
  const [editingPriceProduct, setEditingPriceProduct] = useState<Product | null>(null);
  const [editCostInput, setEditCostInput] = useState('');
  const [editSellInput, setEditSellInput] = useState('');
  const [mobilePage, setMobilePage] = useState(0);

  // New Product form state
  const [sku, setSku] = useState('');
  const [brand, setBrand] = useState('Alpha');
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState<ProductCategory>('Radiator');
  const [prodSize, setProdSize] = useState('');
  const [prodRows, setProdRows] = useState('5 Row');
  const [prodUnit, setProdUnit] = useState<UnitMode>('pc');
  const [prodCost, setProdCost] = useState('46000');
  const [prodSell, setProdSell] = useState('53000');
  const [prodKgPerPc, setProdKgPerPc] = useState('15');
  const [prodGodam, setProdGodam] = useState<GodamId>(warehouses[0]?.id ?? '1FA');
  const [prodQty, setProdQty] = useState('5');

  // Filter criteria (Brand Name, Size, Categories, Godam)
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.activeElement === searchInputRef.current) {
        searchInputRef.current?.blur();
        return;
      }
      if (isEditableTarget(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === '/' && subTab === 'stock') {
        e.preventDefault();
        e.stopPropagation();
        window.requestAnimationFrame(() => searchInputRef.current?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [subTab]);
  const [brandFilter, setBrandFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState<ProductCategory | 'All'>('All');
  const [sizeFilter, setSizeFilter] = useState('All');
  const [godamFilter, setGodamFilter] = useState<GodamId | 'All'>('All');

  // Batch intake form (maintains moving weighted average)
  const [intakeProductId, setIntakeProductId] = useState(products[0]?.id ?? '');
  const [intakeGodam, setIntakeGodam] = useState<GodamId>(warehouses[0]?.id ?? '1FA');
  const [intakeQty, setIntakeQty] = useState('10');
  const [intakeCost, setIntakeCost] = useState(String(products[0]?.avgCost ?? 46000));
  const [intakeDate, setIntakeDate] = useState(() => getKarachiTodayIso());

  const warehouseIds = useMemo(() => warehouses.map((w) => w.id), [warehouses]);
  const valuation = useMemo(
    () => getStockValuation(products, warehouseIds),
    [products, warehouseIds]
  );
  const lowStockItems = useMemo(
    () => products.filter((p) => getTotalStock(p) <= p.reorderPoint),
    [products]
  );

  const brands = useMemo(
    () => ['All', ...[...new Set(products.map((p) => p.brand))].sort()],
    [products]
  );
  const sizes = useMemo(
    () => ['All', ...[...new Set(products.map((p) => p.size))].sort()],
    [products]
  );

  const filteredProducts = useMemo(
    () =>
      filterProducts(products, {
        search,
        brand: brandFilter,
        category: categoryFilter,
        size: sizeFilter,
        godam: godamFilter,
      }),
    [products, search, brandFilter, categoryFilter, sizeFilter, godamFilter]
  );

  const mobilePageSize = 25;
  const mobileTotalPages = Math.max(1, Math.ceil(filteredProducts.length / mobilePageSize));
  const safeMobilePage = Math.min(mobilePage, mobileTotalPages - 1);
  const paginatedMobileProducts = useMemo(
    () =>
      filteredProducts.slice(
        safeMobilePage * mobilePageSize,
        (safeMobilePage + 1) * mobilePageSize
      ),
    [filteredProducts, safeMobilePage]
  );

  const inventoryColumns = useMemo<ErpColumnDef<Product>[]>(
    () => [
      {
        accessorKey: 'brand',
        header: 'Brand & Item',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div>
              <div className="font-semibold text-[var(--text-primary)]">
                {p.brand} · {p.name}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                {p.sku} · {p.unitMode === 'kg' ? `Per Kg (${p.kgPerPc} kg/pc)` : 'Per Piece'}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'category',
        header: 'Category · Size',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="text-[var(--text-secondary)]">
              <div>{p.category}</div>
              <div className="text-[11px] text-[var(--text-muted)]">{p.size}</div>
            </div>
          );
        },
      },
      {
        accessorKey: 'avgCost',
        header: 'Avg Cost',
        cell: ({ row }) => (
          <div className="text-right font-medium text-[var(--text-primary)]">
            Rs {row.original.avgCost.toLocaleString()}
          </div>
        ),
      },
      {
        accessorKey: 'sellPrice',
        header: 'Sell Rate',
        cell: ({ row }) => (
          <div className="text-right font-semibold text-[var(--accent-emerald)]">
            Rs {row.original.sellPrice.toLocaleString()}
          </div>
        ),
      },
      {
        id: 'godams',
        header: 'Warehouse Stock',
        enableSorting: false,
        cell: ({ row }) => <GodamFiveDotStrip product={row.original} warehouses={warehouses} />,
      },
      {
        id: 'totalStock',
        header: 'Total',
        accessorFn: (p) => getTotalStock(p),
        cell: ({ row }) => {
          const p = row.original;
          const total = getTotalStock(p);
          const isLow = total <= p.reorderPoint;
          return (
            <div className="text-right">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  isLow
                    ? 'bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]'
                    : 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                }`}
              >
                {total} pcs
              </span>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: 'Quick Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="text-right whitespace-nowrap space-x-1.5">
              <button
                type="button"
                onClick={() => {
                  setIntakeProductId(p.id);
                  setIntakeCost(String(p.avgCost));
                  setSubTab('intake');
                }}
                className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
              >
                + Batch
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingPriceProduct(p);
                  setEditCostInput(String(p.avgCost));
                  setEditSellInput(String(p.sellPrice));
                }}
                className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px] font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer inline-flex items-center gap-1"
              >
                <PencilSimple size={11} />
                <span>Rate</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenTransfer(p.id)}
                className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px] font-semibold text-[var(--accent-blue)] hover:border-[var(--border-strong)] cursor-pointer"
              >
                Transfer
              </button>
            </div>
          );
        },
      },
    ],
    [onOpenTransfer, warehouses]
  );

  const handleIntakeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addStockIntake({
      productId: intakeProductId,
      godam: intakeGodam,
      qty: Number(intakeQty),
      unitCost: Number(intakeCost),
      date: intakeDate,
    });
    if (res.ok) {
      onShowToast(res.message);
      setSubTab('stock');
    } else {
      onShowToast(res.error);
    }
  };

  const handleNewSkuSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addProduct({
      sku,
      brand,
      name: prodName,
      category: prodCategory,
      size: prodSize,
      rows: prodRows,
      unitMode: prodUnit,
      avgCost: Number(prodCost),
      sellPrice: Number(prodSell),
      kgPerPc: Number(prodKgPerPc) || 1,
      reorderPoint: 4,
      initialGodam: prodGodam,
      initialQty: Number(prodQty) || 0,
    });
    if (res.ok) {
      onShowToast(res.message);
      setSku('');
      setProdName('');
      setProdSize('');
      setSubTab('stock');
    } else {
      onShowToast(res.error);
    }
  };

  const handleSavePrice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPriceProduct) return;
    const res = updateProductPricing({
      productId: editingPriceProduct.id,
      avgCost: Number(editCostInput),
      sellPrice: Number(editSellInput),
    });
    if (res.ok) {
      onShowToast(res.message);
      setEditingPriceProduct(null);
    } else {
      onShowToast(res.error);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingTabs
          variant="sub-tabs"
          activeId={subTab}
          onChange={setSubTab}
          items={[
            { id: 'stock', label: 'Stock & Valuation' },
            { id: 'godams', label: `Warehouses (${warehouses.length})` },
            { id: 'intake', label: 'Purchase Intake' },
            { id: 'new-sku', label: '+ New SKU' },
          ]}
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('intake')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-primary)] cursor-pointer btn-press shadow-[var(--shadow-pill)]"
          >
            <Plus size={14} weight="bold" />
            <span>Add Batch</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenTransfer()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-active-pill)] text-[var(--text-active-pill)] text-[12px] font-medium cursor-pointer btn-press shadow-[var(--shadow-pill)]"
          >
            <ArrowsLeftRight size={14} />
            <span>Transfer Godam</span>
          </button>
        </div>
      </div>

      {subTab === 'godams' && <GodamsView onShowToast={onShowToast} />}

      {subTab === 'new-sku' && (
        <form onSubmit={handleNewSkuSubmit} className="cadra-card p-6 max-w-2xl space-y-4">
          <div>
            <h2 className="maxim-bar text-[16px] font-bold text-[var(--text-primary)]">
              Add New Radiator / Exchanger / Tank SKU
            </h2>
              <p className="text-[12px] text-[var(--text-muted)] m-0 mt-1">
              Supports Alpha, Ravi, King, Super Tech, Fuji, Landhi Classic, Road &amp; Aluminium items across all {warehouses.length} Karachi warehouses.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px]">
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">SKU Code</span>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="MX-RAD-30"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Brand / Make</span>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Category</span>
              <select
                value={prodCategory}
                onChange={(e) => setProdCategory(e.target.value as ProductCategory)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="sm:col-span-2 block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Product Name</span>
              <input
                type="text"
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                placeholder="e.g. CAT 3516 Heavy Remote Radiator"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Size / Spec</span>
              <input
                type="text"
                value={prodSize}
                onChange={(e) => setProdSize(e.target.value)}
                placeholder='e.g. 28" 5x28'
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Row / Spec</span>
              <input
                type="text"
                value={prodRows}
                onChange={(e) => setProdRows(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Billing Unit</span>
              <select
                value={prodUnit}
                onChange={(e) => setProdUnit(e.target.value as UnitMode)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              >
                <option value="pc">Per Piece (pc)</option>
                <option value="kg">Per Kilogram (kg)</option>
              </select>
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Kg per Pc</span>
              <input
                type="number"
                step="0.1"
                value={prodKgPerPc}
                onChange={(e) => setProdKgPerPc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Opening Cost (Rs)</span>
              <input
                type="number"
                value={prodCost}
                onChange={(e) => setProdCost(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Sell Rate (Rs)</span>
              <input
                type="number"
                value={prodSell}
                onChange={(e) => setProdSell(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Initial Warehouse · Qty</span>
              <div className="flex gap-1.5">
                <select
                  value={prodGodam}
                  onChange={(e) => setProdGodam(e.target.value as GodamId)}
                  className="px-2 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  value={prodQty}
                  onChange={(e) => setProdQty(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
              </div>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSubTab('stock')}
              className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              Save SKU to Catalog
            </button>
          </div>
        </form>
      )}

      {subTab === 'intake' && (
        <form onSubmit={handleIntakeSubmit} className="cadra-card p-6 max-w-2xl space-y-4">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Stock Purchase Intake · Weighted Average Costing
            </h2>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              Receiving new batches automatically recalculates moving weighted average cost across all godams.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px]">
            <label className="block sm:col-span-2">
              <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                Product (Brand · Size · Unit Mode)
              </span>
              <select
                value={intakeProductId}
                onChange={(e) => {
                  const id = e.target.value;
                  setIntakeProductId(id);
                  const found = products.find((p) => p.id === id);
                  if (found) setIntakeCost(String(found.avgCost));
                }}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.brand} · {p.name} ({p.unitMode.toUpperCase()}) — Current Avg Rs {p.avgCost.toLocaleString()}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                Receiving Warehouse
              </span>
              <select
                value={intakeGodam}
                onChange={(e) => setIntakeGodam(e.target.value as GodamId)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                Batch Date
              </span>
              <input
                type="date"
                value={intakeDate}
                onChange={(e) => setIntakeDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
            </label>

            <label className="block">
              <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                Quantity (pcs)
              </span>
              <input
                type="number"
                min={1}
                value={intakeQty}
                onChange={(e) => setIntakeQty(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] tabular-nums"
              />
            </label>

            <label className="block">
              <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                Purchase Rate (Rs per pc/kg)
              </span>
              <input
                type="number"
                min={1}
                value={intakeCost}
                onChange={(e) => setIntakeCost(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] tabular-nums"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSubTab('stock')}
              className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              Receive Stock &amp; Update Avg Cost
            </button>
          </div>
        </form>
      )}

      {subTab === 'stock' && (
        <>
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <article className="cadra-kpi-hero p-5 flex flex-col justify-between min-h-[120px]">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-kpi-hero-muted)]">
                <Package size={14} weight="bold" />
                <span>Stock Evaluation (Total)</span>
              </div>
              <div className="text-[26px] leading-none font-semibold tracking-[-0.03em] tabular-nums my-2">
                Rs {valuation.totalAmount.toLocaleString()}
              </div>
              <span className="inline-flex w-fit items-center px-2.5 py-0.5 rounded-full bg-[var(--bg-kpi-hero-chip)] text-[10.5px] font-medium tabular-nums">
                {valuation.totalSkus} SKUs
              </span>
            </article>

            <article className="cadra-kpi-accent p-5 flex flex-col justify-between min-h-[120px]">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-kpi-accent-muted)]">
                <Cube size={14} weight="bold" />
                <span>Units on Hand</span>
              </div>
              <div className="text-[26px] leading-none font-semibold tracking-[-0.03em] tabular-nums my-2">
                {valuation.totalUnits.toLocaleString()}
              </div>
              <span className="inline-flex w-fit items-center px-2.5 py-0.5 rounded-full bg-[var(--bg-kpi-accent-chip)] text-[10.5px] font-medium">
                {warehouses.length} Warehouses
              </span>
            </article>

            <article className="cadra-card p-5 flex flex-col justify-between min-h-[120px]">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <Warning size={14} weight="bold" className="text-[var(--accent-coral)]" />
                <span>At / Below Reorder</span>
              </div>
              <div className="text-[26px] leading-none font-semibold tracking-[-0.03em] text-[var(--text-primary)] tabular-nums my-2">
                {lowStockItems.length}
              </div>
              <span className="inline-flex w-fit items-center px-2.5 py-0.5 rounded-full bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] text-[10.5px] font-semibold">
                {lowStockItems.length === 0 ? 'All healthy' : 'Needs intake'}
              </span>
            </article>

            <article className="cadra-card p-5 flex flex-col justify-between min-h-[120px]">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <ChartPieSlice size={14} weight="bold" />
                <span>Where the money sits</span>
              </div>
              <div className="h-3 rounded-full bg-[var(--bg-surface-muted)] p-0.5 flex gap-0.5 overflow-hidden my-2">
                {valuation.byCategory.map((c) => (
                  <div
                    key={c.category}
                    title={`${c.category}: Rs ${c.amount.toLocaleString()} (${c.pct}%)`}
                    style={{ width: `${Math.max(4, c.pct)}%`, backgroundColor: c.color }}
                    className="h-full rounded-[3px]"
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] text-[var(--text-muted)] tabular-nums">
                {valuation.byCategory.slice(0, 4).map((c) => (
                  <span key={c.category}>
                    {c.category} {c.pct}%
                  </span>
                ))}
              </div>
            </article>
          </div>

          {/* Search & Multi-Faceted Filter Bar (Brand Name, Size, Categories, Godam) */}
          <section className="cadra-card p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-[12px]">
              <div className="relative">
                <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search 4 Row, 26&quot; 2x25, King..."
                  aria-label="Search inventory"
                  className="w-full pl-8 pr-8 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
                <kbd className="pointer-events-none hidden sm:inline-block absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[9.5px] font-mono text-[var(--text-muted)]">
                  /
                </kbd>
              </div>

              <select
                aria-label="Filter by brand"
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              >
                {brands.map((b) => (
                  <option key={b} value={b}>
                    Brand: {b}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as ProductCategory | 'All')}
                className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              >
                <option value="All">Category: All</option>
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by size"
                value={sizeFilter}
                onChange={(e) => setSizeFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              >
                {sizes.map((s) => (
                  <option key={s} value={s}>
                    Size: {s}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by warehouse"
                value={godamFilter}
                onChange={(e) => {
                  setGodamFilter(e.target.value as GodamId | 'All');
                  setMobilePage(0);
                }}
                className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              >
                <option value="All">Warehouse: All ({warehouses.length})</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Mobile Card List (< md) */}
            <div className="md:hidden space-y-2.5">
              {paginatedMobileProducts.map((p) => {
                const total = getTotalStock(p);
                const isLow = total <= p.reorderPoint;
                return (
                  <article
                    key={p.id}
                    className="p-3.5 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-2 text-[12px]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[var(--text-primary)]">
                          {p.brand} · {p.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {p.sku} · {p.category} · {p.size}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 tabular-nums ${
                          isLow
                            ? 'bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]'
                            : 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                        }`}
                      >
                        {total} pcs
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="text-[var(--text-muted)]">
                        Avg Rs <strong className="text-[var(--text-primary)]">{p.avgCost.toLocaleString()}</strong>
                      </span>
                      <span className="font-semibold text-[var(--accent-emerald)]">
                        Sell Rs {p.sellPrice.toLocaleString()}/{p.unitMode}
                      </span>
                    </div>
                    <GodamFiveDotStrip product={p} warehouses={warehouses} />
                    <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
                      <button
                        type="button"
                        onClick={() => {
                          setIntakeProductId(p.id);
                          setIntakeCost(String(p.avgCost));
                          setSubTab('intake');
                        }}
                        className="flex-1 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer"
                      >
                        + Batch
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPriceProduct(p);
                          setEditCostInput(String(p.avgCost));
                          setEditSellInput(String(p.sellPrice));
                        }}
                        className="flex-1 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                      >
                        Edit Rate
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenTransfer(p.id)}
                        className="flex-1 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--accent-blue)] cursor-pointer"
                      >
                        Transfer
                      </button>
                    </div>
                  </article>
                );
              })}
              {filteredProducts.length > mobilePageSize && (
                <div className="flex items-center justify-between pt-2 text-[11.5px] text-[var(--text-muted)]">
                  <span>
                    Page {safeMobilePage + 1} / {mobileTotalPages} ({filteredProducts.length} SKUs)
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={safeMobilePage === 0}
                      onClick={() => setMobilePage((p) => Math.max(0, p - 1))}
                      className="px-3 py-1 rounded-full border border-[var(--border-subtle)] disabled:opacity-40 cursor-pointer"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={safeMobilePage >= mobileTotalPages - 1}
                      onClick={() => setMobilePage((p) => Math.min(mobileTotalPages - 1, p + 1))}
                      className="px-3 py-1 rounded-full border border-[var(--border-subtle)] disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
              {filteredProducts.length === 0 && (
                <div className="py-6 text-center text-[12px] text-[var(--text-muted)]">
                  No products match the selected filter.
                </div>
              )}
            </div>

            {/* Desktop TanStack Table (md+) */}
            <div className="hidden md:block">
              <DataTable
                data={filteredProducts}
                columns={inventoryColumns}
                pageSize={25}
                emptyMessage="No products match the selected Brand, Size, Category, or Warehouse filter."
              />
            </div>
          </section>
        </>
      )}

      {editingPriceProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px]"
          onClick={() => setEditingPriceProduct(null)}
        >
          <form
            onSubmit={handleSavePrice}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md cadra-card p-5 space-y-4 shadow-[var(--shadow-dock)]"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
                  Update Rate · {editingPriceProduct.brand} {editingPriceProduct.name}
                </h3>
                <p className="text-[11.5px] text-[var(--text-muted)] m-0 mt-0.5">
                  SKU {editingPriceProduct.sku} · Replace placeholder prices with your exact market rates.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPriceProduct(null)}
                aria-label="Close rate editor"
                className="p-1 rounded-full text-[var(--text-muted)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-[12.5px]">
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Avg Cost (Rs/{editingPriceProduct.unitMode})
                </span>
                <input
                  type="number"
                  min={0}
                  autoFocus
                  value={editCostInput}
                  onChange={(e) => setEditCostInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Sell Rate (Rs/{editingPriceProduct.unitMode})
                </span>
                <input
                  type="number"
                  min={1}
                  value={editSellInput}
                  onChange={(e) => setEditSellInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingPriceProduct(null)}
                className="px-4 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
              >
                Save Rate
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
