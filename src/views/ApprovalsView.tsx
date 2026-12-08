import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowsLeftRight,
  Check,
  ClockCounterClockwise,
  CurrencyDollar,
  Lock,
  Percent,
  Plus,
  Receipt,
  Tag,
  WarningOctagon,
  X,
} from '@phosphor-icons/react';
import {
  APPROVAL_TYPES,
  ApprovalItem,
  ApprovalType,
  GodamId,
} from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { SlidingTabs } from '../components/SlidingTabs';
import { isEditableTarget } from '../utils/keyboard';

type QueueTab = 'waiting' | 'decided';
type TypeFilter = 'All' | ApprovalType;

export const ApprovalsView: React.FC<{ onShowToast: (msg: string) => void }> = ({
  onShowToast,
}) => {
  const {
    warehouses,
    approvals,
    products,
    customers,
    operatorRole,
    decideApproval,
    undoApprovalDecision,
    createApprovalRequest,
  } = useErpStore();
  const isCashier = operatorRole === 'cashier';

  const [queueTab, setQueueTab] = useState<QueueTab>('waiting');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('All');
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [showNewModal, setShowNewModal] = useState(false);

  // New approval request form
  const [reqType, setReqType] = useState<ApprovalType>('Discount');
  const [reqTitle, setReqTitle] = useState('');
  const [reqAmount, setReqAmount] = useState('');
  const [reqTarget, setReqTarget] = useState(customers[1]?.name ?? 'Plaza Auto Cooling');
  const [reqReason, setReqReason] = useState('');
  const [reqProductId, setReqProductId] = useState(products[0]?.id ?? '');
  const [reqGodam, setReqGodam] = useState<GodamId>(warehouses[0]?.id ?? '1FA');
  const [reqToGodam, setReqToGodam] = useState<GodamId>(
    warehouses[3]?.id ?? warehouses[1]?.id ?? 'GSA'
  );
  const [reqQty, setReqQty] = useState('2');

  const pendingItems = useMemo(() => approvals.filter((a) => a.status === 'pending'), [approvals]);
  const decidedItems = useMemo(() => approvals.filter((a) => a.status !== 'pending'), [approvals]);

  const baseList = queueTab === 'waiting' ? pendingItems : decidedItems;
  const visibleItems = useMemo(
    () => (typeFilter === 'All' ? baseList : baseList.filter((i) => i.type === typeFilter)),
    [baseList, typeFilter]
  );

  const waitingAmount = useMemo(
    () => pendingItems.reduce((sum, i) => sum + i.numericAmount, 0),
    [pendingItems]
  );

  const oldestPending = useMemo(() => {
    if (pendingItems.length === 0) return null;
    return [...pendingItems].sort((a, b) => a.createdDate.localeCompare(b.createdDate))[0];
  }, [pendingItems]);

  const countsByType = useMemo(() => {
    const counts: Record<ApprovalType, number> = {
      'Price Change': 0,
      Discount: 0,
      Expense: 0,
      'Write-off': 0,
      Transfer: 0,
    };
    for (const item of baseList) {
      counts[item.type] += 1;
    }
    return counts;
  }, [baseList]);

  const typeMeta: Record<
    ApprovalType,
    { label: string; badgeCls: string; icon: React.ReactNode }
  > = {
    'Price Change': {
      label: 'Price Change',
      badgeCls: 'bg-[var(--accent-amber)]/15 text-[var(--accent-amber)]',
      icon: <Tag size={12} weight="bold" />,
    },
    Discount: {
      label: 'Discount',
      badgeCls: 'bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)]',
      icon: <Percent size={12} weight="bold" />,
    },
    Expense: {
      label: 'Expense',
      badgeCls: 'bg-[var(--accent-blue-soft)] text-[var(--accent-blue)]',
      icon: <Receipt size={12} weight="bold" />,
    },
    'Write-off': {
      label: 'Write-off',
      badgeCls: 'bg-[var(--accent-amber)]/15 text-[var(--accent-amber)]',
      icon: <WarningOctagon size={12} weight="bold" />,
    },
    Transfer: {
      label: 'Transfer',
      badgeCls: 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]',
      icon: <ArrowsLeftRight size={12} weight="bold" />,
    },
  };

  const handleDecision = useCallback(
    (item: ApprovalItem, decision: 'approved' | 'rejected') => {
      if (isCashier) {
        onShowToast('Cashier view cannot approve or reject requests — Admin required');
        return;
      }
      const res = decideApproval(item.id, decision);
      if (!res.ok) {
        onShowToast(res.error);
        return;
      }
      toast(res.message, {
        action: {
          label: 'Undo',
          onClick: () => {
            const undoRes = undoApprovalDecision(item.id);
            if (undoRes.ok) onShowToast(undoRes.message);
          },
        },
      });
    },
    [decideApproval, undoApprovalDecision, isCashier, onShowToast]
  );

  const clampedFocus =
    visibleItems.length === 0 ? 0 : Math.min(focusedIdx, visibleItems.length - 1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showNewModal) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowNewModal(false);
        }
        return;
      }
      if (isEditableTarget(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
      const lower = e.key.toLowerCase();
      if ((e.key === 'ArrowRight' || lower === 'j') && visibleItems.length > 0) {
        e.preventDefault();
        setFocusedIdx((i) => (i + 1) % visibleItems.length);
      } else if ((e.key === 'ArrowLeft' || lower === 'k') && visibleItems.length > 0) {
        e.preventDefault();
        setFocusedIdx((i) => (i - 1 + visibleItems.length) % visibleItems.length);
      } else if (!isCashier && queueTab === 'waiting' && visibleItems[clampedFocus]) {
        if (lower === 'a') {
          e.preventDefault();
          handleDecision(visibleItems[clampedFocus], 'approved');
        } else if (lower === 'x') {
          e.preventDefault();
          handleDecision(visibleItems[clampedFocus], 'rejected');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showNewModal, visibleItems, clampedFocus, queueTab, isCashier, handleDecision]);

  const handleSubmitRequest = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Math.max(0, Number(reqAmount) || 0);
    const qtyNum = Math.max(1, Number(reqQty) || 1);
    const res = createApprovalRequest({
      type: reqType,
      title: reqTitle.trim(),
      numericAmount: numeric,
      amountLabel:
        reqType === 'Transfer'
          ? `${qtyNum} pcs (${reqGodam} -> ${reqToGodam})`
          : reqType === 'Write-off'
            ? `${qtyNum} pcs (Rs ${numeric.toLocaleString()})`
            : `Rs ${numeric.toLocaleString()}`,
      targetPartyOrGodam:
        reqType === 'Transfer' ? `${reqGodam} -> ${reqToGodam}` : reqTarget.trim() || reqGodam,
      reason: reqReason.trim(),
      requestedBy: 'Mubeen Khan',
      requesterRole: 'Plant Operator',
      productId: reqType === 'Transfer' || reqType === 'Write-off' ? reqProductId : undefined,
      godam: reqType === 'Transfer' || reqType === 'Write-off' ? reqGodam : undefined,
      toGodam: reqType === 'Transfer' ? reqToGodam : undefined,
      qty: reqType === 'Transfer' || reqType === 'Write-off' ? qtyNum : undefined,
      expenseCategory: reqType === 'Expense' ? 'Freight & Cartage' : undefined,
    });
    if (res.ok) {
      onShowToast(res.message);
      setReqTitle('');
      setReqAmount('');
      setReqReason('');
      setShowNewModal(false);
    } else {
      onShowToast(res.error);
    }
  };

  return (
    <div className="space-y-4">
      {isCashier && (
        <div className="cadra-card px-4 py-2.5 flex items-center gap-2 bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 text-[12px] font-medium text-[var(--text-primary)]">
          <Lock size={14} weight="bold" className="text-[var(--accent-amber)]" />
          <span>Cashier View-Only Queue — You can track your requested Price Changes here. Only Admin/Owner can Approve or Reject.</span>
        </div>
      )}

      {/* Header matching Invelo Approvals screen */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="maxim-bar text-[26px] sm:text-[30px] font-bold tracking-[-0.025em] text-[var(--text-primary)] leading-tight">
            Approvals
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
            Cashier price changes, factory expenses, khata discounts, write-offs &amp; transfers waiting on owner sign-off
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SlidingTabs
            variant="segment"
            activeId={queueTab}
            onChange={setQueueTab}
            items={[
              { id: 'waiting', label: 'Waiting on you', badge: pendingItems.length },
              { id: 'decided', label: 'Decided', badge: decidedItems.length },
            ]}
          />
          {!isCashier && (
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-[var(--shadow-pill)]"
            >
              <Plus size={13} weight="bold" />
              <span>Submit Request</span>
            </button>
          )}
        </div>
      </div>

      {/* 3 Invelo Summary KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <article className="cadra-card p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)] flex items-center justify-center shrink-0">
            <ClockCounterClockwise size={18} weight="bold" />
          </div>
          <div>
            <div className="text-[11.5px] font-medium text-[var(--text-muted)]">Waiting on you</div>
            <div className="text-[26px] font-bold text-[var(--text-primary)] tabular-nums leading-tight mt-0.5">
              {pendingItems.length}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              {pendingItems.length === 1 ? '1 open request' : `${pendingItems.length} pending requests`}
            </div>
          </div>
        </article>

        <article className="cadra-card p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-blue-soft)] text-[var(--accent-blue)] flex items-center justify-center shrink-0">
            <CurrencyDollar size={18} weight="bold" />
          </div>
          <div>
            <div className="text-[11.5px] font-medium text-[var(--text-muted)]">Value waiting</div>
            <div className="text-[26px] font-bold text-[var(--text-primary)] tabular-nums leading-tight mt-0.5">
              Rs {waitingAmount.toLocaleString()}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              Combined impact across cash, khata &amp; godams
            </div>
          </div>
        </article>

        <article className="cadra-card p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0">
            <WarningOctagon size={18} weight="bold" />
          </div>
          <div className="min-w-0">
            <div className="text-[11.5px] font-medium text-[var(--text-muted)]">Oldest request</div>
            <div className="text-[20px] font-bold text-[var(--text-primary)] tabular-nums leading-tight mt-0.5 truncate">
              {oldestPending ? oldestPending.requestedAtLabel : 'Queue clear'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
              {oldestPending
                ? `${oldestPending.refCode} · ${oldestPending.title}`
                : 'All factory items signed off'}
            </div>
          </div>
        </article>
      </div>

      {/* Category Filter Pills with Live Counts */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTypeFilter('All')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
            typeFilter === 'All'
              ? 'bg-[var(--bg-active-pill)] text-[var(--text-active-pill)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-subtle)]'
          }`}
        >
          <span>All</span>
          <span className="opacity-75 tabular-nums">({baseList.length})</span>
        </button>

        {APPROVAL_TYPES.map((t) => {
          const meta = typeMeta[t];
          const active = typeFilter === t;
          return (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                active
                  ? 'bg-[var(--bg-active-pill)] text-[var(--text-active-pill)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-subtle)]'
              }`}
            >
              {meta.icon}
              <span>{meta.label}</span>
              <span className="opacity-75 tabular-nums">({countsByType[t]})</span>
            </button>
          );
        })}
      </div>

      {/* Approvals Cards Grid */}
      {visibleItems.length === 0 ? (
        <div className="cadra-card p-10 text-center">
          <div className="text-[15px] font-semibold text-[var(--text-primary)]">
            {queueTab === 'waiting'
              ? 'All pending factory approvals cleared'
              : 'No decided requests match this filter'}
          </div>
          <p className="text-[12.5px] text-[var(--text-muted)] mt-1">
            Switch tabs above or submit a new discount, voucher, write-off, or godam transfer request.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleItems.map((item, idx) => {
            const meta = typeMeta[item.type];
            const isFocused = idx === clampedFocus;
            return (
              <article
                key={item.id}
                onMouseEnter={() => setFocusedIdx(idx)}
                className={`cadra-card p-5 flex flex-col justify-between gap-4 transition-[border-color,box-shadow] ${
                  isFocused ? 'ring-2 ring-[var(--brand-crimson)]' : ''
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold ${meta.badgeCls}`}
                    >
                      {meta.icon}
                      <span>{meta.label}</span>
                    </span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {item.refCode} · {item.requestedAtLabel}
                    </span>
                  </div>

                  <div>
                    <h2 className="text-[14.5px] font-bold text-[var(--text-primary)] leading-snug">
                      {item.title}
                    </h2>
                    <div className="text-[22px] font-bold text-[var(--text-primary)] tabular-nums mt-1">
                      {item.amountLabel}
                    </div>
                    {item.type === 'Price Change' && item.requestedSellPrice != null && (
                      <div className="text-[11.5px] font-semibold text-[var(--accent-amber)] tabular-nums mt-0.5">
                        Sell Rate: Rs {(item.previousSellPrice ?? 0).toLocaleString()} → Rs{' '}
                        {item.requestedSellPrice.toLocaleString()}
                        {!isCashier &&
                          item.requestedCost != null &&
                          item.previousCost != null &&
                          item.requestedCost !== item.previousCost && (
                            <span className="ml-2 text-[var(--text-muted)]">
                              (Cost: Rs {item.previousCost.toLocaleString()} → Rs{' '}
                              {item.requestedCost.toLocaleString()})
                            </span>
                          )}
                      </div>
                    )}
                    <div className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                      Scope: <strong className="text-[var(--text-secondary)]">{item.targetPartyOrGodam}</strong>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] leading-relaxed">
                    {item.reason}
                  </div>
                </div>

                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-full bg-[var(--brand-navy)] text-white text-[10.5px] font-bold flex items-center justify-center shrink-0">
                        {item.requestedBy
                          .split(' ')
                          .map((w) => w[0])
                          .join('')
                          .slice(0, 2)
                          .toUpperCase()}
                      </span>
                      <div className="leading-tight truncate">
                        <div className="font-semibold text-[var(--text-primary)] truncate">
                          {item.requestedBy}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">{item.requesterRole}</div>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[10.5px] font-semibold text-[var(--text-secondary)] truncate max-w-[140px]">
                      {item.targetPartyOrGodam.split('·')[0].trim()}
                    </span>
                  </div>

                  {item.status === 'pending' ? (
                    isCashier ? (
                      <div className="pt-2 border-t border-[var(--border-subtle)] text-center text-[11.5px] font-semibold text-[var(--accent-amber)]">
                        Pending Admin Approval
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
                        <button
                          type="button"
                          onClick={() => handleDecision(item, 'rejected')}
                          className="inline-flex items-center justify-center gap-1.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[12px] font-semibold text-[var(--text-secondary)] hover:text-[var(--brand-crimson)] hover:border-[var(--brand-crimson)] cursor-pointer btn-press"
                        >
                          <X size={13} weight="bold" />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecision(item, 'approved')}
                          className="inline-flex items-center justify-center gap-1.5 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-xs"
                        >
                          <Check size={13} weight="bold" />
                          <span>Approve</span>
                        </button>
                      </div>
                    )
                  ) : (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                          item.status === 'approved'
                            ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                            : 'bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)]'
                        }`}
                      >
                        {item.status === 'approved' ? <Check size={12} weight="bold" /> : <X size={12} weight="bold" />}
                        <span className="capitalize">{item.status}</span>
                        {item.decidedAt && <span className="opacity-80">· {item.decidedAt}</span>}
                      </span>
                      {!isCashier && (
                        <button
                          type="button"
                          onClick={() => {
                            const res = undoApprovalDecision(item.id);
                            if (res.ok) onShowToast(res.message);
                          }}
                          className="text-[11.5px] font-semibold text-[var(--accent-blue)] hover:underline cursor-pointer"
                        >
                          Reopen
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Submit New Approval Request Modal */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px]"
          onClick={() => setShowNewModal(false)}
        >
          <form
            onSubmit={handleSubmitRequest}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cadra-card p-5 space-y-3.5 shadow-[var(--shadow-dock)]"
          >
            <div className="flex items-center justify-between">
              <h2 className="maxim-bar text-[16px] font-bold text-[var(--text-primary)]">
                New Approval Request
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-[12px]">
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Request Type
                </span>
                <select
                  value={reqType}
                  onChange={(e) => setReqType(e.target.value as ApprovalType)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                >
                  {APPROVAL_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Amount Value (Rs)
                </span>
                <input
                  type="number"
                  min={0}
                  required
                  value={reqAmount}
                  onChange={(e) => setReqAmount(e.target.value)}
                  placeholder="e.g. 15000"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] tabular-nums"
                />
              </label>
            </div>

            <label className="block text-[12px]">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Summary Title
              </span>
              <input
                type="text"
                required
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                placeholder="e.g. Emergency generator diesel drum"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
            </label>

            {(reqType === 'Transfer' || reqType === 'Write-off') && (
              <div className="grid grid-cols-3 gap-2 text-[12px]">
                <label className="block col-span-3">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    SKU
                  </span>
                  <select
                    value={reqProductId}
                    onChange={(e) => setReqProductId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.brand} · {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    From Godam
                  </span>
                  <select
                    value={reqGodam}
                    onChange={(e) => setReqGodam(e.target.value as GodamId)}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                  </select>
                </label>
                {reqType === 'Transfer' && (
                  <label className="block">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                      To Warehouse
                    </span>
                    <select
                      value={reqToGodam}
                      onChange={(e) => setReqToGodam(e.target.value as GodamId)}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} · {w.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    Qty (pcs)
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={reqQty}
                    onChange={(e) => setReqQty(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] tabular-nums"
                  />
                </label>
              </div>
            )}

            {(reqType === 'Discount' || reqType === 'Expense') && (
              <label className="block text-[12px]">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Party or Godam Scope
                </span>
                <input
                  type="text"
                  required
                  value={reqTarget}
                  onChange={(e) => setReqTarget(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </label>
            )}

            <label className="block text-[12px]">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Justification Note
              </span>
              <textarea
                rows={2}
                required
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
                placeholder="Reason for owner sign-off..."
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
              >
                Queue for Approval
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
