import React, { useRef, useState } from 'react';
import { Tag, UserPlus, Warehouse as WarehouseIcon, X } from '@phosphor-icons/react';
import { useErpStore } from '../store/useErpStore';
import type { Customer } from '../schemas/erpSchemas';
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

  // Brand field
  const [brandName, setBrandName] = useState('');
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
    const res = addBrand(clean);
    if (res.ok) {
      onShowToast(res.message);
      onBrandCreated?.(clean);
      setBrandName('');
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
                <span>Add New Godam / Warehouse</span>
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
            <label className="block text-[12px]">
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
