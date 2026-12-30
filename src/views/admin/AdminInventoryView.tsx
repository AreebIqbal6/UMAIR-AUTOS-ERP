import React, { useMemo, useState } from 'react';
import {
  Archive,
  MagnifyingGlass,
  Package,
  PencilSimple,
  Plus,
  Tag,
  Warehouse,
  WhatsappLogo,
} from '@phosphor-icons/react';
import { Product, ReceivingBatch } from '../../schemas/erpSchemas';
import { getTotalStock, matchesProductQuery } from '../../engine/inventory';
import { useErpStore } from '../../store/useErpStore';
import { DataTable, type ErpColumnDef } from '../../components/DataTable';
import { ProductSearchCombobox } from '../../components/ProductSearchCombobox';
import { QuickCreateModals, type QuickCreateType } from '../../components/QuickCreateModals';
import { ReceivingBatchModal } from '../../components/ReceivingBatchModal';
import { BulkRateEditorModal } from '../inventory/BulkRateEditorModal';
import { formatPkr, formatRowsLabel, pluralize } from '../../utils/format';
import { getKarachiTodayIso } from '../../utils/date';
import { buildWhatsAppUrl, generateWarehouseStockWhatsAppText } from '../../utils/whatsapp';

interface AdminInventoryViewProps {
  onShowToast: (msg: string) => void;
}

export const AdminInventoryView: React.FC<AdminInventoryViewProps> = ({ onShowToast }) => {
  const {
    warehouses,
    brands,
    brandConfigs,
    products,
    suppliers,
    receivingBatches,
    receiveBatchInvoice,
    updateProductDetails,
    archiveProduct,
    addProduct,
    counterPrivacyHidden,
  } = useErpStore();

  const [query, setQuery] = useState('');
  const [brandFilter, setBrandFilter] = useState('ALL');
  const [showArchived, setShowArchived] = useState(false);
  const [quickCreate, setQuickCreate] = useState<QuickCreateType>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [selectedBatch, setSelectedBatch] = useState<ReceivingBatch | null>(null);

  // Edit SKU modal state
  const [editing, setEditing] = useState<Product | null>(null);
  const [editName, setEditName] = useState('');
  const [editSize, setEditSize] = useState('');
  const [editRows, setEditRows] = useState('');
  const [editReorder, setEditReorder] = useState('');
  const [editCost, setEditCost] = useState('');
  const [editSell, setEditSell] = useState('');

  // Quick Add SKU state
  const [addSkuOpen, setAddSkuOpen] = useState(false);
  const [newBrand, setNewBrand] = useState(brands[0] ?? 'King');
  const [newSize, setNewSize] = useState('');
  const [newRows, setNewRows] = useState('');
  const [newCost, setNewCost] = useState('');
  const [newSell, setNewSell] = useState('');
  const [newQty, setNewQty] = useState('0');
  const [newGodam, setNewGodam] = useState(warehouses[0]?.id ?? '1FA');

  // Receive Batch state
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchSupplierId, setBatchSupplierId] = useState(suppliers[0]?.id ?? '');
  const [batchGodam, setBatchGodam] = useState(warehouses[0]?.id ?? 'BSM');
  const [batchRef, setBatchRef] = useState('');
  const [batchProdId, setBatchProdId] = useState(products[0]?.id ?? '');
  const [batchQty, setBatchQty] = useState('1');
  const [batchUnitCost, setBatchUnitCost] = useState('');

  const visibleProducts = useMemo(() => {
    return products.filter((p) => {
      if (!showArchived && p.archivedAt) return false;
      if (showArchived && !p.archivedAt) return false;
      if (brandFilter !== 'ALL' && p.brand !== brandFilter) return false;
      if (query.trim() && !matchesProductQuery(p, query, warehouses, brandConfigs)) return false;
      return true;
    });
  }, [products, showArchived, brandFilter, query, warehouses, brandConfigs]);

  const startEdit = (p: Product) => {
    setEditing(p);
    setEditName(p.name);
    setEditSize(p.size);
    setEditRows(p.rows ?? '');
    setEditReorder(String(p.reorderPoint));
    setEditCost(String(p.avgCost));
    setEditSell(String(p.sellPrice));
  };

  const columns = useMemo<ErpColumnDef<Product>[]>(
    () => [
      {
        id: 'sku',
        header: 'SKU',
        accessorFn: (p) => p.sku,
        cell: ({ row }) => (
          <span className="font-mono text-[11.5px] font-bold">{row.original.sku}</span>
        ),
      },
      {
        id: 'item',
        header: 'Brand & Item',
        accessorFn: (p) => `${p.brand} ${p.name}`,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div>
              <div className="font-semibold text-[var(--text-primary)]">
                {p.brand} · {p.name}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                {[p.size, formatRowsLabel(p.rows)].filter(Boolean).join(' · ')}
              </div>
            </div>
          );
        },
      },
      ...(!counterPrivacyHidden
        ? [
            {
              id: 'avgCost',
              header: 'Avg Cost',
              accessorFn: (p: Product) => p.avgCost,
              cell: ({ row }: { row: { original: Product } }) => (
                <span className="tabular-nums">{formatPkr(row.original.avgCost)}</span>
              ),
            } as ErpColumnDef<Product>,
          ]
        : []),
      {
        id: 'sellPrice',
        header: 'Sell Rate',
        accessorFn: (p) => p.sellPrice,
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums">{formatPkr(row.original.sellPrice)}</span>
        ),
      },
      {
        id: 'stock',
        header: 'Total',
        accessorFn: (p) => getTotalStock(p),
        cell: ({ row }) => {
          const p = row.original;
          const total = getTotalStock(p);
          const low = p.reorderPoint > 0 && total <= p.reorderPoint;
          return (
            <span
              className={`font-bold tabular-nums ${
                low ? 'text-[var(--accent-coral)]' : 'text-[var(--accent-emerald)]'
              }`}
            >
              {pluralize(total, 'pc')}
            </span>
          );
        },
      },
      {
        id: 'reorder',
        header: 'Reorder',
        accessorFn: (p) => p.reorderPoint,
        cell: ({ row }) => <span className="tabular-nums">{row.original.reorderPoint}</span>,
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => startEdit(p)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11px] font-semibold cursor-pointer"
              >
                <PencilSimple size={12} />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = archiveProduct(p.id, !p.archivedAt);
                  onShowToast(res.ok ? res.message : res.error);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11px] font-semibold cursor-pointer"
              >
                <Archive size={12} />
                <span>{p.archivedAt ? 'Restore' : 'Archive'}</span>
              </button>
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [counterPrivacyHidden]
  );

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const res = updateProductDetails({
      productId: editing.id,
      name: editName,
      size: editSize,
      rows: editRows || undefined,
      reorderPoint: Math.round(Number(editReorder) || 0),
      avgCost: Math.round(Number(editCost) || 0),
      sellPrice: Math.round(Number(editSell) || 0),
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setEditing(null);
  };

  const handleAddSku = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addProduct({
      brand: newBrand,
      size: newSize,
      rows: newRows || undefined,
      avgCost: Math.round(Number(newCost) || 0),
      sellPrice: Math.round(Number(newSell) || 0),
      initialQty: Math.round(Number(newQty) || 0),
      initialGodam: newGodam,
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setAddSkuOpen(false);
    setNewSize('');
    setNewRows('');
  };

  const handleReceiveBatch = (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === batchSupplierId);
    const prod = products.find((p) => p.id === batchProdId);
    if (!prod) {
      onShowToast('Select a product.');
      return;
    }
    const res = receiveBatchInvoice({
      supplierId: sup?.id,
      supplierName: sup?.vendorName || 'Direct Purchase',
      godam: batchGodam,
      date: getKarachiTodayIso(),
      referenceNo: batchRef || undefined,
      lines: [
        {
          productId: prod.id,
          qty: Math.max(1, Math.floor(Number(batchQty) || 1)),
          unitCost: Math.max(0, Math.round(Number(batchUnitCost) || prod.avgCost)),
        },
      ],
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setBatchOpen(false);
    if (res.batch) setSelectedBatch(res.batch);
  };

  return (
    <div className="space-y-4">
      <div className="cadra-card p-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setBatchOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer"
          >
            <Package size={14} />
            <span>Receive Batch</span>
          </button>
          <button
            type="button"
            onClick={() => setAddSkuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] font-semibold cursor-pointer"
          >
            <Plus size={14} weight="bold" />
            <span>New SKU</span>
          </button>
          <button
            type="button"
            onClick={() => setBulkOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] font-semibold cursor-pointer"
          >
            <PencilSimple size={14} />
            <span>Bulk Rates</span>
          </button>
          <button
            type="button"
            onClick={() => setQuickCreate('warehouse')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] font-semibold cursor-pointer"
          >
            <Warehouse size={14} />
            <span>Add Godown</span>
          </button>
          <button
            type="button"
            onClick={() => setQuickCreate('brand')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] font-semibold cursor-pointer"
          >
            <Tag size={14} />
            <span>Add Brand</span>
          </button>
        </div>

        <a
          href={buildWhatsAppUrl(
            generateWarehouseStockWhatsAppText(
              warehouses[0],
              products.filter((p) => !p.archivedAt)
            )
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--brand-whatsapp)] text-[#072613] text-[12px] font-bold"
        >
          <WhatsappLogo size={14} weight="fill" />
          <span>WhatsApp Sheet</span>
        </a>
      </div>

      {batchOpen && (
        <form onSubmit={handleReceiveBatch} className="cadra-card p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-4 space-y-1">
            <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">Product</span>
            <ProductSearchCombobox
              products={products.filter((p) => !p.archivedAt)}
              warehouses={warehouses}
              brandConfigs={brandConfigs}
              value={batchProdId}
              showCostHint={!counterPrivacyHidden}
              onSelect={(p) => {
                setBatchProdId(p.id);
                setBatchUnitCost(String(p.avgCost));
              }}
            />
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="b-sup" className="block text-[11px] font-semibold text-[var(--text-secondary)]">Supplier</label>
            <select
              id="b-sup"
              value={batchSupplierId}
              onChange={(e) => setBatchSupplierId(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
            >
              {suppliers.filter((s) => !s.deletedAt).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.vendorName}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="b-wh" className="block text-[11px] font-semibold text-[var(--text-secondary)]">Godown</label>
            <select
              id="b-wh"
              value={batchGodam}
              onChange={(e) => setBatchGodam(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-1 space-y-1">
            <label htmlFor="b-qty" className="block text-[11px] font-semibold text-[var(--text-secondary)]">Qty</label>
            <input
              id="b-qty"
              type="number"
              min={1}
              required
              value={batchQty}
              onChange={(e) => setBatchQty(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] tabular-nums"
            />
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="b-cost" className="block text-[11px] font-semibold text-[var(--text-secondary)]">Unit Cost</label>
            <input
              id="b-cost"
              type="number"
              min={0}
              required
              value={batchUnitCost}
              onChange={(e) => setBatchUnitCost(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] tabular-nums"
            />
          </div>
          <div className="sm:col-span-1">
            <button type="submit" className="w-full py-2 rounded-lg bg-[var(--accent-emerald)] text-white text-[12px] font-semibold cursor-pointer">
              Save
            </button>
          </div>
          <div className="sm:col-span-4">
            <input
              type="text"
              value={batchRef}
              onChange={(e) => setBatchRef(e.target.value)}
              placeholder="Bilty / Ref # (optional)"
              className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
            />
          </div>
        </form>
      )}

      {addSkuOpen && (
        <form onSubmit={handleAddSku} className="cadra-card p-4 grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end">
          <select value={newBrand} onChange={(e) => setNewBrand(e.target.value)} className="px-2.5 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]">
            {brands.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
          <input required value={newSize} onChange={(e) => setNewSize(e.target.value)} placeholder="Size (e.g. 26x25)" className="px-2.5 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
          <input value={newRows} onChange={(e) => setNewRows(e.target.value)} placeholder="Rows (e.g. 5 Row)" className="px-2.5 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
          <input required type="number" min={0} value={newCost} onChange={(e) => setNewCost(e.target.value)} placeholder="Avg Cost" className="px-2.5 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
          <input required type="number" min={0} value={newSell} onChange={(e) => setNewSell(e.target.value)} placeholder="Sell Rate" className="px-2.5 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
          <div className="flex gap-1.5">
            <select value={newGodam} onChange={(e) => setNewGodam(e.target.value)} className="w-20 px-1.5 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11px]">
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}
            </select>
            <input type="number" min={0} value={newQty} onChange={(e) => setNewQty(e.target.value)} placeholder="Qty" className="w-14 px-2 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
            <button type="submit" className="px-3 py-2 rounded-lg bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer">Add</button>
          </div>
        </form>
      )}

      {editing && (
        <form onSubmit={handleSaveEdit} className="cadra-card p-4 grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end border border-[var(--brand-navy)]/30">
          <div className="col-span-2 sm:col-span-6 text-[12.5px] font-bold">Editing {editing.sku}</div>
          <input required value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Name" className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
          <input required value={editSize} onChange={(e) => setEditSize(e.target.value)} placeholder="Size" className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
          <input value={editRows} onChange={(e) => setEditRows(e.target.value)} placeholder="Rows" className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
          <input type="number" min={0} value={editReorder} onChange={(e) => setEditReorder(e.target.value)} placeholder="Reorder" className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
          <input type="number" min={0} value={editCost} onChange={(e) => setEditCost(e.target.value)} placeholder="Cost" className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
          <div className="flex gap-1.5">
            <input type="number" min={0} value={editSell} onChange={(e) => setEditSell(e.target.value)} placeholder="Sell" className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]" />
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer">Save</button>
            <button type="button" onClick={() => setEditing(null)} className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] text-[12px] cursor-pointer">×</button>
          </div>
        </form>
      )}

      <div className="cadra-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search SKU, brand, size..."
                className="w-full pl-8 pr-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
              />
            </div>
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
            >
              <option value="ALL">All Brands ({brands.length})</option>
              {brands.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-1.5 text-[12px] cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            <span>Show archived</span>
          </label>
        </div>
        <DataTable data={visibleProducts} columns={columns} pageSize={25} />
      </div>

      {receivingBatches.length > 0 && (
        <div className="cadra-card p-4 space-y-2">
          <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
            Receiving Batches ({receivingBatches.length})
          </h2>
          <div className="flex flex-wrap gap-2">
            {receivingBatches.slice(0, 10).map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedBatch(b)}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] cursor-pointer hover:border-[var(--brand-navy)]"
              >
                <span className="font-mono font-bold">{b.id}</span> · {b.supplierName} ·{' '}
                {pluralize(b.totalQty, 'pc')}
              </button>
            ))}
          </div>
        </div>
      )}

      <QuickCreateModals type={quickCreate} onClose={() => setQuickCreate(null)} onShowToast={onShowToast} />
      <ReceivingBatchModal
        batch={selectedBatch}
        warehouseName={warehouses.find((w) => w.id === selectedBatch?.godam)?.name}
        onClose={() => setSelectedBatch(null)}
        onShowToast={onShowToast}
      />
      <BulkRateEditorModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        onShowToast={onShowToast}
      />
    </div>
  );
};
