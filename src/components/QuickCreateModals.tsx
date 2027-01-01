import React, { useRef, useState } from 'react';
import { Buildings, ImageSquare, Tag, UserPlus, Warehouse as WarehouseIcon, X } from '@phosphor-icons/react';
import { useErpStore } from '../store/useErpStore';
import {
  type BrandMeta,
  type Customer,
  FIN_TYPES,
  type FinRowRange,
  type FinType,
  type SupplierPayable,
} from '../schemas/erpSchemas';
import { getBrandInitialCode } from '../data/inventoryCatalog';
import { getDesktopAuthHeaders, resolveApiUrl } from '../lib/apiClient';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { AmountInWordsHint } from './AmountInWordsHint';

export type QuickCreateType = null | 'customer' | 'supplier' | 'warehouse' | 'brand';

interface QuickCreateModalsProps {
  type: QuickCreateType;
  onClose: () => void;
  onShowToast: (msg: string) => void;
  onCustomerCreated?: (customer: Customer) => void;
  onSupplierCreated?: (supplier: SupplierPayable) => void;
  onBrandCreated?: (brandName: string) => void;
}

const COLOR_OPTIONS = ['#0f2a4d', '#0d7a4e', '#9a6d16', '#b45309', '#6d28d9', '#be123c'];

export const QuickCreateModals: React.FC<QuickCreateModalsProps> = ({
  type,
  onClose,
  onShowToast,
  onCustomerCreated,
  onSupplierCreated,
  onBrandCreated,
}) => {
  const { addCustomer, addSupplier, addWarehouse, addBrand } = useErpStore();

  // Customer fields (zero pre-filled defaults)
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custCity, setCustCity] = useState('');
  const [custOpening, setCustOpening] = useState('');

  // Supplier fields (zero pre-filled defaults)
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supCity, setSupCity] = useState('');
  const [supOpening, setSupOpening] = useState('');

  // Warehouse fields
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whSubtitle, setWhSubtitle] = useState('');
  const [whBins, setWhBins] = useState('');
  const [whColor, setWhColor] = useState(COLOR_OPTIONS[0]);

  // Brand fields (Name + Code + Separate Fin Rows + Image Extract)
  const [brandName, setBrandName] = useState('');
  const [brandCode, setBrandCode] = useState('');
  const [finTypes, setFinTypes] = useState<FinType[]>(['ZigZag', 'Flat Fin']);
  const [finRows, setFinRows] = useState<Record<FinType, FinRowRange>>({
    ZigZag: { minRows: 2, maxRows: 8 },
    'Flat Fin': { minRows: 2, maxRows: 8 },
  });
  const [extractingImage, setExtractingImage] = useState(false);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const brandImageInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(Boolean(type), dialogRef, onClose);

  if (!type) return null;

  const submitCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addCustomer(custName, custCity || 'Karachi', Number(custOpening) || 0, custPhone);
    if (res.ok) {
      onShowToast(res.message);
      if (res.customer && onCustomerCreated) onCustomerCreated(res.customer);
      setCustName('');
      setCustPhone('');
      setCustCity('');
      setCustOpening('');
      onClose();
    } else {
      onShowToast(res.error);
    }
  };

  const submitSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addSupplier({
      vendorName: supName,
      city: supCity || 'Karachi',
      phone: supPhone || undefined,
      openingPayable: Number(supOpening) || 0,
    });
    if (res.ok) {
      onShowToast(res.message);
      if (res.supplier && onSupplierCreated) onSupplierCreated(res.supplier);
      setSupName('');
      setSupPhone('');
      setSupCity('');
      setSupOpening('');
      onClose();
    } else {
      onShowToast(res.error);
    }
  };

  const submitWarehouse = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addWarehouse({
      code: whCode,
      name: whName,
      subtitle: whSubtitle,
      capacityBins: Number(whBins) || 120,
      accentColor: whColor,
    });
    if (res.ok) {
      onShowToast(res.message);
      setWhCode('');
      setWhName('');
      setWhSubtitle('');
      onClose();
    } else {
      onShowToast(res.error);
    }
  };

  const submitBrand = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = brandName.trim();
    const activeFins: FinType[] = finTypes.length > 0 ? finTypes : ['ZigZag'];
    const finRowConfig: BrandMeta['finRowConfig'] = {};
    let overallMin = 12;
    let overallMax = 1;
    for (const ft of activeFins) {
      const r = finRows[ft];
      const lo = Math.min(r.minRows, r.maxRows);
      const hi = Math.max(r.minRows, r.maxRows);
      finRowConfig[ft] = { minRows: lo, maxRows: hi };
      overallMin = Math.min(overallMin, lo);
      overallMax = Math.max(overallMax, hi);
    }
    const res = addBrand({
      name: clean,
      code: brandCode.trim().toUpperCase() || undefined,
      finTypes: activeFins,
      minRows: overallMin,
      maxRows: overallMax,
      finRowConfig,
      sizes: [],
    });
    if (res.ok) {
      onShowToast(res.message);
      onBrandCreated?.(clean);
      setBrandName('');
      setBrandCode('');
      setImagePreviewUrl(null);
      onClose();
    } else {
      onShowToast(res.error);
    }
  };

  const handleBrandImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onShowToast('Image must be under 5 MB');
      return;
    }
    setExtractingImage(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image'));
        reader.readAsDataURL(file);
      });
      setImagePreviewUrl(dataUrl);
      const base64 = dataUrl.split(',')[1] ?? '';
      const res = await fetch(resolveApiUrl('/api/erp/brands/extract-image'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(await getDesktopAuthHeaders()),
        },
        credentials: 'include',
        body: JSON.stringify({ imageBase64: base64, mimeType: file.type }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        extracted?: {
          brandName?: string;
          code?: string;
          finTypes?: FinType[];
          sizes?: string[];
        };
        error?: string;
      };
      if (json.ok && json.extracted) {
        if (json.extracted.brandName) {
          setBrandName(json.extracted.brandName);
          if (!brandCode) setBrandCode(getBrandInitialCode(json.extracted.brandName));
        }
        if (json.extracted.code) setBrandCode(json.extracted.code.toUpperCase().slice(0, 6));
        if (Array.isArray(json.extracted.finTypes) && json.extracted.finTypes.length > 0) {
          setFinTypes(json.extracted.finTypes);
        }
        onShowToast('Extracted brand details from uploaded image — verify and save!');
      } else {
        onShowToast(json.error || 'Image attached — fill brand fields below to save.');
      }
    } catch {
      onShowToast('Could not process uploaded image');
    } finally {
      setExtractingImage(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md cadra-card p-5 shadow-[var(--shadow-dock)] animate-[modalIn_180ms_cubic-bezier(0.23,1,0.32,1)]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {type === 'customer' && (
          <form onSubmit={submitCustomer} className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
              <div className="inline-flex items-center gap-2 text-[15px] font-bold text-[var(--text-primary)]">
                <UserPlus size={17} className="text-[var(--brand-crimson)]" />
                <span>Quick Add Customer</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close customer modal"
                className="p-1 rounded-full text-[var(--text-muted)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <label className="block sm:col-span-2">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Party / Shop Name *
                </span>
                <input
                  type="text"
                  autoFocus
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="e.g. Bilal Radiator Works"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  WhatsApp / Phone
                </span>
                <input
                  type="text"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder="03XX-XXXXXXX"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Area / City
                </span>
                <input
                  type="text"
                  value={custCity}
                  onChange={(e) => setCustCity(e.target.value)}
                  placeholder="e.g. Karachi"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Previous Khata / Opening Balance (Rs)
                </span>
                <input
                  type="number"
                  min={0}
                  value={custOpening}
                  onChange={(e) => setCustOpening(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
                <AmountInWordsHint value={custOpening} />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
              >
                Save Customer
              </button>
            </div>
          </form>
        )}

        {type === 'supplier' && (
          <form onSubmit={submitSupplier} className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
              <div className="inline-flex items-center gap-2 text-[15px] font-bold text-[var(--text-primary)]">
                <Buildings size={17} className="text-[var(--brand-crimson)]" />
                <span>Quick Add Supplier</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close supplier modal"
                className="p-1 rounded-full text-[var(--text-muted)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <label className="block sm:col-span-2">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Supplier / Factory Name *
                </span>
                <input
                  type="text"
                  autoFocus
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="e.g. Alpha Radiators Karachi"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Phone / WhatsApp
                </span>
                <input
                  type="text"
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  placeholder="03XX-XXXXXXX"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  City
                </span>
                <input
                  type="text"
                  value={supCity}
                  onChange={(e) => setSupCity(e.target.value)}
                  placeholder="e.g. Karachi"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Opening Payable (Rs)
                </span>
                <input
                  type="number"
                  min={0}
                  value={supOpening}
                  onChange={(e) => setSupOpening(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
                <AmountInWordsHint value={supOpening} />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
              >
                Save Supplier
              </button>
            </div>
          </form>
        )}

        {type === 'warehouse' && (
          <form onSubmit={submitWarehouse} className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
              <div className="inline-flex items-center gap-2 text-[15px] font-bold text-[var(--text-primary)]">
                <WarehouseIcon size={17} className="text-[var(--brand-navy)]" />
                <span>Add New Godown / Warehouse</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close warehouse modal"
                className="p-1 rounded-full text-[var(--text-muted)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Short Code (2-12 chars) *
                </span>
                <input
                  type="text"
                  autoFocus
                  required
                  maxLength={12}
                  value={whCode}
                  onChange={(e) => setWhCode(e.target.value.toUpperCase())}
                  placeholder="e.g. W8 or SHD"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] uppercase"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Warehouse Name *
                </span>
                <input
                  type="text"
                  required
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder="e.g. Shershah Yard"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Location / Address Note
                </span>
                <input
                  type="text"
                  value={whSubtitle}
                  onChange={(e) => setWhSubtitle(e.target.value)}
                  placeholder="e.g. Plot 14 Heavy Cores"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Rack Bays
                </span>
                <input
                  type="number"
                  min={15}
                  max={500}
                  value={whBins}
                  onChange={(e) => setWhBins(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
              </label>
              <div className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-2">
                  Tag Color
                </span>
                <div className="flex items-center gap-1.5">
                  {COLOR_OPTIONS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setWhColor(hex)}
                      aria-label={`Color ${hex}`}
                      className={`w-6 h-6 rounded-full cursor-pointer ${
                        whColor === hex ? 'ring-2 ring-offset-1 ring-[var(--text-primary)]' : ''
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] cursor-pointer"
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

        {type === 'brand' && (
          <form onSubmit={submitBrand} className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
              <div className="inline-flex items-center gap-2 text-[15px] font-bold text-[var(--text-primary)]">
                <Tag size={17} className="text-[var(--brand-crimson)]" />
                <span>Add New Radiator Brand</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close brand modal"
                className="p-1 rounded-full text-[var(--text-muted)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3 text-[12px]">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block sm:col-span-2">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    1. Brand Name *
                  </span>
                  <input
                    type="text"
                    autoFocus
                    required
                    value={brandName}
                    onChange={(e) => {
                      setBrandName(e.target.value);
                      if (!brandCode) setBrandCode('');
                    }}
                    placeholder="e.g. Denso Japan, Mehran Cool"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                </label>
                <label className="block">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    Initial / Code
                  </span>
                  <input
                    type="text"
                    maxLength={6}
                    value={brandCode || (brandName.trim() ? getBrandInitialCode(brandName) : '')}
                    onChange={(e) => setBrandCode(e.target.value.toUpperCase())}
                    placeholder="Auto"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] uppercase font-mono"
                  />
                </label>
              </div>

              <div>
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1.5">
                  2. Fin Type (ZigZag, Flat Fin, or Both)
                </span>
                <div className="flex flex-wrap gap-2">
                  {FIN_TYPES.map((ft) => {
                    const active = finTypes.includes(ft);
                    return (
                      <button
                        key={ft}
                        type="button"
                        onClick={() =>
                          setFinTypes((prev) =>
                            prev.includes(ft) ? prev.filter((x) => x !== ft) : [...prev, ft]
                          )
                        }
                        className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold border cursor-pointer ${
                          active
                            ? 'bg-[var(--brand-navy)] text-white border-[var(--brand-navy)]'
                            : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                        }`}
                      >
                        {ft}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                  3. Rows Per Selected Fin Type
                </span>
                {(finTypes.length > 0 ? finTypes : (['ZigZag'] as FinType[])).map((ft) => (
                  <div
                    key={ft}
                    className="grid grid-cols-3 gap-2 items-center p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                      {ft}
                    </span>
                    <select
                      aria-label={`${ft} Min Rows`}
                      value={finRows[ft].minRows}
                      onChange={(e) =>
                        setFinRows((prev) => ({
                          ...prev,
                          [ft]: { ...prev[ft], minRows: Number(e.target.value) },
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                    >
                      {[2, 3, 4, 5, 6, 7, 8].map((r) => (
                        <option key={r} value={r}>
                          Min {r}R
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={`${ft} Max Rows`}
                      value={finRows[ft].maxRows}
                      onChange={(e) =>
                        setFinRows((prev) => ({
                          ...prev,
                          [ft]: { ...prev[ft], maxRows: Number(e.target.value) },
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                    >
                      {[2, 3, 4, 5, 6, 7, 8].map((r) => (
                        <option key={r} value={r}>
                          Max {r}R
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-dashed border-[var(--border-subtle)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ImageSquare size={16} className="text-[var(--brand-navy)] shrink-0" />
                  <span className="text-[11px] text-[var(--text-secondary)] truncate">
                    {imagePreviewUrl ? 'Product list image attached' : 'Or upload brand / product list image'}
                  </span>
                </div>
                <input
                  ref={brandImageInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleBrandImageUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={extractingImage}
                  onClick={() => brandImageInputRef.current?.click()}
                  className="px-3 py-1 rounded-full bg-[var(--brand-navy)] text-white text-[11px] font-semibold cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {extractingImage ? 'Reading...' : 'Upload Image'}
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-full border border-[var(--border-subtle)] text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
              >
                Save Brand
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
