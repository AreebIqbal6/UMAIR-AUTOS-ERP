import React, { useState } from 'react';
import {
  ArrowsClockwise,
  Desktop,
  DownloadSimple,
  Plus,
  Trash,
  Warning,
} from '@phosphor-icons/react';
import {
  BANK_ACCOUNT_TYPES,
  BankAccountType,
  OperatorRole,
  RECEIPT_FORMATS,
  ReceiptFormat,
  ROLE_LABELS,
} from '../../schemas/erpSchemas';
import { useErpStore } from '../../store/useErpStore';
import { downloadFullErpJsonBackup } from '../../utils/autoBackup';
import { formatPkr } from '../../utils/format';
import {
  type AvailableAppUpdate,
  checkForAppUpdate,
  getRuntimeLabel,
  isTauriDesktop,
  type UpdateDownloadProgress,
} from '../../utils/updater';
import { CURRENT_APP_VERSION } from '../../utils/versionEnforcer';

interface AdminSettingsViewProps {
  onShowToast: (msg: string) => void;
}

export const AdminSettingsView: React.FC<AdminSettingsViewProps> = ({ onShowToast }) => {
  const state = useErpStore();
  const {
    shopSettings,
    bankAccounts,
    registeredDevices,
    currentDeviceId,
    openingCash,
    openingBank,
    openingPayable,
    startDate,
    updateShopSettings,
    upsertBankAccount,
    deleteBankAccount,
    changeProfilePassword,
    decideDeviceAccess,
    deleteDevice,
    updateOpeningBalances,
    resetDemoData,
  } = state;

  // Shop Profile state
  const [profile, setProfile] = useState(shopSettings);

  // Bank Account form
  const [baName, setBaName] = useState('');
  const [baBank, setBaBank] = useState('');
  const [baNo, setBaNo] = useState('');
  const [baType, setBaType] = useState<BankAccountType>('Bank Transfer');
  const [baOpening, setBaOpening] = useState('0');

  // Password form
  const [pwRole, setPwRole] = useState<OperatorRole>('counter');
  const [adminPw, setAdminPw] = useState('');
  const [newPw, setNewPw] = useState('');

  // Opening Balances form
  const [opCash, setOpCash] = useState(String(openingCash));
  const [opBank, setOpBank] = useState(String(openingBank));
  const [opPay, setOpPay] = useState(String(openingPayable));
  const [opDate, setOpDate] = useState(startDate);

  // Danger Zone Reset confirm
  const [resetPhrase, setResetPhrase] = useState('');

  // Software Updates state
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<AvailableAppUpdate | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateDownloadProgress | null>(null);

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
        setUpdateStatus(
          `New version v${res.update.availableVersion} is ready to install.`
        );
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
        err instanceof Error
          ? `Update failed: ${err.message}`
          : 'Update failed. Please retry.'
      );
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateShopSettings(profile);
    onShowToast(res.ok ? res.message : res.error);
  };

  const handleAddBank = (e: React.FormEvent) => {
    e.preventDefault();
    const res = upsertBankAccount({
      name: baName,
      bankName: baBank || baType,
      accountNo: baNo,
      type: baType,
      openingBalance: Math.max(0, Math.round(Number(baOpening) || 0)),
      isActive: true,
    });
    if (!res.ok) {
      onShowToast(res.error);
      return;
    }
    onShowToast(res.message);
    setBaName('');
    setBaBank('');
    setBaNo('');
    setBaOpening('0');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await changeProfilePassword(pwRole, adminPw, newPw);
    onShowToast(res.ok ? res.message : res.error);
    if (res.ok) {
      setAdminPw('');
      setNewPw('');
    }
  };

  const handleOpeningSave = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateOpeningBalances({
      openingCash: Math.max(0, Math.round(Number(opCash) || 0)),
      openingBank: Math.max(0, Math.round(Number(opBank) || 0)),
      openingPayable: Math.max(0, Math.round(Number(opPay) || 0)),
      startDate: opDate,
    });
    onShowToast(res.ok ? res.message : res.error);
  };

  const handleBackup = () => {
    downloadFullErpJsonBackup({
      warehouses: state.warehouses,
      brands: state.brands,
      products: state.products,
      customers: state.customers,
      suppliers: state.suppliers,
      invoices: state.invoices,
      ledgerEntries: state.ledgerEntries,
      expenses: state.expenses,
      shifts: state.shifts,
      receivingBatches: state.receivingBatches,
      openingCash: state.openingCash,
      openingBank: state.openingBank,
      openingPayable: state.openingPayable,
      startDate: state.startDate,
    });
    onShowToast('Downloaded full JSON backup.');
  };

  return (
    <div className="space-y-5">
      {/* 1. Shop Profile & Receipt Defaults */}
      <form onSubmit={handleSaveProfile} className="cadra-card p-5 space-y-4">
        <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
          Shop Profile &amp; Receipt Format
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--text-secondary)]">
            Shop Name
            <input
              required
              value={profile.shopName}
              onChange={(e) => setProfile({ ...profile, shopName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)]"
            />
          </label>
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--text-secondary)]">
            Tagline
            <input
              value={profile.tagline}
              onChange={(e) => setProfile({ ...profile, tagline: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)]"
            />
          </label>
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--text-secondary)]">
            Primary Phone (+92)
            <input
              required
              value={profile.phone}
              onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)]"
            />
          </label>
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--text-secondary)] sm:col-span-2">
            Address
            <input
              required
              value={profile.address}
              onChange={(e) => setProfile({ ...profile, address: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)]"
            />
          </label>
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--text-secondary)]">
            Secondary Phone
            <input
              value={profile.secondaryPhone}
              onChange={(e) => setProfile({ ...profile, secondaryPhone: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)]"
            />
          </label>
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--text-secondary)]">
            NTN
            <input
              value={profile.ntn}
              onChange={(e) => setProfile({ ...profile, ntn: e.target.value })}
              placeholder="Optional"
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)]"
            />
          </label>
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--text-secondary)]">
            STRN
            <input
              value={profile.strn}
              onChange={(e) => setProfile({ ...profile, strn: e.target.value })}
              placeholder="Optional"
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)]"
            />
          </label>
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--text-secondary)]">
            Invoice Prefix
            <input
              value={profile.invoicePrefix}
              onChange={(e) => setProfile({ ...profile, invoicePrefix: e.target.value.toUpperCase() })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-mono font-normal text-[var(--text-primary)]"
            />
          </label>
          <label className="space-y-1 text-[11.5px] font-semibold text-[var(--text-secondary)]">
            Default Receipt Format
            <select
              value={profile.receiptFormat}
              onChange={(e) =>
                setProfile({ ...profile, receiptFormat: e.target.value as ReceiptFormat })
              }
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)]"
            >
              {RECEIPT_FORMATS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="px-5 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12.5px] font-semibold cursor-pointer btn-press"
          >
            Save Shop Profile
          </button>
        </div>
      </form>

      {/* 2. Bank & Wallet Accounts */}
      <div className="cadra-card p-5 space-y-4">
        <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
          Bank &amp; Mobile Wallet Accounts
        </h2>
        <div className="space-y-2">
          {bankAccounts.map((acc) => (
            <div
              key={acc.id}
              className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]"
            >
              <div>
                <span className="font-bold">{acc.name}</span> ·{' '}
                <span className="text-[var(--text-muted)]">{acc.type}</span> ·{' '}
                <span className="font-mono text-[11.5px]">{acc.accountNo}</span>
              </div>
              <div className="flex items-center gap-3 tabular-nums">
                <span className="text-[var(--text-muted)]">
                  Opening: <strong>{formatPkr(acc.openingBalance)}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const res = deleteBankAccount(acc.id);
                    onShowToast(res.ok ? res.message : res.error);
                  }}
                  aria-label={`Delete ${acc.name}`}
                  className="p-1.5 rounded-lg text-[var(--accent-coral)] hover:bg-[var(--accent-coral-soft)] cursor-pointer"
                >
                  <Trash size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddBank} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end">
          <input required value={baName} onChange={(e) => setBaName(e.target.value)} placeholder="Label (e.g. HBL Main)" className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]" />
          <input value={baBank} onChange={(e) => setBaBank(e.target.value)} placeholder="Bank / Provider" className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]" />
          <input required value={baNo} onChange={(e) => setBaNo(e.target.value)} placeholder="Account / Wallet #" className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]" />
          <select value={baType} onChange={(e) => setBaType(e.target.value as BankAccountType)} className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px]">
            {BANK_ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <input type="number" min={0} value={baOpening} onChange={(e) => setBaOpening(e.target.value)} placeholder="Opening Rs" className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px] tabular-nums" />
          <button type="submit" className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl bg-[var(--brand-navy)] text-white text-[12.5px] font-semibold cursor-pointer">
            <Plus size={14} weight="bold" />
            <span>Add</span>
          </button>
        </form>
      </div>

      {/* 3. Device Management (populated PROFILE column & clean icon spacing) */}
      <div className="cadra-card p-5 space-y-3">
        <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
          Device Management
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-2 pr-3">Device</th>
                <th className="py-2 px-3">Profile</th>
                <th className="py-2 px-3">Operator</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {registeredDevices.map((d) => (
                <tr key={d.id}>
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-2.5">
                      <Desktop size={16} className="shrink-0 text-[var(--text-muted)]" />
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text-primary)]">{d.deviceName}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{d.browserInfo}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-medium whitespace-nowrap">
                    {ROLE_LABELS[d.requestedRole]}
                  </td>
                  <td className="py-2.5 px-3">{d.requestedBy}</td>
                  <td className="py-2.5 px-3 uppercase text-[10.5px] font-bold">
                    <span
                      className={
                        d.status === 'active'
                          ? 'text-[var(--accent-emerald)]'
                          : d.status === 'pending'
                            ? 'text-[var(--accent-amber)]'
                            : 'text-[var(--accent-coral)]'
                      }
                    >
                      {d.status}
                    </span>
                  </td>
                  <td className="py-2.5 pl-3 text-right space-x-2 whitespace-nowrap">
                    {d.status === 'pending' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await decideDeviceAccess(d.id, 'active');
                          onShowToast(res.ok ? res.message : res.error);
                        }}
                        className="px-2.5 py-1 rounded-full bg-[var(--accent-emerald)] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Approve
                      </button>
                    )}
                    {d.id !== currentDeviceId && (
                      <button
                        type="button"
                        onClick={() => {
                          const res = deleteDevice(d.id);
                          onShowToast(res.ok ? res.message : res.error);
                        }}
                        className="px-2.5 py-1 rounded-full bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] text-[11px] font-semibold cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Software Version & Auto-Updates */}
      <div className="cadra-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
              Software Version &amp; Auto-Updates
            </h2>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              Every update keeps all bills, khata balances, stock counts, and settings completely safe.
            </p>
          </div>
          <button
            type="button"
            disabled={checkingUpdate || installingUpdate}
            onClick={() => void handleCheckUpdates()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12.5px] font-semibold cursor-pointer btn-press disabled:opacity-60"
          >
            <ArrowsClockwise
              size={14}
              weight="bold"
              className={checkingUpdate ? 'animate-spin' : ''}
            />
            <span>{checkingUpdate ? 'Checking...' : 'Check for Updates'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px]">
          <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
            <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
              Installed Version
            </div>
            <div className="font-mono font-bold text-[15px] text-[var(--text-primary)] mt-0.5">
              v{CURRENT_APP_VERSION}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
            <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
              Runtime Mode
            </div>
            <div className="font-semibold text-[var(--text-primary)] mt-0.5">
              {getRuntimeLabel()}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
            <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
              Update Channel
            </div>
            <div className="font-semibold text-[var(--text-primary)] mt-0.5">
              {isTauriDesktop() ? 'Signed Desktop Releases' : 'Live Web OTA'}
            </div>
          </div>
        </div>

        {updateStatus && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)]">
            {updateStatus}
          </div>
        )}

        {pendingUpdate && (
          <div className="p-4 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--brand-navy)]/30 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-[13.5px] text-[var(--text-primary)]">
                v{pendingUpdate.update.currentVersion} → v{pendingUpdate.update.availableVersion}
              </div>
              <button
                type="button"
                disabled={installingUpdate}
                onClick={() => void handleInstallUpdate()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent-emerald)] text-white text-[12.5px] font-semibold cursor-pointer btn-press disabled:opacity-60"
              >
                <DownloadSimple size={14} weight="bold" />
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
              <div className="text-[12px] text-[var(--text-secondary)] whitespace-pre-wrap">
                {pendingUpdate.update.releaseNotes}
              </div>
            )}
            {installingUpdate && (
              <div className="h-2 w-full rounded-full bg-[var(--bg-surface)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent-emerald)] transition-all duration-200"
                  style={{ width: `${Math.max(updateProgress?.percent ?? 8, 8)}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. Staff Passwords & Opening Balances */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleChangePassword} className="cadra-card p-5 space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
            Staff Passwords
          </h2>
          <select
            aria-label="Select role password to update"
            value={pwRole}
            onChange={(e) => setPwRole(e.target.value as OperatorRole)}
            className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
          >
            <option value="counter">Counter / Cashier</option>
            <option value="accountant">Accountant</option>
            <option value="admin">Owner / Admin</option>
          </select>
          <input
            type="password"
            required
            value={adminPw}
            onChange={(e) => setAdminPw(e.target.value)}
            placeholder="Current Owner password"
            className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
          />
          <input
            type="password"
            required
            minLength={6}
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
            placeholder="New password (min 6 chars)"
            className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px]"
          />
          <button type="submit" className="px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12.5px] font-semibold cursor-pointer">
            Update Password
          </button>
        </form>

        <form onSubmit={handleOpeningSave} className="cadra-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
              Opening Balances &amp; Backup
            </h2>
            <button
              type="button"
              onClick={handleBackup}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] font-semibold cursor-pointer"
            >
              <DownloadSimple size={14} />
              <span>Export JSON</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1 text-[11px] font-semibold text-[var(--text-secondary)]">
              Opening Cash (Rs)
              <input type="number" min={0} value={opCash} onChange={(e) => setOpCash(e.target.value)} className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)] tabular-nums" />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-[var(--text-secondary)]">
              Opening Bank (Rs)
              <input type="number" min={0} value={opBank} onChange={(e) => setOpBank(e.target.value)} className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)] tabular-nums" />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-[var(--text-secondary)]">
              Opening Payable (Rs)
              <input type="number" min={0} value={opPay} onChange={(e) => setOpPay(e.target.value)} className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)] tabular-nums" />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-[var(--text-secondary)]">
              Start Date
              <input type="date" value={opDate} onChange={(e) => setOpDate(e.target.value)} className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-primary)] tabular-nums" />
            </label>
          </div>
          <button type="submit" className="px-4 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12.5px] font-semibold cursor-pointer">
            Save Opening Balances
          </button>
        </form>
      </div>

      {/* 5. Danger Zone — Type RESET to confirm */}
      <div className="cadra-card p-5 border border-[var(--accent-coral)]/40 bg-[var(--accent-coral-soft)]/35 space-y-3">
        <div className="flex items-center gap-2 text-[var(--accent-coral)] font-bold text-[14.5px]">
          <Warning size={18} weight="fill" />
          <span>Danger Zone — Reset to Initial Shop Data</span>
        </div>
        <p className="text-[12px] text-[var(--text-secondary)]">
          This replaces local bills, ledgers, expenses, and stock changes with initial Karachi shop data. Type <strong>RESET</strong> below to enable the button.
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            aria-label="Type RESET to confirm"
            value={resetPhrase}
            onChange={(e) => setResetPhrase(e.target.value)}
            placeholder="Type RESET to unlock"
            className="px-3.5 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent-coral)]/40 text-[13px] font-mono w-56"
          />
          <button
            type="button"
            disabled={resetPhrase !== 'RESET'}
            onClick={() => {
              resetDemoData();
              setResetPhrase('');
              onShowToast('Shop data reset to initial baseline.');
            }}
            className="px-4 py-2 rounded-full bg-[var(--accent-coral)] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            Reset to Initial Shop Data
          </button>
        </div>
      </div>
    </div>
  );
};
