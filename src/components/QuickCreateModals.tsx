import React, { useRef, useState } from 'react';
import { Tag, UserPlus, Warehouse as WarehouseIcon, X } from '@phosphor-icons/react';
import { useErpStore } from '../store/useErpStore';
import { type Customer, FIN_TYPES, type FinType } from '../schemas/erpSchemas';
import { useFocusTrap } from '../hooks/useFocusTrap';

export type QuickCreateType = null | 'customer' | 'warehouse' | 'brand';

interface QuickCreateModalsProps {
  type: QuickCreateType;
  onClose: () => void;
  onShowToast: (msg: string) => void;
  onCustomerCreated?: (customer: Customer) => void;
  onBrandCreated?: (brandName: string) => void;
}

const COLOR_OPTIONS = ['#0f2a4d', '#0d7a4e', '#9a6d16', '#b45309', '#6d28d9', '#be123c'];

export const QuickCreateModals: React.FC<QuickCreateModalsProps> = ({
  type,
  onClose,
  onShowToast,
  onCustomerCreated,
  onBrandCreated,
}) => {
  const { addCustomer, addWarehouse, addBrand } = useErpStore();

  // Customer fields
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custCity, setCustCity] = useState('Karachi');
  const [custOpening, setCustOpening] = useState('0');

  // Warehouse fields
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whSubtitle, setWhSubtitle] = useState('');
  const [whBins, setWhBins] = useState('120');
  const [whColor, setWhColor] = useState(COLOR_OPTIONS[0]);

  // Brand fields (Name + ZigZag/Flat Fin 2R-8R + Sizes)
  const [brandName, setBrandName] = useState('');
  const [finTypes, setFinTypes] = useState<FinType[]>(['ZigZag', 'Flat Fin']);
  const [minRows, setMinRows] = useState(2);
  const [maxRows, setMaxRows] = useState(8);
  const [brandSizes, setBrandSizes] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(Boolean(type), dialogRef, onClose);

  if (!type) return null;

  const submitCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addCustomer(custName, custCity, Number(custOpening) || 0, custPhone);
    if (res.ok) {
      onShowToast(res.message);
      if (res.customer && onCustomerCreated) onCustomerCreated(res.customer);
      setCustName('');
      setCustPhone('');
      setCustOpening('0');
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
    const sizes = brandSizes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = addBrand({
      name: clean,
      finTypes: finTypes.length > 0 ? finTypes : ['ZigZag'],
      minRows,
      maxRows,
      sizes,
    });
    if (res.ok) {
      onShowToast(res.message);
      onBrandCreated?.(clean);
      setBrandName('');
      setBrandSizes('');
      onClose();
    } else {
      onShowToast(res.error);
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
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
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
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Brand Name *
                </span>
                <input
                  type="text"
                  autoFocus
                  required
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="e.g. Denso Japan, Mehran Cool"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>

              <div>
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1.5">
                  Fin Options (2R to 8R)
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
                        {ft} (2R–8R)
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    Min Rows
                  </span>
                  <select
                    value={minRows}
                    onChange={(e) => setMinRows(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    {[2, 3, 4, 5, 6, 7, 8].map((r) => (
                      <option key={r} value={r}>
                        {r}R
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    Max Rows
                  </span>
                  <select
                    value={maxRows}
                    onChange={(e) => setMaxRows(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    {[2, 3, 4, 5, 6, 7, 8].map((r) => (
                      <option key={r} value={r}>
                        {r}R
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Initial Sizes (comma-separated, optional — more sizes added when orders arrive)
                </span>
                <input
                  type="text"
                  value={brandSizes}
                  onChange={(e) => setBrandSizes(e.target.value)}
                  placeholder="e.g. 26x25, 28x28, 30x30"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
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
                Save Brand
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
