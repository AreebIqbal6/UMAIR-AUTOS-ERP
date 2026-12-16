import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowCounterClockwise,
  CloudCheck,
  Desktop,
  DownloadSimple,
  FolderOpen,
  Package,
  ShieldCheck,
  SlidersHorizontal,
  UploadSimple,
} from '@phosphor-icons/react';
import { canEditRecords, GodamId, OPERATOR_ROLES, OperatorRole, ROLE_LABELS } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { fetchApiHealth } from '../lib/apiClient';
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
    suppliers,
    invoices,
    ledgerEntries,
    expenses,
    shifts,
    openingCash,
    openingBank,
    openingPayable,
    startDate,
    operatorRole,
    deviceName,
    pendingSyncCount,
    lastBackupAt,
    setOperatorRole,
    setDeviceName,
    refreshSyncCount,
    runSyncFlush,
    updateOpeningBalances,
    setOpeningStockForSku,
    restoreFromBackup,
    resetDemoData,
  } = useErpStore();

  const { data: apiHealth } = useQuery({
    queryKey: ['api-health'],
    queryFn: fetchApiHealth,
    staleTime: 30_000,
  });

  const restoreInputRef = useRef<HTMLInputElement>(null);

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
      openingPayable: Number(payable),
      startDate: date,
    });
    onShowToast(res.ok ? res.message : res.error);
  };

  return (
    <div className="space-y-4">
      {!canEdit && (
        <div className="cadra-card px-4 py-2.5 flex items-center gap-2 bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 text-[12px] font-medium text-[var(--text-primary)]">
          <span>
            View-Only Setup — Only ADMIN 1 (Main) can modify opening balances, stock valuation, or restore/reset data.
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
          Configure opening Cash Drawer, Bank Balance, Supplier Payables, and Fiscal Start Date.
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
          </label>
          <label className="block">
            <span className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
              Books Start Date
            </span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={!canEdit}
          className="px-5 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[12.5px] font-semibold cursor-pointer btn-press shadow-xs"
        >
          Save Opening Balances
        </button>

        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
          <div className="inline-flex items-center gap-2 text-[14px] font-bold maxim-bar text-[var(--text-primary)]">
            <ShieldCheck size={16} />
            <span>Operator Role &amp; Registered Terminal Name</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <select
                aria-label="Operator Role"
                disabled={cloudRoleLocked}
                value={operatorRole}
                onChange={(e) => {
                  const next = e.target.value as OperatorRole;
                  setOperatorRole(next);
                  onShowToast(`Active operator role switched to ${ROLE_LABELS[next]}`);
                }}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px] font-medium disabled:opacity-65 disabled:cursor-not-allowed"
              >
                {OPERATOR_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
              {cloudRoleLocked && (
                <div className="text-[10.5px] text-[var(--accent-emerald)] mt-1">
                  Role locked to verified cloud sign-in session
                </div>
              )}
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
                  suppliers,
                  invoices,
                  ledgerEntries,
                  expenses,
                  shifts,
                  openingCash,
                  openingBank,
                  openingPayable,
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

        {canEdit && (
        <button
          type="button"
          onClick={() => {
            resetDemoData();
            onShowToast('Restored Umair Autos Karachi sample dataset');
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full border border-[var(--accent-coral)]/40 text-[var(--accent-coral)] text-[12.5px] font-medium hover:bg-[var(--accent-coral-soft)] cursor-pointer btn-press"
        >
          <ArrowCounterClockwise size={15} />
          <span>Reset to Initial Shop Data</span>
        </button>
        )}
      </section>
    </div>
    </div>
  );
};
