import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowCounterClockwise,
  ArrowsClockwise,
  CloudCheck,
  Desktop,
  DownloadSimple,
  FolderOpen,
  Package,
  ShieldCheck,
  SlidersHorizontal,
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
import {
  buildSanitizedDiagnosticsBundle,
  getClientTelemetryEvents,
} from '../utils/telemetry';
import { saveBlobAsFile } from '../utils/saveFile';
import { buildDoubleEntryTrialBalance } from '../engine/doubleEntry';
import { getKarachiTodayIso } from '../utils/date';
import { canEditRecords, GodamId, ROLE_LABELS } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { fetchApiHealth } from '../lib/apiClient';
import { DatePickerInput } from '../components/DatePickerInput';
import { AmountInWordsHint } from '../components/AmountInWordsHint';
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
  const {
    warehouses,
    products,
    customers,
    invoices,
    ledgerEntries,
    expenses,
    shifts,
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
    restoreFromBackup,
    resetDemoData,
  } = useErpStore();

  const { data: apiHealth, refetch: refetchHealth, isFetching: checkingHealth } = useQuery({
    queryKey: ['api-health'],
    queryFn: fetchApiHealth,
    staleTime: 30_000,
  });

  const [lockDateInput, setLockDateInput] = useState(booksLockedUntil ?? '');
  const [diagErrorCount] = useState(() => getClientTelemetryEvents().length);
  const trialBalance = React.useMemo(
    () =>
      buildDoubleEntryTrialBalance({
        openingCash,
        openingBank,
        openingPayable,
        startDate,
        products,
        invoices,
        ledgerEntries,
        expenses,
      }),
    [
      openingCash,
      openingBank,
      openingPayable,
      startDate,
      products,
      invoices,
      ledgerEntries,
      expenses,
    ]
  );

  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [resetPhrase, setResetPhrase] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<AvailableAppUpdate | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateDownloadProgress | null>(null);
  const [printerIp, setPrinterIp] = useState(() => getLanPrinterConfig().ip);
  const [printerPort, setPrinterPort] = useState(() => String(getLanPrinterConfig().port));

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

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateOpeningBalances({
      openingCash: Number(cash),
      openingBank: Number(bank),
      openingPayable: Number(payable) || 0,
      startDate: date,
    });
    onShowToast(res.ok ? res.message : res.error);
  };

  return (
    <div className="space-y-4">
      {!canEdit && (
        <div className="cadra-card px-4 py-2.5 flex items-center gap-2 bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 text-[12px] font-medium text-[var(--text-primary)]">
          <span>
            View-Only Setup — Only Owner can modify opening balances, stock valuation, or restore/reset data.
          </span>
        </div>
      )}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <form onSubmit={handleSave} className="lg:col-span-6 cadra-card p-6 space-y-4">
        <div className="inline-flex items-center gap-2 text-[15px] font-bold maxim-bar text-[var(--text-primary)]">
          <SlidersHorizontal size={17} />
          <span>Start Software · Opening Balances &amp; Initial Entry Setup</span>
        </div>
        <p className="text-[12.5px] text-[var(--text-muted)] m-0">
          Configure opening Cash Drawer, Bank Balance, and Fiscal Start Date.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px]">
          <label className="block">
            <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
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
            <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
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
            <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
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
            <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
              Books Start Date
            </span>
            <DatePickerInput value={date} onChange={setDate} ariaLabel="Books Start Date" />
          </div>
        </div>

        <button
          type="submit"
          disabled={!canEdit}
          className="px-5 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[12.5px] font-semibold cursor-pointer btn-press shadow-xs"
        >
          Save Opening Balances
        </button>

        {/* Fiscal Period Lock (Closing Date) */}
        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-bold text-[var(--text-primary)]">
                Fiscal Period Lock (Closing Date)
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                {booksLockedUntil
                  ? `Books locked through ${booksLockedUntil} — no posting or voiding on or before this date.`
                  : 'Unlocked — all dates open for Owner / Admin adjustments.'}
              </div>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                booksLockedUntil
                  ? 'bg-[var(--accent-amber)]/20 text-[var(--accent-amber)] border border-[var(--accent-amber)]/40'
                  : 'bg-[var(--accent-emerald)]/15 text-[var(--accent-emerald)]'
              }`}
            >
              {booksLockedUntil ? `Locked ≤ ${booksLockedUntil}` : 'Open'}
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

        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
          <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)]">
            <ShieldCheck size={16} />
            <span>Operator Role &amp; Registered Terminal Name</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]">
              <div className="font-semibold text-[var(--text-primary)]">
                Active Session: {ROLE_LABELS[operatorRole]}
              </div>
              <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                {cloudRoleLocked
                  ? 'Role locked to verified cloud sign-in session. Sign out to switch roles.'
                  : 'Sign out and sign in at /login to switch roles.'}
              </div>
            </div>

            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <Desktop
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                />
                <input
                  type="text"
                  aria-label="Registered Terminal Device Name"
                  value={terminalInput}
                  onChange={(e) => setTerminalInput(e.target.value)}
                  placeholder="e.g. Counter PC-1 / Godown Tablet"
                  className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeviceName(terminalInput);
                  onShowToast(`Terminal registered as "${terminalInput.trim() || 'Madina Plaza Counter PC'}"`);
                }}
                className="px-3 py-2 rounded-xl bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press shrink-0"
              >
                Save Device
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
            <div className="inline-flex items-center gap-2 text-[13.5px] font-bold maxim-bar text-[var(--text-primary)]">
              <Package size={15} />
              <span>Initial Stock Valuation Handover (Per SKU &amp; Godown)</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
              <select
                aria-label="Handover SKU"
                value={openingProdId}
                onChange={(e) => {
                  const id = e.target.value;
                  setOpeningProdId(id);
                  const found = products.find((p) => p.id === id);
                  if (found) {
                    setOpeningQty(String(found.stockByGodam[openingGodam] ?? 0));
                    setOpeningCost(String(found.avgCost));
                  }
                }}
                className="col-span-2 px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.brand} · {p.name} ({p.sku})
                  </option>
                ))}
              </select>
              <select
                aria-label="Handover Warehouse"
                value={openingGodam}
                onChange={(e) => {
                  const g = e.target.value as GodamId;
                  setOpeningGodam(g);
                  const found = products.find((p) => p.id === openingProdId);
                  if (found) setOpeningQty(String(found.stockByGodam[g] ?? 0));
                }}
                className="px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
              <label className="block">
                <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                  Opening Qty (pcs)
                </span>
                <input
                  type="number"
                  min={0}
                  aria-label="Opening Qty"
                  value={openingQty}
                  onChange={(e) => setOpeningQty(e.target.value)}
                  placeholder="Qty"
                  className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
              </label>
              <label className="col-span-2 block">
                <span className="block text-[10.5px] font-medium text-[var(--text-muted)] mb-1">
                  Avg Cost (Rs)
                </span>
                <input
                  type="number"
                  min={0}
                  aria-label="Opening Avg Cost"
                  value={openingCost}
                  onChange={(e) => setOpeningCost(e.target.value)}
                  placeholder="Avg Cost (Rs)"
                  className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums"
                />
              </label>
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
                className="col-span-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-strong)] text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer btn-press disabled:opacity-45 disabled:cursor-not-allowed"
              >
                Set SKU Opening Stock
              </button>
            </div>
          </div>
        </div>
      </form>

      <section className="lg:col-span-6 cadra-card p-6 flex flex-col justify-between space-y-4">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)]">
            <CloudCheck size={16} className="text-[var(--accent-emerald)]" />
            <span>Shop Backups &amp; Cloud Sync</span>
          </div>

          <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Storage Mode</span>
              <strong className="text-[var(--text-primary)]">
                {apiHealth?.mode === 'neon-postgres'
                  ? 'Live Cloud Sync Connected'
                  : 'Local Offline Mode (Safe on PC)'}
              </strong>
            </div>
            <div className="flex justify-between tabular-nums">
              <span className="text-[var(--text-muted)]">Unsynced Entries</span>
              <strong className="text-[var(--brand-crimson)]">{pendingSyncCount}</strong>
            </div>
            <div className="flex justify-between tabular-nums">
              <span className="text-[var(--text-muted)]">Auto-Saved Snapshots</span>
              <strong className="text-[var(--accent-emerald)]">{snapshots.length} saved</strong>
            </div>
            {linkedFolder && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Primary Backup Folder</span>
                <strong className="text-[var(--accent-blue)]">{linkedFolder}</strong>
              </div>
            )}
            {secondaryFolder && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Secondary USB Mirror</span>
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
                      onShowToast(`Primary "${res.name}" linked — auto-saves PDF + XLSX + SQL + JSON`);
                    } else if (res.error) {
                      onShowToast(res.error);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
                >
                  <FolderOpen size={14} />
                  <span>{linkedFolder ? 'Relink Primary Folder' : 'Link Primary Folder'}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await linkLocalBackupDirectory('secondary');
                    if (res.ok && res.name) {
                      setSecondaryFolder(res.name);
                      onShowToast(`USB Mirror "${res.name}" linked for dual redundancy`);
                    } else if (res.error) {
                      onShowToast(res.error);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press"
                >
                  <FolderOpen size={14} />
                  <span>{secondaryFolder ? 'Relink USB Mirror' : 'Link USB Mirror Folder'}</span>
                </button>
                {(linkedFolder || secondaryFolder) && (
                  <button
                    type="button"
                    onClick={async () => {
                      const swept = await sweepUnbackedInvoices(invoices);
                      onShowToast(
                        swept > 0
                          ? `Archived ${swept} invoice(s) as PDF + XLSX + SQL + JSON`
                          : 'All invoices are already backed up in linked folders'
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
                  >
                    <DownloadSimple size={14} />
                    <span>Sweep Unbacked Bills</span>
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
                  suppliers: [],
                  invoices,
                  ledgerEntries,
                  expenses,
                  shifts,
                  openingCash,
                  openingBank,
                  openingPayable: 0,
                  startDate,
                });
                onShowToast('Downloaded full Umair Autos backup file (.json)');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press"
            >
              <DownloadSimple size={14} />
              <span>Export Full Backup (.json)</span>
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
              <span>Restore Backup (.json)</span>
            </button>
            )}

            <button
              type="button"
              onClick={async () => {
                const res = await runSyncFlush();
                onShowToast(
                  res.status === 'local-only'
                    ? `Local offline storage active (${res.remaining} entries saved safely on this PC)`
                    : `Synced ${res.flushed} entries to cloud`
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
                  onShowToast('Cleared pending sync queue');
                }}
                className="px-3 py-1.5 rounded-full border border-[var(--border-subtle)] text-[11.5px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Clear Queue
              </button>
            )}
          </div>

          {snapshots.length > 0 && (
            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5 max-h-36 overflow-y-auto">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Recent Auto-Snapshots
              </div>
              {snapshots.slice(0, 4).map((snap) => (
                <div
                  key={snap.id}
                  className="flex justify-between text-[11px] text-[var(--text-secondary)] tabular-nums"
                >
                  <span className="truncate">{snap.reason}</span>
                  <span className="text-[var(--text-muted)] shrink-0">
                    {snap.invoiceCount} bills · Rs {(snap.totalValuation / 100000).toFixed(2)}L
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Software Version & Auto-Updates Card */}
        <div className="p-4 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-bold text-[var(--text-primary)]">
                Software Version &amp; Auto-Updates
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                v{CURRENT_APP_VERSION} · {getRuntimeLabel()} ·{' '}
                {isTauriDesktop() ? 'Signed Desktop Releases' : 'Live Web OTA'}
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
            <div className="text-[11.5px] text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-3 py-2">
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
                <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--accent-emerald)] transition-all duration-200"
                    style={{ width: `${Math.max(updateProgress?.percent ?? 8, 8)}%` }}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* System Health & Diagnostics */}
        <div className="p-4 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-bold text-[var(--text-primary)]">
                System Health &amp; Diagnostics
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Trial balance, live API schema readiness, and sanitized client error telemetry.
              </div>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                trialBalance.isBalanced && diagErrorCount === 0
                  ? 'bg-[var(--accent-emerald)]/15 text-[var(--accent-emerald)]'
                  : 'bg-[var(--accent-amber)]/20 text-[var(--accent-amber)]'
              }`}
            >
              {trialBalance.isBalanced ? 'Books BALANCED' : 'Check Books'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums">
            <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="text-[var(--text-muted)]">API Mode</div>
              <div className="font-semibold text-[var(--text-primary)]">
                {apiHealth?.mode ?? 'checking...'}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="text-[var(--text-muted)]">DB Schema</div>
              <div className="font-semibold text-[var(--text-primary)]">
                {apiHealth?.schemaReady ? 'Ready' : apiHealth?.ok ? 'Local' : 'Pending'}
                {apiHealth?.dbLatencyMs !== undefined ? ` · ${apiHealth.dbLatencyMs}ms` : ''}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="text-[var(--text-muted)]">Client Errors</div>
              <div className="font-semibold text-[var(--text-primary)]">
                {diagErrorCount} recorded
              </div>
            </div>
            <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="text-[var(--text-muted)]">Journals Verified</div>
              <div className="font-semibold text-[var(--text-primary)]">
                {trialBalance.journalCount} balanced
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={checkingHealth}
              onClick={() => void refetchHealth()}
              className="px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press disabled:opacity-60"
            >
              {checkingHealth ? 'Checking...' : 'Check API Health'}
            </button>
            <button
              type="button"
              onClick={() => {
                const payload = buildSanitizedDiagnosticsBundle({
                  runtime: getRuntimeLabel(),
                  apiHealth: apiHealth ?? null,
                  trialBalance: {
                    isBalanced: trialBalance.isBalanced,
                    journalCount: trialBalance.journalCount,
                    totalDebits: trialBalance.totalDebits,
                    totalCredits: trialBalance.totalCredits,
                    imbalance: trialBalance.imbalance,
                  },
                  booksLockedUntil,
                  counts: {
                    products: products.length,
                    invoices: invoices.length,
                    customers: customers.length,
                    warehouses: warehouses.length,
                  },
                });
                void saveBlobAsFile(
                  new Blob([payload], { type: 'application/json;charset=utf-8' }),
                  `Umair-Autos-Diagnostics-${getKarachiTodayIso()}.json`
                ).then((saved: boolean) => {
                  if (saved) onShowToast('Saved sanitized diagnostics JSON.');
                });
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[11.5px] font-semibold cursor-pointer btn-press"
            >
              <DownloadSimple size={13} />
              <span>Export Diagnostics JSON</span>
            </button>
          </div>
        </div>

        {/* 80mm LAN Thermal Printer (Desktop App) */}
        <div className="p-4 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-2.5">
          <div>
            <div className="text-[13px] font-bold text-[var(--text-primary)]">
              80mm LAN Thermal Printer (Desktop App)
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Private local-network IPv4 only (e.g. 192.168.1.100, port 9100). Used for 1-click direct receipt printing in the Windows app.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label="Thermal printer IP address"
              value={printerIp}
              onChange={(e) => setPrinterIp(e.target.value)}
              placeholder="192.168.1.100"
              className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12px] font-mono w-44"
            />
            <input
              type="number"
              min={1}
              max={65535}
              aria-label="Thermal printer TCP port"
              value={printerPort}
              onChange={(e) => setPrinterPort(e.target.value)}
              placeholder="9100"
              className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12px] font-mono w-24 tabular-nums"
            />
            <button
              type="button"
              onClick={() => {
                const res = saveLanPrinterConfig({ ip: printerIp, port: Number(printerPort) || 9100 });
                if (res.ok) {
                  onShowToast(`Saved LAN printer ${res.config.ip}:${res.config.port}`);
                } else {
                  onShowToast(res.error);
                }
              }}
              className="px-3.5 py-1.5 rounded-full bg-[var(--brand-navy)] text-white text-[11.5px] font-semibold cursor-pointer btn-press"
            >
              Save Printer
            </button>
          </div>
        </div>

        {canEdit && (
        <div className="p-3.5 rounded-xl border border-[var(--accent-coral)]/40 bg-[var(--accent-coral-soft)]/30 space-y-2">
          <div className="text-[12px] font-bold text-[var(--accent-coral)]">
            Danger Zone — Reset to Initial Shop Data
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
                onShowToast('Restored Umair Autos Karachi sample dataset');
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-1.5 rounded-full bg-[var(--accent-coral)] text-white text-[12px] font-semibold cursor-pointer btn-press disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <ArrowCounterClockwise size={14} />
              <span>Reset to Initial Shop Data</span>
            </button>
          </div>
        </div>
        )}
      </section>
    </div>
    </div>
  );
};
