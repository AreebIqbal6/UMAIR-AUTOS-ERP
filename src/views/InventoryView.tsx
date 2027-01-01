import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsLeftRight,
  Cube,
  FileText,
  Lock,
  MagnifyingGlass,
  Package,
  PencilSimple,
  Plus,
  SlidersHorizontal,
  Trash,
  Warning,
  X,
} from '@phosphor-icons/react';
import {
  canSeeProfit,
  canTransferStock,
  FIN_TYPES,
  FinType,
  GodamId,
  isAnyAdmin,
  PRODUCT_CATEGORIES,
  Product,
  ProductCategory,
  ReceivingBatch,
} from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { generateSmartSku } from '../data/inventoryCatalog';
import { filterProducts, getStockValuation, getTotalStock, matchesProductQuery } from '../engine/inventory';
import { GodamsView } from './GodamsView';
import { GodamFiveDotStrip } from '../components/ActivityDotMatrix';
import { DataTable, ErpColumnDef } from '../components/DataTable';
import { ProductSearchCombobox, SearchableSelect } from '../components/ProductSearchCombobox';
import { DatePickerInput } from '../components/DatePickerInput';
import { QuickCreateType } from '../components/QuickCreateModals';
import { ReceivingBatchModal } from '../components/ReceivingBatchModal';
import { SlidingTabs } from '../components/SlidingTabs';
import { BulkRateEditorModal } from './inventory/BulkRateEditorModal';
import { AmountInWordsHint } from '../components/AmountInWordsHint';
import { getKarachiTodayIso } from '../utils/date';
import { fmtNum } from '../utils/format';

interface InventoryViewProps {
  initialSubTab?: 'stock' | 'godams' | 'intake' | 'new-sku';
  onOpenTransfer: (productId?: string) => void;
  onOpenQuickModal?: (modal: QuickCreateType) => void;
  onShowToast: (msg: string) => void;
}

interface BatchDraftLine {
  productId: string;
  qty: string;
  unitCost: string;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  initialSubTab = 'stock',
  onOpenTransfer,
  onOpenQuickModal,
  onShowToast,
}) => {
  const {
    warehouses,
    brands: storeBrands,
    brandConfigs,
    products,
    suppliers,
    receivingBatches,
    operatorRole,
    profileVisibility,
    receiveBatchInvoice,
    addProduct,
    updateProductPricing,
    updateProductDetails,
    archiveProduct,
    requestPriceChangeApproval,
  } = useErpStore();
  const isAdminStock = isAnyAdmin(operatorRole);
  const canTransfer = canTransferStock(operatorRole);
  const isCashier = operatorRole === 'counter';
  const showProfit = canSeeProfit(operatorRole, profileVisibility);

  const [subTab, setSubTab] = useState<'stock' | 'godams' | 'intake' | 'new-sku'>(initialSubTab);
  const effectiveSubTab =
    !isAdminStock && (subTab === 'intake' || subTab === 'new-sku') ? 'stock' : subTab;
  const [rateReqProduct, setRateReqProduct] = useState<Product | null>(null);
  const [rateReqSellInput, setRateReqSellInput] = useState('');
  const [rateReqReason, setRateReqReason] = useState('');
  const [showAllSkusFlat, setShowAllSkusFlat] = useState(false);
  const [stockKpiMode, setStockKpiMode] = useState<
    'all' | 'high_value' | 'in_stock' | 'low_stock' | 'out_of_stock'
  >('all');
  const stockTableRef = useRef<HTMLElement>(null);

  // Quick Price Edit / Item Details / Archive modal state
  const [editingPriceProduct, setEditingPriceProduct] = useState<Product | null>(null);
  const [editCostInput, setEditCostInput] = useState('');
  const [editSellInput, setEditSellInput] = useState('');
  const [editNameInput, setEditNameInput] = useState('');
  const [editReorderInput, setEditReorderInput] = useState('');
  const [showBulkRates, setShowBulkRates] = useState(false);
  const [previewBatch, setPreviewBatch] = useState<ReceivingBatch | null>(null);
  const [mobilePage, setMobilePage] = useState(0);

  // New Product form state (zero pre-filled defaults)
  const [sku, setSku] = useState('');
  const [brand, setBrand] = useState(storeBrands[0] ?? 'Alpha');
  const [prodSize, setProdSize] = useState('');
  const [prodRows, setProdRows] = useState('');
  const [prodFinType, setProdFinType] = useState<FinType>('ZigZag');
  const [prodCost, setProdCost] = useState('');
  const [prodGodam, setProdGodam] = useState<GodamId>(warehouses[0]?.id ?? '1FA');
  const [prodQty, setProdQty] = useState('');

  // Filter criteria (Brand Name, Size, Categories, Godam)
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.activeElement === searchInputRef.current) {
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [brandFilter, setBrandFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState<ProductCategory | 'All'>('All');
  const [sizeFilter, setSizeFilter] = useState('');
  const [godamFilter, setGodamFilter] = useState<GodamId | 'All'>('All');

  // Multi-line Receiving Batch Invoice form state (zero pre-filled defaults)
  const [batchSupplierId, setBatchSupplierId] = useState('');
  const [batchSupplierName, setBatchSupplierName] = useState('');
  const [batchGodam, setBatchGodam] = useState<GodamId>(warehouses[0]?.id ?? '1FA');
  const [batchDate, setBatchDate] = useState(() => getKarachiTodayIso());
  const [batchRefNo, setBatchRefNo] = useState('');
  const [batchNote, setBatchNote] = useState('');
  const [batchBarcode, setBatchBarcode] = useState('');
  const [batchHistoryQuery, setBatchHistoryQuery] = useState('');
  const [batchLines, setBatchLines] = useState<BatchDraftLine[]>(() => [
    { productId: '', qty: '', unitCost: '' },
  ]);

  const warehouseIds = useMemo(() => warehouses.map((w) => w.id), [warehouses]);
  const valuation = useMemo(
    () => getStockValuation(products, warehouseIds),
    [products, warehouseIds]
  );
  const lowStockItems = useMemo(
    () => products.filter((p) => getTotalStock(p) <= p.reorderPoint),
    [products]
  );
  const outOfStockItems = useMemo(
    () => products.filter((p) => getTotalStock(p) === 0),
    [products]
  );
  const runningLowItems = useMemo(
    () =>
      products.filter((p) => {
        const t = getTotalStock(p);
        return t > 0 && t <= p.reorderPoint;
      }),
    [products]
  );

  const catalogBrands = useMemo(
    () => [...new Set([...storeBrands, ...products.map((p) => p.brand)])].sort(),
    [storeBrands, products]
  );
  const brands = useMemo(() => ['All', ...catalogBrands], [catalogBrands]);
  const sizes = useMemo(
    () => [...new Set(products.map((p) => p.size))].sort(),
    [products]
  );

  const autoSkuPreview = useMemo(() => {
    const used = new Set(products.map((p) => p.sku));
    const seed = [prodSize.trim(), prodRows.trim()].filter(Boolean).join(' ') || 'ITEM';
    return generateSmartSku(brand || 'OT', seed, used);
  }, [brand, prodSize, prodRows, products]);

  const filteredProducts = useMemo(() => {
    const base = filterProducts(products, {
      search,
      brand: brandFilter,
      category: categoryFilter,
      size: sizeFilter,
      godam: godamFilter,
      warehouses,
      brandConfigs,
    });
    if (stockKpiMode === 'out_of_stock') {
      return base.filter((p) => getTotalStock(p) === 0);
    }
    if (stockKpiMode === 'low_stock') {
      return base
        .filter((p) => getTotalStock(p) <= p.reorderPoint)
        .sort((a, b) => getTotalStock(a) - getTotalStock(b));
    }
    if (stockKpiMode === 'in_stock') {
      return base
        .filter((p) => getTotalStock(p) > 0)
        .sort((a, b) => getTotalStock(b) - getTotalStock(a));
    }
    if (stockKpiMode === 'high_value') {
      return [...base].sort((a, b) => {
        const valA = getTotalStock(a) * (a.unitMode === 'kg' ? a.kgPerPc : 1) * a.avgCost;
        const valB = getTotalStock(b) * (b.unitMode === 'kg' ? b.kgPerPc : 1) * b.avgCost;
        return valB - valA;
      });
    }
    return base;
  }, [
    products,
    warehouses,
    brandConfigs,
    search,
    brandFilter,
    categoryFilter,
    sizeFilter,
    godamFilter,
    stockKpiMode,
  ]);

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

  const inventoryColumns = useMemo<ErpColumnDef<Product>[]>(() => {
    const baseCols: ErpColumnDef<Product>[] = [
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
    ];

    baseCols.push({
      accessorKey: 'sellPrice',
      header: () => <span className="block text-right">Sell Rate</span>,
      cell: ({ row }) => (
        <div className="text-right font-semibold text-[var(--text-primary)] tabular-nums">
          Rs {fmtNum(row.original.sellPrice ?? 0)}
        </div>
      ),
    });

    if (showProfit) {
      baseCols.push({
        accessorKey: 'avgCost',
        header: () => <span className="block text-right">Avg Cost</span>,
        cell: ({ row }) => (
          <div className="text-right font-medium text-[var(--text-secondary)] tabular-nums">
            Rs {fmtNum(row.original.avgCost ?? 0)}
          </div>
        ),
      });
    }

    baseCols.push(
      {
        id: 'godams',
        header: 'Godown Stock',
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
        header: () => <span className="block text-right">{isAdminStock ? 'Quick Actions' : 'Rate Request'}</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original;
          if (!isAdminStock) {
            return (
              <div className="text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => {
                    setRateReqProduct(p);
                    setRateReqSellInput(String(p.sellPrice || ''));
                    setRateReqReason('');
                  }}
                  className="px-3 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--brand-gold)] cursor-pointer inline-flex items-center gap-1"
                >
                  <PencilSimple size={11} />
                  <span>Request Rate</span>
                </button>
              </div>
            );
          }
          return (
            <div className="text-right whitespace-nowrap space-x-1.5">
              <button
                type="button"
                onClick={() => {
                  setBatchLines([
                    {
                      productId: p.id,
                      qty: '10',
                      unitCost: String(p.avgCost),
                    },
                  ]);
                  setSubTab('intake');
                }}
                className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
              >
                + Batch
              </button>
              <button
                type="button"
                title="Edit Cost & Sell Rate"
                onClick={() => {
                  setEditingPriceProduct(p);
                  setEditCostInput(String(p.avgCost));
                  setEditSellInput(String(p.sellPrice));
                  setEditNameInput(p.name);
                  setEditReorderInput(String(p.reorderPoint));
                }}
                className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px] font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer inline-flex items-center gap-1"
              >
                <PencilSimple size={11} />
                <span>Edit</span>
              </button>
              {canTransfer && (
                <button
                  type="button"
                  onClick={() => onOpenTransfer(p.id)}
                  className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px] font-semibold text-[var(--accent-blue)] hover:border-[var(--border-strong)] cursor-pointer"
                >
                  Transfer
                </button>
              )}
            </div>
          );
        },
      }
    );

    return baseCols;
  }, [onOpenTransfer, warehouses, showProfit, isAdminStock, canTransfer]);

  const batchSummary = useMemo(() => {
    let totalPieces = 0;
    let totalAmount = 0;
    for (const line of batchLines) {
      const prod = products.find((p) => p.id === line.productId);
      const q = Math.max(0, Number(line.qty) || 0);
      const c = Math.max(0, Number(line.unitCost) || 0);
      const billedQty = prod?.unitMode === 'kg' ? q * prod.kgPerPc : q;
      totalPieces += q;
      totalAmount += Math.round(billedQty * c);
    }
    return { totalPieces, totalAmount };
  }, [batchLines, products]);

  const filteredBatches = useMemo(() => {
    const q = batchHistoryQuery.trim().toLowerCase();
    if (!q) return receivingBatches;
    return receivingBatches.filter((b) =>
      `${b.id} ${b.referenceNo ?? ''} ${b.supplierName} ${b.godam} ${b.date}`.toLowerCase().includes(q)
    );
  }, [receivingBatches, batchHistoryQuery]);

  const handleBatchBarcodeScan = (rawScan: string) => {
    const tokens = rawScan
      .split(/[\n,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    let added = 0;
    let updatedLines = [...batchLines];
    for (const token of tokens) {
      const [codePart, qtyPart] = token.split(/[:*xX]/);
      const code = (codePart ?? '').trim();
      const scanQty = Math.max(1, Number(qtyPart) || 1);
      const matched =
        products.find((p) => p.sku.toLowerCase() === code.toLowerCase()) ??
        products.find((p) => matchesProductQuery(p, code, warehouses, brandConfigs));
      if (!matched) continue;

      const existingIdx = updatedLines.findIndex((l) => l.productId === matched.id);
      if (existingIdx >= 0) {
        const curQty = Math.max(0, Number(updatedLines[existingIdx].qty) || 0);
        updatedLines[existingIdx] = {
          ...updatedLines[existingIdx],
          qty: String(curQty + scanQty),
          unitCost:
            updatedLines[existingIdx].unitCost ||
            (matched.avgCost > 0 ? String(matched.avgCost) : ''),
        };
      } else {
        const emptyIdx = updatedLines.findIndex((l) => !l.productId);
        const nextLine: BatchDraftLine = {
          productId: matched.id,
          qty: String(scanQty),
          unitCost: matched.avgCost > 0 ? String(matched.avgCost) : '',
        };
        if (emptyIdx >= 0) updatedLines[emptyIdx] = nextLine;
        else updatedLines = [...updatedLines, nextLine];
      }
      added += 1;
    }

    if (added > 0) {
      setBatchLines(updatedLines);
      setBatchBarcode('');
      onShowToast(`Scanned ${added} item${added > 1 ? 's' : ''} into Receiving Batch`);
    } else {
      onShowToast(`No SKU matched barcode "${rawScan.trim()}"`);
    }
  };

  const handleIntakeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const linesPayload = batchLines
      .filter((l) => l.productId && Number(l.qty) > 0 && Number(l.unitCost) >= 0)
      .map((l) => ({
        productId: l.productId,
        qty: Number(l.qty),
        unitCost: Number(l.unitCost),
      }));
    if (linesPayload.length === 0) {
      onShowToast('Add at least one valid line item with quantity & rate');
      return;
    }

    const selectedSup = suppliers.find((s) => s.id === batchSupplierId);
    const resolvedSupName = selectedSup?.vendorName || batchSupplierName.trim();
    if (!resolvedSupName) {
      onShowToast('Select a supplier or enter source/factory name');
      return;
    }

    const res = receiveBatchInvoice({
      supplierId: selectedSup?.id,
      supplierName: resolvedSupName,
      godam: batchGodam,
      date: batchDate,
      referenceNo: batchRefNo.trim() || undefined,
      note: batchNote.trim() || undefined,
      lines: linesPayload,
    });
    if (res.ok) {
      onShowToast(res.message);
      setBatchRefNo('');
      setBatchNote('');
      setBatchLines([{ productId: '', qty: '', unitCost: '' }]);
      if (res.batch) setPreviewBatch(res.batch);
    } else {
      onShowToast(res.error);
    }
  };

  const handleNewSkuSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addProduct({
      sku,
      brand,
      size: prodSize,
      rows: prodRows || undefined,
      finType: prodFinType,
      category: 'Radiator',
      unitMode: 'pc',
      avgCost: Number(prodCost) || 0,
      sellPrice: 0,
      kgPerPc: 1,
      reorderPoint: 4,
      initialGodam: prodGodam,
      initialQty: Number(prodQty) || 0,
    });
    if (res.ok) {
      onShowToast(res.message);
      setSku('');
      setProdSize('');
      setProdRows('');
      setProdCost('');
      setProdQty('');
      setSubTab('stock');
    } else {
      onShowToast(res.error);
    }
  };

  const handleSavePrice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPriceProduct) return;
    if (!isAdminStock) {
      onShowToast('Only Owner can edit catalog rates.');
      return;
    }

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

  const brandCards = useMemo(() => {
    return catalogBrands.map((bName) => {
      const items = products.filter((p) => p.brand === bName);
      const units = items.reduce((s, p) => s + getTotalStock(p), 0);
      const meta = brandConfigs[bName];
      return {
        name: bName,
        skuCount: items.length,
        units,
        finLabel: meta ? meta.finTypes.join(' · ') : 'ZigZag · 2R–8R',
      };
    });
  }, [catalogBrands, products, brandConfigs]);

  const showBrandDirectory =
    !showAllSkusFlat &&
    stockKpiMode === 'all' &&
    brandFilter === 'All' &&
    categoryFilter === 'All' &&
    sizeFilter.trim() === '' &&
    godamFilter === 'All' &&
    search.trim() === '';

  const activateStockKpi = (
    mode: 'all' | 'high_value' | 'in_stock' | 'low_stock' | 'out_of_stock'
  ) => {
    setStockKpiMode((prev) => (prev === mode ? 'all' : mode));
    setShowAllSkusFlat(true);
    setMobilePage(0);
    window.setTimeout(() => {
      stockTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  return (
    <div className="space-y-4">
      {!isAdminStock && (
        <div className="cadra-card px-4 py-2.5 flex items-center justify-between gap-2 bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 text-[12px]">
          <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
            <Lock size={14} weight="bold" className="text-[var(--accent-amber)]" />
            <span>
              Editing existing prices &amp; rates is restricted to <strong>Owner</strong>.
            </span>
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingTabs
          variant="sub-tabs"
          activeId={effectiveSubTab}
          onChange={setSubTab}
          items={[
            { id: 'stock', label: 'Stock by Brand' },
            { id: 'godams', label: `Godowns (${warehouses.length})` },
            ...(isAdminStock
              ? [
                  { id: 'intake' as const, label: 'Receive Batch' },
                  { id: 'new-sku' as const, label: '+ New SKU' },
                ]
              : []),
          ]}
        />

        {isAdminStock && (
          <div className="flex flex-wrap items-center gap-2">
            {onOpenQuickModal && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenQuickModal('brand')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] cursor-pointer btn-press"
                >
                  <Plus size={12} weight="bold" />
                  <span>Add Brand</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenQuickModal('warehouse')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] cursor-pointer btn-press"
                >
                  <Plus size={12} weight="bold" />
                  <span>Add Godown</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setShowBulkRates(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] cursor-pointer btn-press shadow-[var(--shadow-pill)]"
            >
              <SlidersHorizontal size={13} weight="bold" />
              <span>Bulk Rates</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('intake')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-primary)] cursor-pointer btn-press shadow-[var(--shadow-pill)]"
            >
              <Plus size={14} weight="bold" />
              <span>Add Batch</span>
            </button>
            {canTransfer && (
              <button
                type="button"
                onClick={() => onOpenTransfer()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-active-pill)] text-[var(--text-active-pill)] text-[12px] font-medium cursor-pointer btn-press shadow-[var(--shadow-pill)]"
              >
                <ArrowsLeftRight size={14} />
                <span>Transfer Godown</span>
              </button>
            )}
          </div>
        )}
      </div>

      {effectiveSubTab === 'godams' && <GodamsView onShowToast={onShowToast} />}

      {effectiveSubTab === 'new-sku' && (
        <form onSubmit={handleNewSkuSubmit} className="cadra-card p-6 w-full max-w-4xl space-y-4">
          <div>
            <h2 className="maxim-bar text-[16px] font-bold text-[var(--text-primary)]">
              Add New Item (SKU)
            </h2>
            <p className="text-[12px] text-[var(--text-muted)] m-0 mt-1">
              Select Brand and enter Size — SKU auto-generates live (e.g. {brand || 'Allwin'} {prodSize || '26*25'} →{' '}
              <strong className="text-[var(--text-primary)]">{autoSkuPreview}</strong>).
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px]">
            <div className="block">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">Brand *</span>
                {onOpenQuickModal && (
                  <button
                    type="button"
                    onClick={() => onOpenQuickModal('brand')}
                    className="text-[10.5px] font-semibold text-[var(--accent-blue)] hover:underline cursor-pointer"
                  >
                    + Brand
                  </button>
                )}
              </div>
              <SearchableSelect
                ariaLabel="Select Brand"
                value={brand}
                onChange={setBrand}
                placeholder="Type brand..."
                options={catalogBrands.map((b) => ({
                  value: b,
                  label: b,
                  sublabel: brandConfigs[b]?.code,
                }))}
              />
            </div>

            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Size / Spec *
              </span>
              <input
                type="text"
                required
                value={prodSize}
                onChange={(e) => setProdSize(e.target.value)}
                placeholder="e.g. 26*25"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                SKU Code (Auto)
              </span>
              <input
                type="text"
                value={sku || autoSkuPreview}
                onChange={(e) => setSku(e.target.value.toUpperCase())}
                placeholder={autoSkuPreview}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] font-mono uppercase"
              />
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Fin Type
              </span>
              <select
                value={prodFinType}
                onChange={(e) => setProdFinType(e.target.value as FinType)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              >
                {FIN_TYPES.map((ft) => (
                  <option key={ft} value={ft}>
                    {ft}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Rows
              </span>
              <input
                type="text"
                list="new-sku-row-options"
                value={prodRows}
                onChange={(e) => setProdRows(e.target.value)}
                placeholder="e.g. 5R"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              />
              <datalist id="new-sku-row-options">
                {['2R', '3R', '4R', '5R', '6R', '7R', '8R'].map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Opening Avg Cost (Rs)
              </span>
              <input
                type="number"
                min={0}
                value={prodCost}
                onChange={(e) => setProdCost(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
              />
              <AmountInWordsHint value={prodCost} />
            </label>

            <label className="sm:col-span-3 block">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Initial Godown &amp; Opening Qty
              </span>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={prodGodam}
                  onChange={(e) => setProdGodam(e.target.value as GodamId)}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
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
                  placeholder="Opening qty (e.g. 10)"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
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

      {effectiveSubTab === 'intake' && (
        <div className="space-y-4">
          <form onSubmit={handleIntakeSubmit} className="cadra-card p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                  Receiving Batch Invoice · Multi-Item Weighted Average Costing
                </h2>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                  Add multiple items in one challan. Generates an RCV-* batch invoice &amp; updates moving weighted average cost.
                </p>
              </div>
              {onOpenQuickModal && (
                <button
                  type="button"
                  onClick={() => onOpenQuickModal('warehouse')}
                  className="text-[11.5px] font-semibold text-[var(--accent-blue)] hover:underline cursor-pointer"
                >
                  + Quick Add Godown
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[12.5px]">
              <div className="block">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Supplier / Factory *
                  </span>
                  {onOpenQuickModal && (
                    <button
                      type="button"
                      onClick={() => onOpenQuickModal('supplier')}
                      className="text-[10.5px] font-semibold text-[var(--accent-blue)] hover:underline cursor-pointer"
                    >
                      + Supplier
                    </button>
                  )}
                </div>
                <SearchableSelect
                  ariaLabel="Select Supplier"
                  value={batchSupplierId}
                  onChange={(id) => {
                    setBatchSupplierId(id);
                    const sup = suppliers.find((s) => s.id === id);
                    setBatchSupplierName(sup ? sup.vendorName : '');
                  }}
                  placeholder="Select saved supplier..."
                  options={[
                    ...suppliers.map((s) => ({
                      value: s.id,
                      label: s.vendorName,
                      sublabel: s.city,
                    })),
                    { value: '__custom__', label: 'Other / One-time factory', sublabel: 'Custom name' },
                  ]}
                />
                {batchSupplierId === '__custom__' && (
                  <input
                    type="text"
                    value={batchSupplierName}
                    onChange={(e) => setBatchSupplierName(e.target.value)}
                    placeholder="Enter factory or source name"
                    className="mt-1.5 w-full px-3 py-1.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px]"
                  />
                )}
              </div>

              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Receiving Godown
                </span>
                <select
                  value={batchGodam}
                  onChange={(e) => setBatchGodam(e.target.value as GodamId)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Batch Date
                </span>
                <DatePickerInput
                  value={batchDate}
                  onChange={setBatchDate}
                  ariaLabel="Batch Date"
                />
              </div>

              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Challan / Bilty #
                </span>
                <input
                  type="text"
                  value={batchRefNo}
                  onChange={(e) => setBatchRefNo(e.target.value)}
                  placeholder="Optional e.g. CH-882"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-[var(--bg-surface-subtle)] border border-dashed border-[var(--border-strong)]">
              <MagnifyingGlass size={15} className="text-[var(--brand-crimson)] shrink-0" />
              <input
                type="text"
                value={batchBarcode}
                onChange={(e) => setBatchBarcode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleBatchBarcodeScan(batchBarcode);
                  }
                }}
                placeholder="Barcode Scanner: scan SKU (e.g. KI-2625 or KI-2625:5,AL-2828:2) + Enter"
                aria-label="Scan barcode into receiving batch"
                className="flex-1 min-w-[220px] bg-transparent text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
              />
              <button
                type="button"
                onClick={() => handleBatchBarcodeScan(batchBarcode)}
                className="px-3 py-1 rounded-full bg-[var(--brand-navy)] text-white text-[11px] font-semibold cursor-pointer"
              >
                Add Scan
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Batch Line Items ({batchLines.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setBatchLines((prev) => [
                      ...prev,
                      { productId: '', qty: '', unitCost: '' },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  <Plus size={12} weight="bold" />
                  <span>Add Item Line</span>
                </button>
              </div>

              {batchLines.map((line, idx) => {
                const prod = products.find((p) => p.id === line.productId);
                const q = Math.max(0, Number(line.qty) || 0);
                const c = Math.max(0, Number(line.unitCost) || 0);
                const mult = prod?.unitMode === 'kg' ? prod.kgPerPc : 1;
                const lineTotal = Math.round(q * mult * c);
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center p-3 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
                  >
                    <div className="md:col-span-6">
                      <ProductSearchCombobox
                        products={products}
                        warehouses={warehouses}
                        brandConfigs={brandConfigs}
                        value={line.productId}
                        showCostHint
                        onSelect={(selected) =>
                          setBatchLines((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx
                                ? {
                                    ...row,
                                    productId: selected.id,
                                    unitCost: selected.avgCost > 0 ? String(selected.avgCost) : '',
                                  }
                                : row
                            )
                          )
                        }
                      />
                    </div>
                    <label className="md:col-span-2 block">
                      <span className="block text-[10px] text-[var(--text-muted)] mb-0.5">Qty (pcs)</span>
                      <input
                        type="number"
                        min={1}
                        placeholder="Qty"
                        value={line.qty}
                        onChange={(e) =>
                          setBatchLines((prev) =>
                            prev.map((row, rIdx) => (rIdx === idx ? { ...row, qty: e.target.value } : row))
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] tabular-nums"
                      />
                    </label>
                    <label className="md:col-span-2 block">
                      <span className="block text-[10px] text-[var(--text-muted)] mb-0.5">
                        Rate (Rs/{prod?.unitMode ?? 'pc'})
                      </span>
                      <input
                        type="number"
                        min={0}
                        placeholder={prod?.avgCost ? `Avg ${prod.avgCost}` : 'Rate'}
                        value={line.unitCost}
                        onChange={(e) =>
                          setBatchLines((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, unitCost: e.target.value } : row
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] tabular-nums"
                      />
                      {prod && (
                        <span className="block text-[9.5px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                          Avg: Rs {fmtNum(prod.avgCost ?? 0)}
                        </span>
                      )}
                      <AmountInWordsHint value={line.unitCost} />
                    </label>
                    <div className="md:col-span-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">Subtotal</div>
                        <div className="font-semibold text-[var(--text-primary)] tabular-nums">
                          Rs {fmtNum(lineTotal)}
                        </div>
                      </div>
                      {batchLines.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setBatchLines((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                          }
                          aria-label="Remove batch line"
                          className="p-1.5 rounded-full text-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-soft)] cursor-pointer"
                        >
                          <Trash size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
              <div className="flex items-center gap-4 text-[12.5px] tabular-nums">
                <span>
                  Total Pieces: <strong className="text-[var(--text-primary)]">{batchSummary.totalPieces} pcs</strong>
                </span>
                <span>
                  Invoice Total: <strong className="text-[var(--brand-navy)]">Rs {fmtNum(batchSummary.totalAmount)}</strong>
                </span>
              </div>
              <div className="flex gap-2">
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
                  Save Batch Invoice &amp; Open Slip
                </button>
              </div>
            </div>
          </form>

          {receivingBatches.length > 0 && (
            <section className="cadra-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[14px] font-bold text-[var(--text-primary)] m-0">
                  Receiving Batch Invoices ({filteredBatches.length})
                </h3>
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] min-w-[240px]">
                  <MagnifyingGlass size={13} className="text-[var(--text-muted)] shrink-0" />
                  <input
                    type="text"
                    value={batchHistoryQuery}
                    onChange={(e) => setBatchHistoryQuery(e.target.value)}
                    placeholder="Search DC / Challan #, RCV #, Supplier..."
                    aria-label="Search receiving batches by DC or Challan number"
                    className="w-full bg-transparent text-[11.5px] outline-none placeholder:text-[var(--text-muted)]"
                  />
                </div>
              </div>
              <div className="space-y-2">
                {filteredBatches.slice(0, 15).map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
                  >
                    <div>
                      <div className="font-semibold text-[var(--text-primary)]">
                        {b.id} · {b.supplierName}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {b.date} · Godown {b.godam} · {b.lines.length} items · {b.totalQty} pcs
                        {b.referenceNo ? ` · Ref ${b.referenceNo}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-[var(--text-primary)] tabular-nums">
                        Rs {fmtNum(b.totalCost ?? 0)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreviewBatch(b)}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--brand-navy)] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <FileText size={12} weight="bold" />
                        <span>View / PDF</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {effectiveSubTab === 'stock' && (
        <>
          {/* 3 Operational Stock KPI Cards (Quantities Only — Money Lives on Home & Ledger) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => activateStockKpi('all')}
              className={`cadra-kpi-hero p-5 flex flex-col justify-between min-h-[112px] text-left cursor-pointer transition-[box-shadow,transform] hover:ring-2 hover:ring-[var(--brand-gold)]/60 active:scale-[0.99] ${
                stockKpiMode === 'all' ? 'ring-2 ring-[var(--brand-gold)]' : ''
              }`}
            >
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-kpi-hero-muted)]">
                <Package size={14} weight="bold" />
                <span>Total Items</span>
              </div>
              <div className="text-[26px] leading-none font-semibold tracking-[-0.03em] tabular-nums my-2">
                {valuation.totalSkus}
              </div>
              <span className="inline-flex w-fit items-center px-2.5 py-0.5 rounded-full bg-[var(--bg-kpi-hero-chip)] text-[10.5px] font-medium">
                Active SKUs · Show all
              </span>
            </button>

            <button
              type="button"
              onClick={() => activateStockKpi('in_stock')}
              className={`cadra-kpi-accent p-5 flex flex-col justify-between min-h-[112px] text-left cursor-pointer transition-[box-shadow,transform] hover:ring-2 hover:ring-[var(--brand-gold)]/60 active:scale-[0.99] ${
                stockKpiMode === 'in_stock' ? 'ring-2 ring-[var(--brand-gold)]' : ''
              }`}
            >
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-kpi-accent-muted)]">
                <Cube size={14} weight="bold" />
                <span>Units on Hand</span>
              </div>
              <div className="text-[26px] leading-none font-semibold tracking-[-0.03em] tabular-nums my-2">
                {fmtNum(valuation.totalUnits)}
              </div>
              <span className="inline-flex w-fit items-center px-2.5 py-0.5 rounded-full bg-[var(--bg-kpi-accent-chip)] text-[10.5px] font-medium">
                Across {warehouses.length} Warehouses
              </span>
            </button>

            <button
              type="button"
              onClick={() => activateStockKpi('low_stock')}
              className={`cadra-card p-5 flex flex-col justify-between min-h-[112px] text-left cursor-pointer transition-[border-color,box-shadow,transform] hover:border-[var(--accent-coral)] active:scale-[0.99] ${
                stockKpiMode === 'low_stock' || stockKpiMode === 'out_of_stock'
                  ? 'border-[var(--accent-coral)] ring-2 ring-[var(--accent-coral)]/30'
                  : ''
              }`}
            >
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <Warning size={14} weight="bold" className="text-[var(--accent-coral)]" />
                <span>At / Below Reorder</span>
              </div>
              <div className="text-[26px] leading-none font-semibold tracking-[-0.03em] text-[var(--text-primary)] tabular-nums my-2">
                {lowStockItems.length}
              </div>
              <span className="inline-flex w-fit items-center px-2.5 py-0.5 rounded-full bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] text-[10.5px] font-semibold">
                {lowStockItems.length === 0
                  ? 'All healthy'
                  : `${outOfStockItems.length} out · ${runningLowItems.length} low · View`}
              </span>
            </button>
          </div>

          {/* Search & Multi-Faceted Filter Bar (Brand Name, Size, Categories, Godam) */}
          <section ref={stockTableRef} className="cadra-card p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-[12px]">
              <div className="relative">
                <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search 26*25, KI-2625, 5r, bsm..."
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

              <div className="relative">
                <input
                  type="text"
                  list="inventory-size-suggestions"
                  aria-label="Filter by size"
                  value={sizeFilter}
                  onChange={(e) => {
                    setSizeFilter(e.target.value);
                    setMobilePage(0);
                  }}
                  placeholder="Type size (e.g. 26*25)..."
                  className="w-full sm:w-44 px-3 py-2 pr-7 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
                {sizeFilter && (
                  <button
                    type="button"
                    onClick={() => setSizeFilter('')}
                    aria-label="Clear size filter"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                )}
                <datalist id="inventory-size-suggestions">
                  {sizes.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>

              <select
                aria-label="Filter by warehouse"
                value={godamFilter}
                onChange={(e) => {
                  setGodamFilter(e.target.value as GodamId | 'All');
                  setMobilePage(0);
                }}
                className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              >
                <option value="All">Godown: All ({warehouses.length})</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
            </div>

            {showBrandDirectory ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                    Select a Brand to view its stock ({brandCards.length} brands · {products.length} SKUs)
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAllSkusFlat(true)}
                    className="px-3 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    View All SKUs
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                  {brandCards.map((bc) => (
                    <button
                      key={bc.name}
                      type="button"
                      onClick={() => {
                        setBrandFilter(bc.name);
                        setMobilePage(0);
                      }}
                      className="text-left p-3.5 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] hover:border-[var(--brand-navy)] hover:bg-[var(--bg-surface)] transition-[border-color,background-color] cursor-pointer group"
                    >
                      <div className="font-bold text-[13.5px] text-[var(--text-primary)] group-hover:text-[var(--brand-crimson)] truncate">
                        {bc.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                        {bc.skuCount} SKUs · <strong className="text-[var(--text-primary)]">{bc.units} pcs</strong>
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-1 truncate">
                        {bc.finLabel}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {(stockKpiMode === 'low_stock' || stockKpiMode === 'out_of_stock') && (
                  <div className="p-3 rounded-2xl bg-[var(--accent-coral-soft)]/70 border border-[var(--accent-coral)]/30 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-[var(--accent-coral)] mr-1">
                        Redline Reorder List:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setStockKpiMode('low_stock');
                          setMobilePage(0);
                        }}
                        className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                          stockKpiMode === 'low_stock'
                            ? 'bg-[var(--accent-coral)] text-white'
                            : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                        }`}
                      >
                        All Below Reorder ({lowStockItems.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStockKpiMode('out_of_stock');
                          setMobilePage(0);
                        }}
                        className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer ${
                          stockKpiMode === 'out_of_stock'
                            ? 'bg-[var(--brand-navy)] text-white'
                            : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                        }`}
                      >
                        Out of Stock · 0 pcs ({outOfStockItems.length})
                      </button>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] tabular-nums">
                        Running Low: {runningLowItems.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setStockKpiMode('all');
                        setMobilePage(0);
                      }}
                      className="text-[11px] font-semibold text-[var(--accent-coral)] hover:underline cursor-pointer"
                    >
                      Clear Filter
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBrandFilter('All');
                      setCategoryFilter('All');
                      setStockKpiMode('all');
                      setShowAllSkusFlat(false);
                      setSearch('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer"
                  >
                    <span>← All Brands</span>
                    {brandFilter !== 'All' && <span>({brandFilter})</span>}
                    {stockKpiMode === 'high_value' && <span>· High Value</span>}
                    {stockKpiMode === 'in_stock' && <span>· In Stock</span>}
                    {stockKpiMode === 'low_stock' && <span>· Below Reorder</span>}
                    {stockKpiMode === 'out_of_stock' && <span>· Out of Stock</span>}
                  </button>
                  <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                    Showing {filteredProducts.length} SKU(s)
                  </span>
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
                        {showProfit && (
                          <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
                            Avg Cost: Rs{' '}
                            <strong className="text-[var(--text-primary)]">
                              {fmtNum(p.avgCost ?? 0)}
                            </strong>
                          </div>
                        )}
                        <GodamFiveDotStrip product={p} warehouses={warehouses} />
                        <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
                          <button
                            type="button"
                            onClick={() => {
                              setBatchLines([
                                {
                                  productId: p.id,
                                  qty: '10',
                                  unitCost: String(p.avgCost),
                                },
                              ]);
                              setSubTab('intake');
                            }}
                            className="flex-1 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] cursor-pointer"
                          >
                            + Batch
                          </button>
                          <button
                            type="button"
                            disabled={!isAdminStock}
                            onClick={() => {
                              setEditingPriceProduct(p);
                              setEditCostInput(String(p.avgCost));
                              setEditSellInput(String(p.sellPrice));
                            }}
                            className="flex-1 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] cursor-pointer disabled:opacity-45"
                          >
                            Edit Rate
                          </button>
                          {canTransfer && (
                          <button
                            type="button"
                            onClick={() => onOpenTransfer(p.id)}
                            className="flex-1 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--accent-blue)] cursor-pointer"
                          >
                            Transfer
                          </button>
                          )}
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
                    emptyMessage="No products match the selected Brand, Size, Category, or Godown filter."
                  />
                </div>
              </>
            )}
          </section>
        </>
      )}

      {isCashier && rateReqProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px]"
          onClick={() => setRateReqProduct(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const nextSell = Math.round(Number(rateReqSellInput) || 0);
              if (nextSell <= 0) {
                onShowToast('Enter a valid positive sell rate');
                return;
              }
              const res = requestPriceChangeApproval({
                productId: rateReqProduct.id,
                requestedSellPrice: nextSell,
                reason: rateReqReason.trim() || 'Counter sell rate update request',
              });
              onShowToast(res.ok ? res.message : res.error);
              if (res.ok) setRateReqProduct(null);
            }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md cadra-card p-5 space-y-4 shadow-[var(--shadow-dock)]"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
                  Request Sell Rate Change
                </h3>
                <p className="text-[11.5px] text-[var(--text-muted)] m-0 mt-0.5">
                  {rateReqProduct.brand} {rateReqProduct.name} ({rateReqProduct.sku}) · Sent to Admin 1 for approval.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRateReqProduct(null)}
                aria-label="Close rate request"
                className="p-1 rounded-full text-[var(--text-muted)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-[12.5px]">
              <div className="rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] px-3 py-2">
                <div className="text-[10.5px] text-[var(--text-muted)]">Current Sell Rate</div>
                <div className="text-[15px] font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
                  Rs {fmtNum(rateReqProduct.sellPrice)}
                </div>
              </div>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Requested Sell Rate (Rs)
                </span>
                <input
                  type="number"
                  min={1}
                  required
                  autoFocus
                  value={rateReqSellInput}
                  onChange={(e) => setRateReqSellInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
              </label>
              <label className="col-span-2 block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Reason for Admin Approval
                </span>
                <input
                  type="text"
                  value={rateReqReason}
                  onChange={(e) => setRateReqReason(e.target.value)}
                  placeholder="e.g. Updated supplier rate / bulk market change"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRateReqProduct(null)}
                className="px-4 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
              >
                Submit Request
              </button>
            </div>
          </form>
        </div>
      )}

      {isAdminStock && editingPriceProduct && (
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
                  SKU {editingPriceProduct.sku} · Updates live Cost &amp; Sell Rate immediately.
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
              <label className="col-span-2 block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Item Name
                </span>
                <input
                  type="text"
                  required
                  value={editNameInput}
                  onChange={(e) => setEditNameInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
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
                <AmountInWordsHint value={editCostInput} />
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
                <AmountInWordsHint value={editSellInput} />
              </label>
              <label className="col-span-2 block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Reorder Alert Level (pcs)
                </span>
                <input
                  type="number"
                  min={0}
                  value={editReorderInput}
                  onChange={(e) => setEditReorderInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const res = archiveProduct(editingPriceProduct.id, true);
                  onShowToast(res.ok ? res.message : res.error);
                  if (res.ok) setEditingPriceProduct(null);
                }}
                className="px-3 py-1.5 rounded-full border border-[var(--accent-coral)]/40 text-[11.5px] font-semibold text-[var(--accent-coral)] hover:bg-[var(--accent-coral-soft)] cursor-pointer"
              >
                Archive Item
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPriceProduct(null)}
                  className="px-4 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const detRes = updateProductDetails({
                      productId: editingPriceProduct.id,
                      name: editNameInput.trim() || editingPriceProduct.name,
                      size: editingPriceProduct.size,
                      rows: editingPriceProduct.rows,
                      reorderPoint: Math.max(0, Math.round(Number(editReorderInput) || 0)),
                      avgCost: Math.max(0, Math.round(Number(editCostInput) || 0)),
                      sellPrice: Math.max(0, Math.round(Number(editSellInput) || 0)),
                    });
                    onShowToast(detRes.ok ? detRes.message : detRes.error);
                    if (detRes.ok) setEditingPriceProduct(null);
                  }}
                  className="px-4 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <BulkRateEditorModal
        open={isAdminStock && showBulkRates}
        onClose={() => setShowBulkRates(false)}
        onShowToast={onShowToast}
      />

      <ReceivingBatchModal
        batch={previewBatch}
        warehouseName={warehouses.find((w) => w.id === previewBatch?.godam)?.name}
        onClose={() => setPreviewBatch(null)}
        onShowToast={onShowToast}
      />
    </div>
  );
};
