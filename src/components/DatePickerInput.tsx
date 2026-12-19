import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarBlank, CaretLeft, CaretRight, X } from '@phosphor-icons/react';
import { getKarachiTodayIso } from '../utils/date';

interface DatePickerInputProps {
  value: string;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
  ariaLabel?: string;
  className?: string;
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const dt = new Date(`${s}T00:00:00Z`);
    return Number.isNaN(dt.getTime()) ? null : s;
  }
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3];
    const iso = `${yyyy}-${mm}-${dd}`;
    const dt = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(dt.getTime()) ? null : iso;
  }
  return null;
}

export const DatePickerInput: React.FC<DatePickerInputProps> = ({
  value,
  onChange,
  placeholder = 'YYYY-MM-DD',
  disabled = false,
  allowClear = false,
  ariaLabel = 'Select date',
  className = '',
}) => {
  const todayIso = useMemo(() => getKarachiTodayIso(), []);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? value;
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const seedIso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayIso;
  const [viewYear, setViewYear] = useState(() => Number(seedIso.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(() => Number(seedIso.slice(5, 7)) - 1);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(Date.UTC(viewYear, viewMonth, 1));
    const startOffset = (firstDay.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const cells: (string | null)[] = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const mm = String(viewMonth + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push(`${viewYear}-${mm}-${dd}`);
    }
    return cells;
  }, [viewYear, viewMonth]);

  const commitTyped = (raw: string) => {
    const parsed = parseFlexibleDate(raw);
    if (parsed === '') {
      if (allowClear) onChange('');
      setDraft(null);
      return;
    }
    if (parsed) {
      onChange(parsed);
      setViewYear(Number(parsed.slice(0, 4)));
      setViewMonth(Number(parsed.slice(5, 7)) - 1);
    }
    setDraft(null);
  };

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(next.getUTCFullYear());
    setViewMonth(next.getUTCMonth());
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="flex items-center rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] focus-within:border-[var(--brand-navy)] transition-colors">
        <input
          type="text"
          disabled={disabled}
          aria-label={ariaLabel}
          value={text}
          placeholder={placeholder}
          onChange={(e) => {
            const v = e.target.value;
            setDraft(v);
            if (/^\d{4}-\d{2}-\d{2}$/.test(v.trim())) {
              const iso = v.trim();
              onChange(iso);
              setViewYear(Number(iso.slice(0, 4)));
              setViewMonth(Number(iso.slice(5, 7)) - 1);
              setDraft(null);
            }
          }}
          onBlur={() => commitTyped(text)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitTyped(text);
              setOpen(false);
            }
          }}
          className="w-full min-w-0 bg-transparent px-2.5 py-2 text-[12px] tabular-nums text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] disabled:opacity-60"
        />
        {allowClear && text && !disabled && (
          <button
            type="button"
            onClick={() => {
              setDraft(null);
              onChange('');
            }}
            aria-label="Clear date"
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X size={12} />
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            if (!open && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
              setViewYear(Number(value.slice(0, 4)));
              setViewMonth(Number(value.slice(5, 7)) - 1);
            }
            setOpen((v) => !v);
          }}
          aria-label="Toggle calendar"
          className="px-2 py-2 text-[var(--text-muted)] hover:text-[var(--brand-navy)] disabled:opacity-50 cursor-pointer shrink-0"
        >
          <CalendarBlank size={14} weight="bold" />
        </button>
      </div>

      {open && !disabled && (
        <div className="absolute left-0 top-full mt-1.5 z-50 w-64 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-dock)] p-3 animate-[modalIn_160ms_cubic-bezier(0.23,1,0.32,1)]">
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
              className="w-7 h-7 rounded-lg hover:bg-[var(--bg-surface-subtle)] flex items-center justify-center cursor-pointer"
            >
              <CaretLeft size={14} weight="bold" />
            </button>
            <span className="text-[12.5px] font-bold text-[var(--text-primary)]">
              {MONTHS[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
              className="w-7 h-7 rounded-lg hover:bg-[var(--bg-surface-subtle)] flex items-center justify-center cursor-pointer"
            >
              <CaretRight size={14} weight="bold" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
            {WEEKDAYS.map((d) => (
              <span key={d} className="text-[10px] font-semibold text-[var(--text-muted)] py-1">
                {d}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {calendarCells.map((iso, i) => {
              if (!iso) return <span key={`empty-${i}`} />;
              const isSelected = iso === value;
              const isToday = iso === todayIso;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => {
                    onChange(iso);
                    setDraft(null);
                    setOpen(false);
                  }}
                  className={`h-7 rounded-lg text-[11.5px] tabular-nums cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[var(--brand-crimson)] text-white font-bold'
                      : isToday
                        ? 'bg-[var(--brand-navy)]/12 text-[var(--brand-navy)] font-bold'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]'
                  }`}
                >
                  {Number(iso.slice(8, 10))}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2 mt-2 border-t border-[var(--border-subtle)] text-[11px]">
            <button
              type="button"
              onClick={() => {
                onChange(todayIso);
                setDraft(null);
                setOpen(false);
              }}
              className="font-semibold text-[var(--brand-navy)] hover:underline cursor-pointer"
            >
              Today ({todayIso})
            </button>
            {allowClear && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setDraft(null);
                  setOpen(false);
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
