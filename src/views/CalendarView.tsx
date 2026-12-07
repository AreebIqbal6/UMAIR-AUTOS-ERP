import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Bell,
  CalendarBlank,
  CaretLeft,
  CaretRight,
  CheckCircle,
  Package,
  Plus,
  WhatsappLogo,
  X,
} from '@phosphor-icons/react';
import { SCHEDULE_CATEGORIES, ScheduleCategory, ScheduleEvent } from '../schemas/erpSchemas';
import { useErpStore } from '../store/useErpStore';
import { SlidingTabs } from '../components/SlidingTabs';
import { buildWhatsAppUrl } from '../utils/whatsapp';
import { isEditableTarget } from '../utils/keyboard';
import { MainNavId } from '../components/TopNav';
import { addDaysToIso, getKarachiTodayIso } from '../utils/date';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const CATEGORY_META: Record<
  ScheduleCategory,
  { label: string; dot: string; pill: string }
> = {
  invoice_due: {
    label: 'Invoices due',
    dot: 'bg-[var(--brand-crimson)]',
    pill: 'bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)]',
  },
  inbound_batch: {
    label: 'Inbound batches',
    dot: 'bg-[var(--accent-blue)]',
    pill: 'bg-[var(--accent-blue-soft)] text-[var(--accent-blue)]',
  },
  collection: {
    label: 'Collections',
    dot: 'bg-[var(--accent-emerald)]',
    pill: 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]',
  },
  tax_audit: {
    label: 'Tax & Stock-take',
    dot: 'bg-[var(--accent-amber)]',
    pill: 'bg-[var(--accent-amber)]/15 text-[var(--accent-amber)]',
  },
};

function buildMonthCells(year: number, monthIndex0: number) {
  const firstDay = new Date(Date.UTC(year, monthIndex0, 1));
  const daysInMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  const prevMonthDays = new Date(Date.UTC(year, monthIndex0, 0)).getUTCDate();
  // Monday-first index (0 = Mon ... 6 = Sun)
  const leading = (firstDay.getUTCDay() + 6) % 7;

  const cells: { iso: string; day: number; inMonth: boolean }[] = [];
  for (let i = leading - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(Date.UTC(year, monthIndex0 - 1, d));
    cells.push({ iso: prevDate.toISOString().slice(0, 10), day: d, inMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(Date.UTC(year, monthIndex0, d));
    cells.push({ iso: dt.toISOString().slice(0, 10), day: d, inMonth: true });
  }
  const trailing = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= trailing; d++) {
    const dt = new Date(Date.UTC(year, monthIndex0 + 1, d));
    cells.push({ iso: dt.toISOString().slice(0, 10), day: d, inMonth: false });
  }
  return cells;
}

export const CalendarView: React.FC<{
  onNavigate: (nav: MainNavId) => void;
  onShowToast: (msg: string) => void;
}> = ({ onNavigate, onShowToast }) => {
  const {
    scheduleEvents,
    inboundOrders,
    customers,
    receiveInboundOrder,
    toggleScheduleEventDone,
    bumpCalendarReminder,
    addScheduleEvent,
  } = useErpStore();

  const todayIso = useMemo(() => getKarachiTodayIso(), []);
  const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month');
  const [catFilter, setCatFilter] = useState<'all' | ScheduleCategory>('all');
  const [cursorYear, setCursorYear] = useState(() => Number(todayIso.slice(0, 4)));
  const [cursorMonth0, setCursorMonth0] = useState(() => Number(todayIso.slice(5, 7)) - 1);
  const [selectedIso, setSelectedIso] = useState(() => todayIso);
  const [showAddModal, setShowAddModal] = useState(false);

  const [evtDate, setEvtDate] = useState(() => addDaysToIso(todayIso, 4));
  const [evtTitle, setEvtTitle] = useState('');
  const [evtCategory, setEvtCategory] = useState<ScheduleCategory>('invoice_due');
  const [evtParty, setEvtParty] = useState('Plaza Auto Cooling');
  const [evtAmount, setEvtAmount] = useState('0');

  const mergedEvents = useMemo<ScheduleEvent[]>(() => {
    const byId = new Set(scheduleEvents.map((e) => e.refId).filter(Boolean));
    const liveInbounds: ScheduleEvent[] = inboundOrders
      .filter((o) => !byId.has(o.id))
      .map((o) => ({
        id: `inb-${o.id}`,
        date: o.etaDate,
        title: `${o.id}: ${o.productLabel}`,
        category: 'inbound_batch',
        partyOrGodam: o.targetGodam,
        amount: o.qty * o.unitCost,
        status: o.status === 'Received' ? 'done' : 'open',
        refId: o.id,
        reminderCount: 0,
      }));
    return [...scheduleEvents, ...liveInbounds].sort((a, b) => a.date.localeCompare(b.date));
  }, [scheduleEvents, inboundOrders]);

  const filteredEvents = useMemo(
    () => (catFilter === 'all' ? mergedEvents : mergedEvents.filter((e) => e.category === catFilter)),
    [mergedEvents, catFilter]
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, ScheduleEvent[]>();
    for (const evt of filteredEvents) {
      const list = map.get(evt.date) ?? [];
      list.push(evt);
      map.set(evt.date, list);
    }
    return map;
  }, [filteredEvents]);

  const cells = useMemo(() => buildMonthCells(cursorYear, cursorMonth0), [cursorYear, cursorMonth0]);

  const monthLabel = useMemo(() => {
    const dt = new Date(Date.UTC(cursorYear, cursorMonth0, 1));
    return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }, [cursorYear, cursorMonth0]);

  const selectedDateLabel = useMemo(() => {
    const dt = new Date(`${selectedIso}T00:00:00Z`);
    return dt.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    });
  }, [selectedIso]);

  const selectedDayEvents = eventsByDate.get(selectedIso) ?? [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showAddModal) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowAddModal(false);
        }
        return;
      }
      if (isEditableTarget(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;

      const stepMap: Record<string, number> = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -7,
        ArrowDown: 7,
      };
      if (stepMap[e.key] !== undefined && viewMode === 'month') {
        e.preventDefault();
        const curMs = Date.parse(`${selectedIso}T00:00:00Z`);
        if (Number.isFinite(curMs)) {
          const nextDt = new Date(curMs + stepMap[e.key] * 86_400_000);
          setSelectedIso(nextDt.toISOString().slice(0, 10));
          setCursorYear(nextDt.getUTCFullYear());
          setCursorMonth0(nextDt.getUTCMonth());
        }
        return;
      }
      if (e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setViewMode((m) => (m === 'month' ? 'agenda' : 'month'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showAddModal, selectedIso, viewMode]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(cursorYear, cursorMonth0 + delta, 1));
    setCursorYear(dt.getUTCFullYear());
    setCursorMonth0(dt.getUTCMonth());
  };

  const handleRemindEvent = (evt: ScheduleEvent) => {
    bumpCalendarReminder(evt.id);
    const party = customers.find((c) =>
      evt.partyOrGodam.toLowerCase().includes(c.name.toLowerCase())
    );
    const msg = `Umair Autos (Karachi) Reminder: ${evt.title} (${evt.partyOrGodam}) scheduled on ${evt.date}${evt.amount > 0 ? ` — Rs ${evt.amount.toLocaleString()}` : ''}.`;
    toast(`Reminder prepared for ${evt.refId ?? evt.title}`, {
      action: {
        label: 'Open WhatsApp',
        onClick: () => window.open(buildWhatsAppUrl(msg, party?.phone), '_blank', 'noopener,noreferrer'),
      },
    });
  };

  const handleCreateEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addScheduleEvent({
      date: evtDate,
      title: evtTitle.trim(),
      category: evtCategory,
      partyOrGodam: evtParty.trim(),
      amount: Math.max(0, Number(evtAmount) || 0),
    });
    if (res.ok) {
      onShowToast(res.message);
      setSelectedIso(evtDate);
      setEvtTitle('');
      setEvtAmount('0');
      setShowAddModal(false);
    } else {
      onShowToast(res.error);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header matching Invelo Calendar screen */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="maxim-bar text-[26px] sm:text-[30px] font-bold tracking-[-0.025em] text-[var(--text-primary)] leading-tight">
            Calendar
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
            Invoices due, inbound warehouse shipments, khata collections &amp; FBR tax dates on one schedule
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SlidingTabs
            variant="segment"
            activeId={viewMode}
            onChange={setViewMode}
            items={[
              { id: 'month', label: 'Month' },
              { id: 'agenda', label: 'Agenda' },
            ]}
          />
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press shadow-[var(--shadow-pill)]"
          >
            <Plus size={13} weight="bold" />
            <span>Schedule Event</span>
          </button>
        </div>
      </div>

      {/* Category Filter Pills with Colored Dots */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCatFilter('all')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
            catFilter === 'all'
              ? 'bg-[var(--bg-active-pill)] text-[var(--text-active-pill)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
          }`}
        >
          <span>All</span>
          <span className="opacity-75 tabular-nums">({mergedEvents.length})</span>
        </button>

        {SCHEDULE_CATEGORIES.map((cat) => {
          const meta = CATEGORY_META[cat];
          const active = catFilter === cat;
          const count = mergedEvents.filter((e) => e.category === cat).length;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                active
                  ? 'bg-[var(--bg-active-pill)] text-[var(--text-active-pill)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-subtle)]'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${meta.dot}`} />
              <span>{meta.label}</span>
              <span className="opacity-75 tabular-nums">({count})</span>
            </button>
          );
        })}
      </div>

      {viewMode === 'month' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Month Calendar Grid */}
          <section className="lg:col-span-8 cadra-card p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-baseline gap-2.5">
                <h2 className="text-[17px] font-bold text-[var(--text-primary)]">{monthLabel}</h2>
                <span className="text-[12px] text-[var(--text-muted)] tabular-nums">
                  {filteredEvents.filter((e) => e.date.startsWith(`${cursorYear}-${String(cursorMonth0 + 1).padStart(2, '0')}`)).length}{' '}
                  events
                </span>
              </div>
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCursorYear(Number(todayIso.slice(0, 4)));
                    setCursorMonth0(Number(todayIso.slice(5, 7)) - 1);
                    setSelectedIso(todayIso);
                  }}
                  className="px-3 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Today
                </button>
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => shiftMonth(-1)}
                  className="w-8 h-8 rounded-full border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer"
                >
                  <CaretLeft size={14} weight="bold" />
                </button>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => shiftMonth(1)}
                  className="w-8 h-8 rounded-full border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] cursor-pointer"
                >
                  <CaretRight size={14} weight="bold" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-[var(--text-muted)] pb-2">
              {WEEKDAYS.map((wd) => (
                <div key={wd}>{wd}</div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {cells.map((cell) => {
                const dayEvents = eventsByDate.get(cell.iso) ?? [];
                const isSelected = cell.iso === selectedIso;
                const isToday = cell.iso === todayIso;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => setSelectedIso(cell.iso)}
                    className={`min-h-[76px] sm:min-h-[86px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[var(--brand-crimson)] bg-[var(--brand-crimson-soft)]/35'
                        : cell.inMonth
                          ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-subtle)]'
                          : 'border-transparent bg-[var(--bg-surface-subtle)]/50 opacity-50'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-[11.5px] font-semibold tabular-nums ${
                          isToday
                            ? 'bg-[var(--brand-crimson)] text-white'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {cell.day}
                      </span>
                      {dayEvents.length > 0 && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-crimson)] sm:hidden" />
                      )}
                    </div>

                    <div className="space-y-1 w-full overflow-hidden">
                      {dayEvents.slice(0, 2).map((ev) => (
                        <div
                          key={ev.id}
                          className={`hidden sm:block px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold truncate ${CATEGORY_META[ev.category].pill}`}
                        >
                          {ev.refId ?? ev.title}
                        </div>
                      ))}
                      {dayEvents.length > 2 && (
                        <div className="hidden sm:block text-[9.5px] font-semibold text-[var(--text-muted)] px-1">
                          +{dayEvents.length - 2} more
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right: Selected Day Inspector */}
          <aside className="lg:col-span-4 cadra-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div>
                <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
                  {selectedDateLabel}
                </h3>
                <div className="text-[11.5px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                  {selectedDayEvents.length === 0
                    ? 'A clear day'
                    : `${selectedDayEvents.length} scheduled event${selectedDayEvents.length > 1 ? 's' : ''}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEvtDate(selectedIso);
                  setShowAddModal(true);
                }}
                className="w-8 h-8 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                aria-label="Add event on selected day"
              >
                <Plus size={14} weight="bold" />
              </button>
            </div>

            {selectedDayEvents.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <div className="w-11 h-11 mx-auto rounded-2xl bg-[var(--bg-surface-subtle)] flex items-center justify-center text-[var(--text-muted)]">
                  <CalendarBlank size={22} />
                </div>
                <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">A clear day</div>
                <p className="text-[12px] text-[var(--text-muted)] max-w-[230px] mx-auto">
                  No khata dues, inbound batches, or tax deadlines on this date.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {selectedDayEvents.map((ev) => {
                  const meta = CATEGORY_META[ev.category];
                  const matchingInbound =
                    ev.category === 'inbound_batch' && ev.refId
                      ? inboundOrders.find((o) => o.id === ev.refId && o.status === 'In Transit')
                      : undefined;
                  return (
                    <div
                      key={ev.id}
                      className="p-3.5 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} />
                            <span className="text-[12.5px] font-bold text-[var(--text-primary)] truncate">
                              {ev.title}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">{ev.partyOrGodam}</div>
                        </div>
                        {ev.amount > 0 && (
                          <div className="text-[12.5px] font-bold text-[var(--text-primary)] tabular-nums shrink-0">
                            Rs {ev.amount.toLocaleString()}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {matchingInbound ? (
                          <button
                            type="button"
                            onClick={() => {
                              const res = receiveInboundOrder(matchingInbound.id);
                              onShowToast(res.ok ? res.message : res.error);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--brand-crimson)] text-white text-[11px] font-semibold cursor-pointer btn-press"
                          >
                            <Package size={12} weight="bold" />
                            <span>Receive into {matchingInbound.targetGodam}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleRemindEvent(ev)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer btn-press"
                          >
                            <Bell size={12} />
                            <span>Remind ({ev.reminderCount})</span>
                          </button>
                        )}

                        {ev.category === 'invoice_due' && (
                          <button
                            type="button"
                            onClick={() => onNavigate('invoices')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--accent-blue)] cursor-pointer"
                          >
                            <span>Open Desk</span>
                          </button>
                        )}

                        {!matchingInbound && (
                          <button
                            type="button"
                            onClick={() => toggleScheduleEventDone(ev.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                              ev.status === 'done'
                                ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                                : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <CheckCircle size={12} weight={ev.status === 'done' ? 'fill' : 'regular'} />
                            <span>{ev.status === 'done' ? 'Done' : 'Mark done'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap gap-3 text-[11px] text-[var(--text-muted)]">
              {SCHEDULE_CATEGORIES.map((cat) => (
                <span key={cat} className="inline-flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${CATEGORY_META[cat].dot}`} />
                  <span>{CATEGORY_META[cat].label}</span>
                </span>
              ))}
            </div>
          </aside>
        </div>
      ) : (
        /* Agenda List View */
        <section className="cadra-card p-5 divide-y divide-[var(--border-subtle)]">
          {filteredEvents.map((ev) => {
            const meta = CATEGORY_META[ev.category];
            return (
              <div
                key={ev.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <span className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${meta.dot}`} />
                  <div>
                    <div className="text-[13.5px] font-bold text-[var(--text-primary)]">{ev.title}</div>
                    <div className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                      {ev.date} · {meta.label} · {ev.partyOrGodam}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 self-end sm:self-auto">
                  {ev.amount > 0 && (
                    <span className="text-[13.5px] font-bold text-[var(--text-primary)] tabular-nums">
                      Rs {ev.amount.toLocaleString()}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemindEvent(ev)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11.5px] font-semibold text-[var(--text-primary)] cursor-pointer btn-press"
                  >
                    <WhatsappLogo size={13} className="text-[var(--accent-emerald)]" weight="fill" />
                    <span>Remind ({ev.reminderCount})</span>
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Schedule Event Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px]"
          onClick={() => setShowAddModal(false)}
        >
          <form
            onSubmit={handleCreateEvent}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cadra-card p-5 space-y-3.5 shadow-[var(--shadow-dock)]"
          >
            <div className="flex items-center justify-between">
              <h2 className="maxim-bar text-[16px] font-bold text-[var(--text-primary)]">
                Schedule Factory Event
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-[12px]">
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Date
                </span>
                <input
                  type="date"
                  required
                  value={evtDate}
                  onChange={(e) => setEvtDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </label>

              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Category
                </span>
                <select
                  value={evtCategory}
                  onChange={(e) => setEvtCategory(e.target.value as ScheduleCategory)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                >
                  {SCHEDULE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_META[c].label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block text-[12px]">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Event Title
              </span>
              <input
                type="text"
                required
                value={evtTitle}
                onChange={(e) => setEvtTitle(e.target.value)}
                placeholder="e.g. Bilal Motors cheque clearing"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5 text-[12px]">
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Party / Godam
                </span>
                <input
                  type="text"
                  required
                  value={evtParty}
                  onChange={(e) => setEvtParty(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Amount (Rs)
                </span>
                <input
                  type="number"
                  min={0}
                  value={evtAmount}
                  onChange={(e) => setEvtAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] tabular-nums"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-[var(--brand-crimson)] hover:bg-[var(--brand-crimson-hover)] text-white text-[12px] font-semibold cursor-pointer btn-press"
              >
                Save Event
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
