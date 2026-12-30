import React, { useMemo, useState } from 'react';
import { ArrowCounterClockwise, Check, X } from '@phosphor-icons/react';
import { useErpStore } from '../../store/useErpStore';
import { ROLE_LABELS } from '../../schemas/erpSchemas';
import { formatKarachiDateTime } from '../../utils/date';
import { pluralize } from '../../utils/format';

interface AdminAuditViewProps {
  onShowToast: (msg: string) => void;
}

export const AdminAuditView: React.FC<AdminAuditViewProps> = ({ onShowToast }) => {
  const { approvals, auditLogs, decideApproval, undoApprovalDecision } = useErpStore();
  const [filterAction, setFilterAction] = useState('ALL');

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const decidedApprovals = approvals.filter((a) => a.status !== 'pending');

  const filteredLogs = useMemo(
    () =>
      auditLogs.filter((log) => filterAction === 'ALL' || log.action === filterAction),
    [auditLogs, filterAction]
  );

  return (
    <div className="space-y-5">
      {/* Approvals Queue */}
      <div className="cadra-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
            Pending Approvals ({pluralize(pendingApprovals.length, 'request')})
          </h2>
        </div>

        {pendingApprovals.length === 0 ? (
          <div className="py-6 text-center text-[12.5px] text-[var(--text-muted)]">
            No pending approvals right now.
          </div>
        ) : (
          <div className="space-y-2.5">
            {pendingApprovals.map((a) => (
              <div
                key={a.id}
                className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11.5px] font-bold">{a.refCode}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--brand-gold-soft)] text-[var(--brand-crimson)]">
                      {a.type}
                    </span>
                  </div>
                  <div className="text-[13px] font-semibold mt-0.5">{a.title}</div>
                  <div className="text-[11.5px] text-[var(--text-muted)]">
                    {a.amountLabel} · {a.requestedBy} · {a.reason}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const res = decideApproval(a.id, 'approved');
                      onShowToast(res.ok ? res.message : res.error);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white text-[12px] font-semibold cursor-pointer"
                  >
                    <Check size={13} weight="bold" />
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = decideApproval(a.id, 'rejected');
                      onShowToast(res.ok ? res.message : res.error);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--accent-coral)] text-white text-[12px] font-semibold cursor-pointer"
                  >
                    <X size={13} weight="bold" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {decidedApprovals.length > 0 && (
          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
            <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Recent Decisions
            </h3>
            {decidedApprovals.slice(0, 8).map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 text-[12px]">
                <span className="truncate">
                  <strong className="font-mono">{a.refCode}</strong> · {a.title} ({a.status})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const res = undoApprovalDecision(a.id);
                    onShowToast(res.ok ? res.message : res.error);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                >
                  <ArrowCounterClockwise size={12} />
                  <span>Undo</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Immutable Audit Log (Asia/Karachi) */}
      <div className="cadra-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
            Audit Log ({pluralize(filteredLogs.length, 'event')})
          </h2>
          <select
            aria-label="Filter audit events"
            value={filterAction}
            onChange={(e) => setFilterAction(e.target.value)}
            className="px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px]"
          >
            <option value="ALL">All Actions</option>
            {['create', 'edit', 'post', 'void', 'return', 'transfer', 'payment', 'settings', 'approve', 'reject', 'delete'].map(
              (act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              )
            )}
          </select>
        </div>

        <div className="overflow-x-auto max-h-[60vh] overflow-y-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-2 pr-2">ID</th>
                <th className="py-2 px-2">Time (PKT)</th>
                <th className="py-2 px-2">User / Role</th>
                <th className="py-2 px-2">Action</th>
                <th className="py-2 px-2">Ref</th>
                <th className="py-2 pl-2">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
              {filteredLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2 pr-2 font-mono text-[11px] font-semibold whitespace-nowrap">
                    {log.id}
                  </td>
                  <td className="py-2 px-2 whitespace-nowrap text-[var(--text-muted)]">
                    {formatKarachiDateTime(log.createdAt)}
                  </td>
                  <td className="py-2 px-2 whitespace-nowrap">
                    <span className="font-semibold">{log.actorName}</span>{' '}
                    <span className="text-[10.5px] text-[var(--text-muted)]">
                      ({ROLE_LABELS[log.actorRole]})
                    </span>
                  </td>
                  <td className="py-2 px-2 uppercase text-[10.5px] font-bold">{log.action}</td>
                  <td className="py-2 px-2 font-mono text-[11px]">{log.entityId}</td>
                  <td className="py-2 pl-2">{log.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
