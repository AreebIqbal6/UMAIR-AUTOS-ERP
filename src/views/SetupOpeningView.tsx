import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowCounterClockwise,
  ArrowsClockwise,
  Bank,
  CloudCheck,
  Desktop,
  DownloadSimple,
  FolderOpen,
  Package,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Storefront,
  Trash,
  UploadSimple,
} from '@phosphor-icons/react';
import {
  type AvailableAppUpdate,
  checkForAppUpdate,
  getRuntimeLabel,
  isTauriDesktop,
  type UpdateDownloadProgress,
} from '../utils/updater';
import { CURRENT_APP_VERSION } from '../utils/versionEnforcer';
import { getLanPrinterConfig, saveLanPrinterConfig } from '../utils/thermalPrint';
import { getKarachiTodayIso } from '../utils/date';
import {
  BankAccount,
  canEditRecords,
  GodamId,
  ROLE_LABELS,
  ShopSettings,
} from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import {
  fetchApiHealth,
  postErpMutation,
  resetBootstrapEtagCache,
} from '../lib/apiClient';
import { DatePickerInput } from '../components/DatePickerInput';
import { AmountInWordsHint } from '../components/AmountInWordsHint';
import { ProductSearchCombobox } from '../components/ProductSearchCombobox';
import { clearSyncQueue } from '../utils/safeSync';
import {
  BackupSnapshotRecord,
  downloadFullErpJsonBackup,
  getBackupSnapshots,
  getLinkedBackupFolderName,
  isDirectoryPickerSupported,
  linkLocalBackupDirectory,
  parseFullErpJsonBackup,
  sweepUnbackedInvoices,
} from '../utils/autoBackup';

export const SetupOpeningView: React.FC<{
  onShowToast: (msg: string) => void;
  cloudRoleLocked?: boolean;
}> = ({ onShowToast, cloudRoleLocked = false }) => {
  const queryClient = useQueryClient();
  const {
    warehouses,
    brandConfigs,
    products,
    customers,
    suppliers,
    invoices,
    ledgerEntries,
    expenses,
    shifts,
    receivingBatches,
    bankAccounts,
    shopSettings,
    openingCash,
    openingBank,
    openingPayable,
    startDate,
    booksLockedUntil,
    operatorRole,
    deviceName,
    pendingSyncCount,
    lastBackupAt,
    setDeviceName,
    refreshSyncCount,
    runSyncFlush,
    updateOpeningBalances,
    setBooksLockedUntil,
    setOpeningStockForSku,
    updateShopSettings,
    upsertBankAccount,
    deleteBankAccount,
    restoreFromBackup,
    resetDemoData,
  } = useErpStore();

  const { data: apiHealth } = useQuery({
    queryKey: ['api-health'],
    queryFn: fetchApiHealth,
    staleTime: 30_000,
  });
  const isCloudLive = apiHealth?.mode === 'neon-postgres';

  const [lockDateInput, setLockDateInput] = useState(booksLockedUntil ?? '');
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [resetPhrase, setResetPhrase] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<AvailableAppUpdate | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateDownloadProgress | null>(null);
  const [printerIp, setPrinterIp] = useState(() => getLanPrinterConfig().ip);
  const [printerPort, setPrinterPort] = useState(() => String(getLanPrinterConfig().port));

  // Shop Profile state (derived from live shopSettings until edited)
  const [profileDraft, setProfileDraft] = useState<ShopSettings | null>(null);
  const profileForm = profileDraft ?? shopSettings;
  const setProfileForm = (updater: (prev: ShopSettings) => ShopSettings) => {
    setProfileDraft((prev) => updater(prev ?? shopSettings));
  };

  // Bank Account quick add/edit state
  const [bankLabel, setBankLabel] = useState('');
  const [bankInstitution, setBankInstitution] = useState('');
  const [bankAccountNo, setBankAccountNo] = useState('');
  const [bankType, setBankType] = useState<BankAccount['type']>('Bank Transfer');
  const [bankOpening, setBankOpening] = useState('0');

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateStatus(null);
    setPendingUpdate(null);
    try {
      const res = await checkForAppUpdate();
      if (!res) {
        setUpdateStatus(`You are up to date on v${CURRENT_APP_VERSION}.`);
      } else {
        setPendingUpdate(res);
        setUpdateStatus(`New version v${res.update.availableVersion} is ready to install.`);
      }
    } catch (err) {
      setUpdateStatus(
        err instanceof Error
          ? `Could not check for updates: ${err.message}`
          : 'Could not reach the update server right now.'
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!pendingUpdate) return;
    setInstallingUpdate(true);
    setUpdateProgress({
      percent: 0,
      downloadedBytes: 0,
      totalBytes: null,
      phase: pendingUpdate.update.mode === 'desktop' ? 'downloading' : 'restarting',
    });
    try {
      await pendingUpdate.install((p) => setUpdateProgress(p));
    } catch (err) {
      setInstallingUpdate(false);
      setUpdateProgress(null);
      setUpdateStatus(
        err instanceof Error ? `Update failed: ${err.message}` : 'Update failed. Please retry.'
      );
    }
  };

  const [cash, setCash] = useState(String(openingCash));
  const [bank, setBank] = useState(String(openingBank));
  const [payable, setPayable] = useState(String(openingPayable));
  const [date, setDate] = useState(startDate);
  const [terminalInput, setTerminalInput] = useState(deviceName);
  const defaultWh = warehouses[0]?.id ?? '1FA';
  const [openingProdId, setOpeningProdId] = useState(products[0]?.id ?? '');
  const [openingGodam, setOpeningGodam] = useState<GodamId>(defaultWh);
  const [openingQty, setOpeningQty] = useState(
    String(products[0]?.stockByGodam[defaultWh] ?? 0)
  );
  const [openingCost, setOpeningCost] = useState(String(products[0]?.avgCost ?? 0));
  const [snapshots, setSnapshots] = useState<BackupSnapshotRecord[]>([]);
  const [linkedFolder, setLinkedFolder] = useState<string | null>(() =>
    getLinkedBackupFolderName('primary')
  );
  const [secondaryFolder, setSecondaryFolder] = useState<string | null>(() =>
    getLinkedBackupFolderName('secondary')
  );

  useEffect(() => {
    void refreshSyncCount();
    void getBackupSnapshots().then(setSnapshots);
  }, [refreshSyncCount, lastBackupAt]);

  const canEdit = canEditRecords(operatorRole);

  const handleSaveOpening = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateOpeningBalances({
      openingCash: Number(cash),
      openingBank: Number(bank),
      openingPayable: Number(payable) || 0,
      startDate: date,
    });
    onShowToast(res.ok ? res.message : res.error);
  };

  const handleSaveShopProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateShopSettings(profileForm);
    if (res.ok) setProfileDraft(null);
    onShowToast(res.ok ? res.message : res.error);
  };

  const handleAddBankAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const res = upsertBankAccount({
      name: bankLabel,
      bankName: bankInstitution || bankType,
      accountNo: bankAccountNo,
      type: bankType,
      openingBalance: Math.max(0, Math.round(Number(bankOpening) || 0)),
      isActive: true,
    });
    if (res.ok) {
      setBankLabel('');
      setBankInstitution('');
      setBankAccountNo('');
      setBankOpening('0');
      onShowToast(res.message);
    } else {
      onShowToast(res.error);
    }
  };

  return (
    <div className="space-y-4">
      {!canEdit && (
        <div className="cadra-card px-4 py-2.5 flex items-center gap-2 bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 text-[12px] font-medium text-[var(--text-primary)]">
          <span>
            View only — Only Admin 1 can change shop settings, bank accounts, opening balances, or backups.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Shop Profile, Opening Balances, Period Lock, Terminal & Handover */}
        <div className="lg:col-span-6 space-y-4">
          {/* Shop Profile & Receipt Settings */}
          <form onSubmit={handleSaveShopProfile} className="cadra-card p-5 sm:p-6 space-y-4">
            <div className="inline-flex items-center gap-2 text-[15px] font-bold maxim-bar text-[var(--text-primary)]">
              <Storefront size={17} />
              <span>Shop Profile &amp; Receipt Format</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Shop Name
                </span>
                <input
                  type="text"
                  required
                  value={profileForm.shopName}
                  onChange={(e) => setProfileForm((p) => ({ ...p, shopName: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Tagline
                </span>
                <input
                  type="text"
                  value={profileForm.tagline}
                  onChange={(e) => setProfileForm((p) => ({ ...p, tagline: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="sm:col-span-2 block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Shop Address
                </span>
                <input
                  type="text"
                  value={profileForm.address}
                  onChange={(e) => setProfileForm((p) => ({ ...p, address: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Primary Phone
                </span>
                <input
                  type="text"
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+92 333 3018956"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Secondary Phone
                </span>
                <input
                  type="text"
                  value={profileForm.secondaryPhone}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, secondaryPhone: e.target.value }))
                  }
                  placeholder="+92 334 3978359"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  NTN (Optional)
                </span>
                <input
                  type="text"
                  value={profileForm.ntn}
                  onChange={(e) => setProfileForm((p) => ({ ...p, ntn: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  STRN (Optional)
                </span>
                <input
                  type="text"
                  value={profileForm.strn}
                  onChange={(e) => setProfileForm((p) => ({ ...p, strn: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Default Receipt Size
                </span>
                <select
                  value={profileForm.receiptFormat}
                  onChange={(e) =>
                    setProfileForm((p) => ({
                      ...p,
                      receiptFormat: e.target.value as ShopSettings['receiptFormat'],
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                >
                  <option value="80mm">80mm Thermal</option>
                  <option value="58mm">58mm Thermal</option>
                  <option value="A4">A4 Full Page</option>
                </select>
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Invoice Prefix
                </span>
                <input
                  type="text"
                  value={profileForm.invoicePrefix}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, invoicePrefix: e.target.value.toUpperCase() }))
                  }
                  maxLength={8}
                  placeholder="INV"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] font-mono"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={!canEdit}
              className="px-5 py-2 rounded-full bg-[var(--brand-navy)] hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[12px] font-semibold cursor-pointer btn-press"
            >
              Save Shop Profile
            </button>
          </form>

          {/* Opening Balances & Period Lock */}
          <form onSubmit={handleSaveOpening} className="cadra-card p-5 sm:p-6 space-y-4">
            <div className="inline-flex items-center gap-2 text-[15px] font-bold maxim-bar text-[var(--text-primary)]">
              <SlidersHorizontal size={17} />
              <span>Opening Balances &amp; Start Date</span>
            </div>
            <p className="text-[12px] text-[var(--text-muted)] m-0">
              Starting cash, bank balance, and supplier payable when your books begin.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Opening Cash in Drawer (Rs)
                </span>
                <input
                  type="number"
                  min={0}
                  value={cash}
                  onChange={(e) => setCash(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
                <AmountInWordsHint value={cash} />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Opening Bank Balance (Rs)
                </span>
                <input
                  type="number"
                  min={0}
                  value={bank}
                  onChange={(e) => setBank(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
                <AmountInWordsHint value={bank} />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Opening Supplier Payables (Rs)
                </span>
                <input
                  type="number"
                  min={0}
                  value={payable}
                  onChange={(e) => setPayable(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
                <AmountInWordsHint value={payable} />
              </label>
              <div className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Books Start Date
                </span>
                <DatePickerInput value={date} onChange={setDate} ariaLabel="Books Start Date" />
              </div>
            </div>

            <button
              type="submit"
              disabled={!canEdit}
              className="px-5 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
            >
              Save Opening Balances
            </button>

            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-bold text-[var(--text-primary)]">
                    Closing Date Lock
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {booksLockedUntil
                      ? `Locked through ${booksLockedUntil} — past entries cannot be changed.`
                      : 'Unlocked — all dates are open for adjustments.'}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                    booksLockedUntil
                      ? 'bg-[var(--accent-amber)]/20 text-[var(--accent-amber)] border border-[var(--accent-amber)]/40'
                      : 'bg-[var(--accent-emerald)]/15 text-[var(--accent-emerald)]'
                  }`}
                >
                  {booksLockedUntil ? `Locked through ${booksLockedUntil}` : 'Open'}
                </span>
              </div>
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-44">
                    <DatePickerInput
                      value={lockDateInput || getKarachiTodayIso()}
                      onChange={setLockDateInput}
                      ariaLabel="Fiscal closing lock date"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const target = lockDateInput || getKarachiTodayIso();
                      const res = setBooksLockedUntil(target);
                      onShowToast(res.ok ? res.message : res.error);
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
                  >
                    Lock Period
                  </button>
                  {booksLockedUntil && (
                    <button
                      type="button"
                      onClick={() => {
                        const res = setBooksLockedUntil(null);
                        if (res.ok) setLockDateInput('');
                        onShowToast(res.ok ? res.message : res.error);
                      }}
                      className="px-3.5 py-1.5 rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[11.5px] font-semibold cursor-pointer"
                    >
                      Unlock Period
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Active Session & Device Name (Clean Aligned Row) */}
            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
              <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)]">
                <ShieldCheck size={16} />
                <span>Active Account &amp; Device Name</span>
              </div>
              <div className="px-3 py-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]">
                <div className="font-semibold text-[var(--text-primary)]">
                  Signed in as: {ROLE_LABELS[operatorRole]}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {cloudRoleLocked
                    ? 'Use Sign Out at the top right to switch accounts.'
                    : 'Sign out to log in with a different role.'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Desktop
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
                  />
                  <input
                    type="text"
                    aria-label="Registered Terminal Device Name"
                    value={terminalInput}
                    onChange={(e) => setTerminalInput(e.target.value)}
                    placeholder="e.g. Counter PC / Godown Tablet"
                    className="w-full h-10 pl-8 pr-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeviceName(terminalInput);
                    onShowToast(
                      `Device saved as "${terminalInput.trim() || 'Madina Plaza Counter PC'}"`
                    );
                  }}
                  className="h-10 px-4 rounded-xl bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press shrink-0 whitespace-nowrap"
                >
                  Save Device
                </button>
              </div>
            </div>

            {/* Opening Stock Per Item */}
            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5">
              <div className="inline-flex items-center gap-2 text-[13.5px] font-bold maxim-bar text-[var(--text-primary)]">
                <Package size={15} />
                <span>Opening Stock Adjustment</span>
              </div>
              <div className="space-y-2 text-[12px]">
                <ProductSearchCombobox
                  products={products}
                  warehouses={warehouses}
                  brandConfigs={brandConfigs}
                  value={openingProdId}
                  onSelect={(prod) => {
                    setOpeningProdId(prod.id);
                    setOpeningQty(String(prod.stockByGodam[openingGodam] ?? 0));
                    setOpeningCost(String(prod.avgCost ?? 0));
                  }}
                  placeholder="Search item by brand, size, or SKU..."
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <label className="block">
                    <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                      Godown
                    </span>
                    <select
                      aria-label="Handover Warehouse"
                      value={openingGodam}
                      onChange={(e) => {
                        const g = e.target.value as GodamId;
                        setOpeningGodam(g);
                        const found = products.find((p) => p.id === openingProdId);
                        if (found) setOpeningQty(String(found.stockByGodam[g] ?? 0));
                      }}
                      className="w-full h-9 px-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} · {w.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                      Qty (pcs)
                    </span>
                    <input
                      type="number"
                      min={0}
                      aria-label="Opening Qty"
                      value={openingQty}
                      onChange={(e) => setOpeningQty(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                      Avg Cost (Rs)
                    </span>
                    <input
                      type="number"
                      min={0}
                      aria-label="Opening Avg Cost"
                      value={openingCost}
                      onChange={(e) => setOpeningCost(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => {
                    const res = setOpeningStockForSku({
                      productId: openingProdId,
                      godam: openingGodam,
                      qty: Number(openingQty) || 0,
                      avgCost: Number(openingCost) || 0,
                    });
                    onShowToast(res.ok ? res.message : res.error);
                  }}
                  className="w-full py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-strong)] text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer btn-press disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  Save Opening Stock
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* Right Column: Bank Accounts, Backups, App Updates, Thermal Printer */}
        <div className="lg:col-span-6 space-y-4">
          {/* Bank & Mobile Wallet Accounts */}
          <section className="cadra-card p-5 sm:p-6 space-y-3.5">
            <div className="inline-flex items-center gap-2 text-[15px] font-bold maxim-bar text-[var(--text-primary)]">
              <Bank size={17} />
              <span>Bank &amp; Mobile Wallet Accounts</span>
            </div>
            <div className="space-y-2">
              {bankAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--text-primary)] truncate">
                      {acc.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {acc.bankName} · {acc.accountNo} · {acc.type}
                    </div>
                  </div>
                  {canEdit && bankAccounts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const res = deleteBankAccount(acc.id);
                        onShowToast(res.ok ? res.message : res.error);
                      }}
                      aria-label={`Delete ${acc.name}`}
                      className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-soft)] cursor-pointer shrink-0"
                    >
                      <Trash size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {canEdit && (
              <form
                onSubmit={handleAddBankAccount}
                className="pt-3 border-t border-[var(--border-subtle)] space-y-2 text-[12px]"
              >
                <div className="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                  Add Bank / JazzCash / Easypaisa Account
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={bankLabel}
                    onChange={(e) => setBankLabel(e.target.value)}
                    placeholder="Account Label (e.g. Meezan Main)"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  <input
                    type="text"
                    required
                    value={bankInstitution}
                    onChange={(e) => setBankInstitution(e.target.value)}
                    placeholder="Bank / Wallet Name"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  <input
                    type="text"
                    required
                    value={bankAccountNo}
                    onChange={(e) => setBankAccountNo(e.target.value)}
                    placeholder="Account / Mobile Number"
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] font-mono"
                  />
                  <select
                    value={bankType}
                    onChange={(e) => setBankType(e.target.value as BankAccount['type'])}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="JazzCash">JazzCash</option>
                    <option value="Easypaisa">Easypaisa</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    value={bankOpening}
                    onChange={(e) => setBankOpening(e.target.value)}
                    placeholder="Opening Balance (Rs)"
                    className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press whitespace-nowrap"
                  >
                    <Plus size={13} weight="bold" />
                    <span>Add Account</span>
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Shop Backups & Sync */}
          <section className="cadra-card p-5 sm:p-6 space-y-3.5">
            <div className="inline-flex items-center gap-2 text-[15px] font-bold maxim-bar text-[var(--text-primary)]">
              <CloudCheck size={17} className="text-[var(--accent-emerald)]" />
              <span>Backups &amp; Sync</span>
            </div>

            <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Connection</span>
                <strong className="text-[var(--text-primary)]">
                  {isCloudLive ? 'Connected' : 'Offline (Saved on this PC)'}
                </strong>
              </div>
              <div className="flex justify-between tabular-nums">
                <span className="text-[var(--text-muted)]">Pending Changes</span>
                <strong className={pendingSyncCount > 0 ? 'text-[var(--brand-crimson)]' : 'text-[var(--accent-emerald)]'}>
                  {pendingSyncCount}
                </strong>
              </div>
              <div className="flex justify-between tabular-nums">
                <span className="text-[var(--text-muted)]">Auto-Saved Snapshots</span>
                <strong className="text-[var(--accent-emerald)]">{snapshots.length} saved</strong>
              </div>
              {linkedFolder && (
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Backup Folder</span>
                  <strong className="text-[var(--accent-blue)]">{linkedFolder}</strong>
                </div>
              )}
              {secondaryFolder && (
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">USB Mirror</span>
                  <strong className="text-[var(--accent-emerald)]">{secondaryFolder}</strong>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {isDirectoryPickerSupported() && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await linkLocalBackupDirectory('primary');
                      if (res.ok && res.name) {
                        setLinkedFolder(res.name);
                        onShowToast(`Backup folder "${res.name}" linked`);
                      } else if (res.error) {
                        onShowToast(res.error);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
                  >
                    <FolderOpen size={14} />
                    <span>{linkedFolder ? 'Relink Backup Folder' : 'Link Backup Folder'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await linkLocalBackupDirectory('secondary');
                      if (res.ok && res.name) {
                        setSecondaryFolder(res.name);
                        onShowToast(`USB Mirror "${res.name}" linked`);
                      } else if (res.error) {
                        onShowToast(res.error);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press"
                  >
                    <FolderOpen size={14} />
                    <span>{secondaryFolder ? 'Relink USB Mirror' : 'Link USB Mirror'}</span>
                  </button>
                  {(linkedFolder || secondaryFolder) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const swept = await sweepUnbackedInvoices(invoices);
                        onShowToast(
                          swept > 0
                            ? `Saved ${swept} bill(s) to linked backup folders`
                            : 'All bills are already backed up'
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
                    >
                      <DownloadSimple size={14} />
                      <span>Save Missed Bills</span>
                    </button>
                  )}
                </>
              )}

              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    downloadFullErpJsonBackup({
                      warehouses,
                      products,
                      customers,
                      suppliers,
                      invoices,
                      ledgerEntries,
                      expenses,
                      shifts,
                      receivingBatches,
                      openingCash,
                      openingBank,
                      openingPayable,
                      startDate,
                    });
                    onShowToast('Downloaded full Umair Autos backup (.json)');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press"
                >
                  <DownloadSimple size={14} />
                  <span>Download Backup</span>
                </button>
              )}

              <input
                ref={restoreInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const txt = await file.text();
                  const parsed = parseFullErpJsonBackup(txt);
                  if (!parsed.ok) {
                    onShowToast(parsed.error);
                    return;
                  }
                  if (isCloudLive) {
                    const cloudRes = await postErpMutation(
                      '/api/erp/backup/restore',
                      parsed.data as unknown as Record<string, unknown>
                    );
                    if (!cloudRes.ok) {
                      onShowToast(cloudRes.error || 'Could not restore backup to cloud.');
                      return;
                    }
                    resetBootstrapEtagCache();
                    await queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
                  }
                  const res = restoreFromBackup(parsed.data);
                  onShowToast(res.ok ? res.message : res.error);
                }}
              />
              {canEdit && (
                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press"
                >
                  <UploadSimple size={14} />
                  <span>Restore Backup</span>
                </button>
              )}

              <button
                type="button"
                onClick={async () => {
                  const res = await runSyncFlush();
                  resetBootstrapEtagCache();
                  await queryClient.invalidateQueries({ queryKey: ['cloud-bootstrap'] });
                  onShowToast(
                    res.status === 'local-only'
                      ? `Offline storage active (${res.remaining} pending)`
                      : `Synced ${res.flushed} change(s)`
                  );
                }}
                className="px-3.5 py-1.5 rounded-full bg-[var(--bg-active-pill)] text-[var(--text-active-pill)] text-[11.5px] font-semibold cursor-pointer btn-press"
              >
                Sync Now
              </button>

              {pendingSyncCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await clearSyncQueue();
                    await refreshSyncCount();
                    onShowToast('Cleared pending queue');
                  }}
                  className="px-3 py-1.5 rounded-full border border-[var(--border-subtle)] text-[11.5px] font-medium text-[var(--text-secondary)] cursor-pointer"
                >
                  Clear Pending
                </button>
              )}
            </div>

            {snapshots.length > 0 && (
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5 max-h-36 overflow-y-auto">
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                  Recent Auto-Snapshots
                </div>
                {snapshots.slice(0, 4).map((snap) => (
                  <div
                    key={snap.id}
                    className="flex justify-between text-[11px] text-[var(--text-secondary)] tabular-nums"
                  >
                    <span className="truncate">{snap.reason}</span>
                    <span className="text-[var(--text-muted)] shrink-0">
                      {snap.invoiceCount} bills · {snap.productCount} items
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Software Version & Auto-Updates */}
          <section className="cadra-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[14px] font-bold text-[var(--text-primary)]">
                  Software Updates
                </div>
                <div className="text-[11.5px] text-[var(--text-muted)]">
                  v{CURRENT_APP_VERSION} · {getRuntimeLabel()} ·{' '}
                  {isTauriDesktop() ? 'Desktop App' : 'Web App'}
                </div>
              </div>
              <button
                type="button"
                disabled={checkingUpdate || installingUpdate}
                onClick={() => void handleCheckUpdates()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press disabled:opacity-60"
              >
                <ArrowsClockwise
                  size={13}
                  weight="bold"
                  className={checkingUpdate ? 'animate-spin' : ''}
                />
                <span>{checkingUpdate ? 'Checking...' : 'Check for Updates'}</span>
              </button>
            </div>
            {updateStatus && (
              <div className="text-[11.5px] text-[var(--text-primary)] bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] rounded-lg px-3 py-2">
                {updateStatus}
              </div>
            )}
            {pendingUpdate && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold">
                    v{pendingUpdate.update.currentVersion} → v{pendingUpdate.update.availableVersion}
                  </span>
                  <button
                    type="button"
                    disabled={installingUpdate}
                    onClick={() => void handleInstallUpdate()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white text-[11.5px] font-semibold cursor-pointer btn-press disabled:opacity-60"
                  >
                    <DownloadSimple size={13} weight="bold" />
                    <span>
                      {installingUpdate
                        ? updateProgress?.phase === 'installing'
                          ? 'Installing...'
                          : updateProgress?.phase === 'restarting'
                            ? 'Restarting...'
                            : `Downloading (${updateProgress?.percent ?? 0}%)...`
                        : 'Download, Install & Restart'}
                    </span>
                  </button>
                </div>
                {pendingUpdate.update.releaseNotes && (
                  <div className="text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap">
                    {pendingUpdate.update.releaseNotes}
                  </div>
                )}
                {installingUpdate && (
                  <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent-emerald)] transition-[transform,opacity] duration-200"
                      style={{ width: `${Math.max(updateProgress?.percent ?? 8, 8)}%` }}
                    />
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Thermal Receipt Printer */}
          <section className="cadra-card p-5 space-y-2.5">
            <div>
              <div className="text-[14px] font-bold text-[var(--text-primary)]">
                Thermal Receipt Printer (80mm)
              </div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Enter your shop Wi-Fi printer address (e.g. 192.168.1.100, port 9100) for direct printing in the Windows app.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label="Thermal printer IP address"
                value={printerIp}
                onChange={(e) => setPrinterIp(e.target.value)}
                placeholder="192.168.1.100"
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] font-mono w-44"
              />
              <input
                type="number"
                min={1}
                max={65535}
                aria-label="Thermal printer TCP port"
                value={printerPort}
                onChange={(e) => setPrinterPort(e.target.value)}
                placeholder="9100"
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] font-mono w-24 tabular-nums"
              />
              <button
                type="button"
                onClick={() => {
                  const res = saveLanPrinterConfig({
                    ip: printerIp,
                    port: Number(printerPort) || 9100,
                  });
                  if (res.ok) {
                    onShowToast(`Saved printer ${res.config.ip}:${res.config.port}`);
                  } else {
                    onShowToast(res.error);
                  }
                }}
                className="px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
              >
                Save Printer
              </button>
            </div>
          </section>

          {/* Sample Data Reset (Local Mode Only — Hidden on Live Shop Cloud DB) */}
          {canEdit && !isCloudLive && (
            <section className="cadra-card p-4 border border-[var(--accent-coral)]/40 bg-[var(--accent-coral-soft)]/30 space-y-2">
              <div className="text-[12px] font-bold text-[var(--accent-coral)]">
                Danger Zone — Reset Local Sample Data
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label="Type RESET to confirm"
                  value={resetPhrase}
                  onChange={(e) => setResetPhrase(e.target.value)}
                  placeholder="Type RESET to unlock"
                  className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--accent-coral)]/40 text-[12px] font-mono w-44"
                />
                <button
                  type="button"
                  disabled={resetPhrase !== 'RESET'}
                  onClick={() => {
                    resetDemoData();
                    setResetPhrase('');
                    onShowToast('Restored local sample dataset');
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-1.5 rounded-full bg-[var(--accent-coral)] text-white text-[12px] font-semibold cursor-pointer btn-press disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <ArrowCounterClockwise size={14} />
                  <span>Reset Sample Data</span>
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
