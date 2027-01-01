import React, { useMemo, useState } from 'react';
import {
  ArrowCounterClockwise,
  Check,
  Desktop,
  Eye,
  EyeSlash,
  Key,
  Lock,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash,
  X,
} from '@phosphor-icons/react';
import {
  canApproveDevices,
  DEFAULT_PROFILE_VISIBILITY,
  OPERATOR_ROLES,
  OperatorRole,
  PROFILE_MODULES,
  ProfileModuleKey,
  ROLE_LABELS,
} from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { SlidingTabs } from '../components/SlidingTabs';

const MODULE_LABELS: Record<ProfileModuleKey, string> = {
  dashboard: 'Home',
  invoices: 'Bills & Invoices',
  stock: 'Stock & Godowns',
  ledgers: 'Ledger & Khata',
  cash: 'Cash Drawer',
  reporting: 'Profit & Reports',
  setup: 'Setup & Backups',
};

export const ApprovalsView: React.FC<{ onShowToast: (msg: string) => void }> = ({
  onShowToast,
}) => {
  const {
    operatorRole,
    registeredDevices,
    currentDeviceId,
    profileVisibility,
    approvals,
    requestNewDeviceAccess,
    decideDeviceAccess,
    deleteDevice,
    decideApproval,
    undoApprovalDecision,
    updateProfileVisibility,
    changeProfilePassword,
  } = useErpStore();

  const isAdmin1 = canApproveDevices(operatorRole);
  const pendingRequests = useMemo(
    () => approvals.filter((a) => a.status === 'pending'),
    [approvals]
  );
  const decidedRequests = useMemo(
    () => approvals.filter((a) => a.status !== 'pending'),
    [approvals]
  );
  const [tab, setTab] = useState<'devices' | 'requests' | 'permissions'>(() =>
    approvals.some((a) => a.status === 'pending') &&
    !registeredDevices.some((d) => d.status === 'pending')
      ? 'requests'
      : 'devices'
  );
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [reqDeviceName, setReqDeviceName] = useState('');
  const [reqBy, setReqBy] = useState('');
  const [reqRole, setReqRole] = useState<OperatorRole>('counter');

  const [pwRole, setPwRole] = useState<OperatorRole>('counter');
  const [pwAdmin1, setPwAdmin1] = useState('');
  const [pwNext, setPwNext] = useState('');
  const [showPwAdmin1, setShowPwAdmin1] = useState(false);
  const [showPwNext, setShowPwNext] = useState(false);

  const pendingDevices = useMemo(
    () => registeredDevices.filter((d) => d.status === 'pending'),
    [registeredDevices]
  );
  const activeDevices = useMemo(
    () => registeredDevices.filter((d) => d.status === 'active'),
    [registeredDevices]
  );
  const revokedDevices = useMemo(
    () => registeredDevices.filter((d) => d.status === 'revoked'),
    [registeredDevices]
  );

  const handleDecision = async (deviceId: string, status: 'active' | 'revoked') => {
    const res = await decideDeviceAccess(deviceId, status);
    onShowToast(res.ok ? res.message : res.error);
  };

  const handleDelete = (deviceId: string) => {
    const res = deleteDevice(deviceId);
    onShowToast(res.ok ? res.message : res.error);
  };

  const handleRequestDevice = (e: React.FormEvent) => {
    e.preventDefault();
    const res = requestNewDeviceAccess({
      deviceName: reqDeviceName,
      requestedRole: reqRole,
      requestedBy: reqBy,
    });
    if (res.ok) {
      onShowToast(res.message);
      setReqDeviceName('');
      setReqBy('');
      setShowRequestForm(false);
    } else {
      onShowToast(res.error);
    }
  };

  const toggleModule = (role: 'counter' | 'accountant', mod: ProfileModuleKey) => {
    const cur = profileVisibility[role] ?? DEFAULT_PROFILE_VISIBILITY[role];
    const res = updateProfileVisibility(role, {
      ...cur,
      modules: { ...cur.modules, [mod]: !cur.modules[mod] },
    });
    if (!res.ok) onShowToast(res.error);
  };

  const toggleProfit = (role: 'counter' | 'accountant') => {
    const cur = profileVisibility[role] ?? DEFAULT_PROFILE_VISIBILITY[role];
    const res = updateProfileVisibility(role, {
      ...cur,
      viewProfitAndCost: !cur.viewProfitAndCost,
    });
    if (!res.ok) onShowToast(res.error);
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await changeProfilePassword(pwRole, pwAdmin1, pwNext);
    onShowToast(res.ok ? res.message : res.error);
    if (res.ok) {
      setPwAdmin1('');
      setPwNext('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="maxim-bar text-[26px] sm:text-[30px] font-bold tracking-[-0.025em] text-[var(--text-primary)] leading-tight">
            Device Approvals &amp; Access
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
            Live active terminals, new device access requests (approved directly from Owner&apos;s window), and profile visibility
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SlidingTabs
            variant="segment"
            activeId={tab}
            onChange={setTab}
            items={[
              { id: 'devices', label: 'Devices', badge: pendingDevices.length },
              { id: 'requests', label: 'Price & Requests', badge: pendingRequests.length },
              { id: 'permissions', label: 'Profile Permissions' },
            ]}
          />
          <button
            type="button"
            onClick={() => setShowRequestForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--brand-navy)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-[var(--shadow-pill)]"
          >
            <Plus size={13} weight="bold" />
            <span>Register Device</span>
          </button>
        </div>
      </div>

      {!isAdmin1 && (
        <div className="cadra-card px-4 py-2.5 flex items-center gap-2 bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 text-[12px] font-medium text-[var(--text-primary)]">
          <Lock size={14} weight="bold" className="text-[var(--accent-amber)]" />
          <span>
            Only <strong>Owner</strong> can approve/revoke devices or edit profile permissions.
          </span>
        </div>
      )}

      {/* 3 Device KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <article className="cadra-card p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] flex items-center justify-center shrink-0">
            <Desktop size={18} weight="bold" />
          </div>
          <div>
            <div className="text-[11.5px] font-medium text-[var(--text-muted)]">Active Systems</div>
            <div className="text-[26px] font-bold text-[var(--text-primary)] tabular-nums leading-tight mt-0.5">
              {activeDevices.length}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Authorized terminals running ERP</div>
          </div>
        </article>

        <article className="cadra-card p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)] flex items-center justify-center shrink-0">
            <ShieldCheck size={18} weight="bold" />
          </div>
          <div>
            <div className="text-[11.5px] font-medium text-[var(--text-muted)]">Pending Approvals</div>
            <div className="text-[26px] font-bold text-[var(--text-primary)] tabular-nums leading-tight mt-0.5">
              {pendingDevices.length + pendingRequests.length}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
              {pendingDevices.length} device{pendingDevices.length === 1 ? '' : 's'} ·{' '}
              {pendingRequests.length} request{pendingRequests.length === 1 ? '' : 's'}
            </div>
          </div>
        </article>

        <article className="cadra-card p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
            <Lock size={18} weight="bold" />
          </div>
          <div>
            <div className="text-[11.5px] font-medium text-[var(--text-muted)]">Revoked Devices</div>
            <div className="text-[26px] font-bold text-[var(--text-primary)] tabular-nums leading-tight mt-0.5">
              {revokedDevices.length}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Blocked from counter &amp; cloud sync</div>
          </div>
        </article>
      </div>

      {showRequestForm && (
        <form onSubmit={handleRequestDevice} className="cadra-card p-5 space-y-3 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[14px] text-[var(--text-primary)]">
              Register New System / Device Request
            </span>
            <button
              type="button"
              onClick={() => setShowRequestForm(false)}
              className="p-1 text-[var(--text-muted)] cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={reqDeviceName}
              onChange={(e) => setReqDeviceName(e.target.value)}
              placeholder="Device Name (e.g. Plaza Counter 2)"
              className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
            />
            <input
              type="text"
              required
              value={reqBy}
              onChange={(e) => setReqBy(e.target.value)}
              placeholder="Operator Name"
              className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
            />
            <select
              value={reqRole}
              onChange={(e) => setReqRole(e.target.value as OperatorRole)}
              className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
            >
              {OPERATOR_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-1.5 rounded-full bg-[var(--brand-crimson)] text-white font-semibold cursor-pointer"
            >
              Submit for Owner Approval
            </button>
          </div>
        </form>
      )}

      {tab === 'requests' ? (
        <div className="space-y-4">
          <section className="cadra-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
                Pending Price &amp; Action Requests ({pendingRequests.length})
              </h2>
              <span className="text-[11px] text-[var(--text-muted)]">
                Synced live every 5s across Counter &amp; Admin
              </span>
            </div>
            {pendingRequests.length === 0 ? (
              <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)] bg-[var(--bg-surface-subtle)] rounded-2xl border border-dashed border-[var(--border-subtle)]">
                No pending price change or expense approval requests.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {pendingRequests.map((req) => (
                  <article
                    key={req.id}
                    className="p-4 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--brand-gold)]/40 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-full bg-[var(--brand-navy)] text-white text-[10px] font-bold font-mono">
                            {req.refCode}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-[var(--accent-amber)]/20 text-[var(--accent-amber)] text-[10px] font-bold">
                            {req.type}
                          </span>
                        </div>
                        <div className="font-bold text-[13.5px] text-[var(--text-primary)] mt-1">
                          {req.title}
                        </div>
                      </div>
                      <span className="text-[12px] font-bold text-[var(--brand-crimson)] tabular-nums shrink-0">
                        {req.amountLabel}
                      </span>
                    </div>
                    <div className="text-[11.5px] text-[var(--text-secondary)] space-y-0.5">
                      <div>
                        Target: <strong className="text-[var(--text-primary)]">{req.targetPartyOrGodam}</strong>
                      </div>
                      <div>Reason: {req.reason}</div>
                      <div className="text-[10.5px] text-[var(--text-muted)]">
                        Requested by <strong>{req.requestedBy}</strong> ({req.requesterRole}) ·{' '}
                        {req.createdDate}
                      </div>
                    </div>
                    {isAdmin1 && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            const res = decideApproval(req.id, 'approved');
                            onShowToast(res.ok ? res.message : res.error);
                          }}
                          className="flex-1 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Check size={13} weight="bold" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const res = decideApproval(req.id, 'rejected');
                            onShowToast(res.ok ? res.message : res.error);
                          }}
                          className="px-4 py-1.5 rounded-full border border-[var(--brand-crimson)]/40 text-[11.5px] font-semibold text-[var(--brand-crimson)] cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          {decidedRequests.length > 0 && (
            <section className="cadra-card p-5 space-y-3">
              <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
                Recent Approval History ({decidedRequests.length})
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="py-2 pr-2">Ref</th>
                      <th className="py-2 px-2">Request</th>
                      <th className="py-2 px-2">Amount</th>
                      <th className="py-2 px-2">Status</th>
                      {isAdmin1 && <th className="py-2 pl-2 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {decidedRequests.map((req) => (
                      <tr key={req.id}>
                        <td className="py-2.5 pr-2 font-mono font-semibold text-[11px] whitespace-nowrap">
                          {req.refCode}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="font-semibold text-[var(--text-primary)]">{req.title}</div>
                          <div className="text-[10.5px] text-[var(--text-muted)]">
                            {req.type} · {req.requestedBy} · {req.decidedAt || req.createdDate}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 tabular-nums whitespace-nowrap font-semibold">
                          {req.amountLabel}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold uppercase ${
                              req.status === 'approved'
                                ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                                : 'bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)]'
                            }`}
                          >
                            {req.status}
                          </span>
                        </td>
                        {isAdmin1 && (
                          <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                const res = undoApprovalDecision(req.id);
                                onShowToast(res.ok ? res.message : res.error);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <ArrowCounterClockwise size={12} weight="bold" />
                              <span>Undo</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      ) : tab === 'devices' ? (
        <div className="space-y-4">

          {pendingDevices.length > 0 && (
            <section className="cadra-card p-5 space-y-3">
              <h2 className="text-[14px] font-bold text-[var(--brand-crimson)]">
                Pending Device Requests ({pendingDevices.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {pendingDevices.map((dev) => (
                  <article
                    key={dev.id}
                    className="p-4 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--brand-crimson)]/30 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-[13.5px] text-[var(--text-primary)]">
                          {dev.deviceName}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {dev.browserInfo} · {dev.fingerprint}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)] text-[10px] font-bold uppercase">
                        Pending
                      </span>
                    </div>
                    <div className="text-[11.5px] text-[var(--text-secondary)]">
                      Requested by <strong>{dev.requestedBy}</strong> ({ROLE_LABELS[dev.requestedRole]})
                    </div>
                    {isAdmin1 && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleDecision(dev.id, 'active')}
                          className="flex-1 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Check size={13} weight="bold" /> Approve Device
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDecision(dev.id, 'revoked')}
                          className="px-3.5 py-1.5 rounded-full border border-[var(--border-strong)] text-[11.5px] font-semibold text-[var(--brand-crimson)] cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}

          <section className="cadra-card p-5 space-y-3">
            <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
              Active &amp; Registered Devices ({registeredDevices.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-2">System / Device</th>
                    <th className="py-2">Profile</th>
                    <th className="py-2">Operator</th>
                    <th className="py-2">Last Seen</th>
                    <th className="py-2">Status</th>
                    {isAdmin1 && <th className="py-2 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {registeredDevices.map((dev) => {
                    const isCurrent = dev.id === currentDeviceId;
                    return (
                      <tr key={dev.id}>
                        <td className="py-2.5">
                          <div className="font-semibold text-[var(--text-primary)]">
                            {dev.deviceName}
                            {isCurrent && (
                              <span className="ml-2 px-1.5 py-0.2 rounded-full bg-[var(--accent-blue-soft)] text-[var(--accent-blue)] text-[9.5px] font-bold">
                                This Device
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)] font-mono">
                            {dev.browserInfo} · {dev.fingerprint}
                          </div>
                        </td>
                        <td className="py-2.5 font-medium">{ROLE_LABELS[dev.requestedRole]}</td>
                        <td className="py-2.5 text-[var(--text-secondary)]">{dev.requestedBy}</td>
                        <td className="py-2.5 text-[var(--text-muted)] tabular-nums">
                          {dev.lastSeenAt.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold uppercase ${
                              dev.status === 'active'
                                ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                                : dev.status === 'pending'
                                  ? 'bg-[var(--accent-amber)]/20 text-[var(--accent-amber)]'
                                  : 'bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)]'
                            }`}
                          >
                            {dev.status}
                          </span>
                        </td>
                        {isAdmin1 && (
                          <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                            {dev.status !== 'active' ? (
                              <button
                                type="button"
                                onClick={() => void handleDecision(dev.id, 'active')}
                                className="px-3 py-1 rounded-full bg-[var(--accent-emerald)] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Approve
                              </button>
                            ) : (
                              !isCurrent && (
                                <button
                                  type="button"
                                  onClick={() => void handleDecision(dev.id, 'revoked')}
                                  className="px-3 py-1 rounded-full border border-[var(--brand-crimson)]/40 text-[var(--brand-crimson)] text-[11px] font-semibold cursor-pointer"
                                >
                                  Revoke
                                </button>
                              )
                            )}
                            {!isCurrent && (
                              <button
                                type="button"
                                onClick={() => handleDelete(dev.id)}
                                title="Delete device permanently"
                                aria-label={`Delete ${dev.deviceName}`}
                                className="p-1.5 rounded-full border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--brand-crimson)] hover:border-[var(--brand-crimson)]/40 cursor-pointer align-middle"
                              >
                                <Trash size={13} />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {(['counter', 'accountant'] as const).map((targetRole) => {
            const cfg = profileVisibility[targetRole] ?? DEFAULT_PROFILE_VISIBILITY[targetRole];
            return (
              <section key={targetRole} className="lg:col-span-6 cadra-card p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                  <div className="inline-flex items-center gap-2 font-bold text-[14px] text-[var(--text-primary)]">
                    <SlidersHorizontal size={15} className="text-[var(--brand-navy)]" />
                    <span>{ROLE_LABELS[targetRole]} Visibility</span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-subtle)] text-[10.5px] font-semibold text-[var(--text-muted)]">
                    No Edit / No Device Approval
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px]">
                  {PROFILE_MODULES.map((mod) => (
                    <label
                      key={mod}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] cursor-pointer"
                    >
                      <span className="font-medium text-[var(--text-primary)]">
                        {MODULE_LABELS[mod]}
                      </span>
                      <input
                        type="checkbox"
                        disabled={!isAdmin1}
                        checked={cfg.modules[mod]}
                        onChange={() => toggleModule(targetRole, mod)}
                        className="w-4 h-4 accent-[var(--brand-crimson)]"
                      />
                    </label>
                  ))}
                  <label className="sm:col-span-2 flex items-center justify-between p-2.5 rounded-xl bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 cursor-pointer">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Allow Viewing Cost &amp; Net Profit Figures
                    </span>
                    <input
                      type="checkbox"
                      disabled={!isAdmin1}
                      checked={cfg.viewProfitAndCost}
                      onChange={() => toggleProfit(targetRole)}
                      className="w-4 h-4 accent-[var(--brand-crimson)]"
                    />
                  </label>
                </div>
              </section>
            );
          })}

          {isAdmin1 && (
            <form
              onSubmit={handlePasswordChange}
              className="lg:col-span-12 cadra-card p-5 space-y-3 text-[12px]"
            >
              <div className="inline-flex items-center gap-2 font-bold text-[14px] text-[var(--text-primary)]">
                <Key size={15} className="text-[var(--brand-crimson)]" />
                <span>Update Profile Login Passwords (Owner Only)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <select
                  value={pwRole}
                  onChange={(e) => setPwRole(e.target.value as OperatorRole)}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                >
                  {OPERATOR_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
                <div className="relative">
                  <input
                    type={showPwAdmin1 ? 'text' : 'password'}
                    required
                    value={pwAdmin1}
                    onChange={(e) => setPwAdmin1(e.target.value)}
                    placeholder="Current Owner Password"
                    className="w-full px-3 py-2 pr-9 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwAdmin1((v) => !v)}
                    aria-label={showPwAdmin1 ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showPwAdmin1 ? <EyeSlash size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPwNext ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={pwNext}
                    onChange={(e) => setPwNext(e.target.value)}
                    placeholder="New Password (min 6 chars)"
                    className="w-full px-3 py-2 pr-9 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwNext((v) => !v)}
                    aria-label={showPwNext ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showPwNext ? <EyeSlash size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-full bg-[var(--brand-crimson)] text-white font-semibold cursor-pointer btn-press"
                >
                  Save New Password
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
};
