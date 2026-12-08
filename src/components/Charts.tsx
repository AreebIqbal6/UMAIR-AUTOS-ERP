import React, { useState } from 'react';
import type { CashFlowPoint } from '../engine/ledger';

export const Sparkline: React.FC<{
  points: number[];
  stroke: string;
  height?: number;
}> = ({ points, stroke, height = 34 }) => {
  const width = 108;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const pad = 4;

  const coords = points.map((v, i) => ({
    x: pad + (i / (points.length - 1)) * (width - pad * 2),
    y: pad + (1 - (v - min) / span) * (height - pad * 2),
  }));

  let d = `M ${coords[0].x} ${coords[0].y}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  const last = coords[coords.length - 1];

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible shrink-0" aria-hidden="true">
      <path d={d} fill="none" stroke={stroke} strokeWidth={1.9} strokeLinecap="round" />
      <circle cx={last.x} cy={last.y} r={2.5} fill={stroke} />
    </svg>
  );
};

export const CashFlowBars: React.FC<{ timeline: readonly CashFlowPoint[] }> = ({
  timeline,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const bars = timeline.slice(-14);
  const maxIn = Math.max(1000, ...bars.map((b) => b.cashIn + b.bankIn));
  const maxOut = Math.max(1000, ...bars.map((b) => b.cashOut + b.bankOut));

  if (bars.length === 0) {
    return (
      <div className="py-6 text-center text-[11.5px] text-[var(--text-muted)]">
        No cash or bank transactions recorded yet.
      </div>
    );
  }

  return (
    <div className="relative pt-2">
      <div className="relative h-[96px] flex items-center gap-1.5">
        <div
          className="absolute left-0 right-0 h-px bg-[var(--chart-baseline)]"
          style={{ top: '54%' }}
        />
        {bars.map((bar, idx) => {
          const totalIn = bar.cashIn + bar.bankIn;
          const totalOut = bar.cashOut + bar.bankOut;
          const inHeightPct = totalIn > 0 ? Math.max(8, Math.round((totalIn / maxIn) * 48)) : 0;
          const outHeightPct = totalOut > 0 ? Math.max(8, Math.round((totalOut / maxOut) * 38)) : 0;
          const isHovered = hoveredIdx === idx;
          return (
            <div
              key={bar.date}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="relative flex-1 h-full flex flex-col justify-center cursor-pointer"
            >
              {totalIn > 0 && (
                <div
                  style={{ height: `${inHeightPct}%`, bottom: '46%' }}
                  className={`absolute left-0.5 right-0.5 rounded-t-[4px] bg-[var(--accent-emerald)] transition-opacity ${
                    hoveredIdx !== null && !isHovered ? 'opacity-65' : 'opacity-100'
                  }`}
                />
              )}
              {totalOut > 0 && (
                <div
                  style={{ height: `${outHeightPct}%`, top: '54%' }}
                  className={`absolute left-0.5 right-0.5 rounded-b-[4px] bg-[var(--accent-coral)] transition-opacity ${
                    hoveredIdx !== null && !isHovered ? 'opacity-65' : 'opacity-100'
                  }`}
                />
              )}
              {isHovered && (
                <div className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 z-20 px-2.5 py-1 rounded-lg bg-[var(--bg-dock)] text-white text-[10px] font-medium whitespace-nowrap shadow-[var(--shadow-tooltip)] tabular-nums">
                  {bar.label}: +{(totalIn / 1000).toFixed(0)}k / -{(totalOut / 1000).toFixed(0)}k
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 text-[11px] font-medium text-[var(--text-secondary)]">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--accent-emerald)]" />
            Cash &amp; Bank In
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--accent-coral)]" />
            Expenses &amp; Payouts
          </span>
        </div>
        <span className="text-[10.5px] text-[var(--text-muted)] tabular-nums">
          Last {bars.length} active days
        </span>
      </div>
    </div>
  );
};

export const LiveCashFlowChart: React.FC<{ timeline: readonly CashFlowPoint[] }> = ({
  timeline,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (timeline.length === 0) {
    return (
      <div className="py-10 text-center text-[12px] text-[var(--text-muted)]">
        Record receipts, payouts, or expenses to see your graphical Cash &amp; Bank flow.
      </div>
    );
  }

  const maxFlow = Math.max(
    1000,
    ...timeline.map((p) => Math.max(p.cashIn, p.cashOut, p.cashExpense, p.runningBank))
  );
  const active = hoverIdx !== null ? timeline[hoverIdx] : timeline[timeline.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] tabular-nums">
        <strong className="text-[var(--text-primary)]">{active.date}</strong>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[var(--accent-emerald)] font-semibold">
            Cash In: Rs {active.cashIn.toLocaleString()}
          </span>
          <span className="text-[var(--accent-coral)] font-semibold">
            Cash Out: Rs {active.cashOut.toLocaleString()}
          </span>
          <span className="text-[var(--accent-amber)] font-semibold">
            Expenses: Rs {active.cashExpense.toLocaleString()}
          </span>
          <span className="text-[var(--accent-blue)] font-semibold">
            Bank Bal: Rs {active.runningBank.toLocaleString()}
          </span>
        </div>
      </div>

      <div className="h-44 flex items-end gap-2 pt-3 pb-1 border-b border-[var(--border-subtle)] overflow-x-auto">
        {timeline.map((pt, idx) => {
          const hCashIn = pt.cashIn > 0 ? Math.max(8, Math.round((pt.cashIn / maxFlow) * 100)) : 2;
          const hCashOut = pt.cashOut > 0 ? Math.max(8, Math.round((pt.cashOut / maxFlow) * 100)) : 2;
          const hExp = pt.cashExpense > 0 ? Math.max(8, Math.round((pt.cashExpense / maxFlow) * 100)) : 2;
          const hBank = pt.runningBank > 0 ? Math.max(8, Math.round((pt.runningBank / maxFlow) * 100)) : 2;
          return (
            <div
              key={pt.date}
              onMouseEnter={() => setHoverIdx(idx)}
              className={`min-w-[54px] flex-1 h-full flex flex-col justify-end items-center gap-1.5 px-1 rounded-t-lg cursor-pointer transition-colors ${
                hoverIdx === idx ? 'bg-[var(--bg-surface-subtle)]' : ''
              }`}
            >
              <div className="w-full flex-1 flex items-end justify-center gap-1">
                <div
                  title={`Cash In: Rs ${pt.cashIn.toLocaleString()}`}
                  style={{ height: `${hCashIn}%` }}
                  className="w-2.5 rounded-t bg-[var(--accent-emerald)]"
                />
                <div
                  title={`Cash Out: Rs ${pt.cashOut.toLocaleString()}`}
                  style={{ height: `${hCashOut}%` }}
                  className="w-2.5 rounded-t bg-[var(--accent-coral)]"
                />
                <div
                  title={`Cash Expense: Rs ${pt.cashExpense.toLocaleString()}`}
                  style={{ height: `${hExp}%` }}
                  className="w-2.5 rounded-t bg-[var(--accent-amber)]"
                />
                <div
                  title={`Bank Balance: Rs ${pt.runningBank.toLocaleString()}`}
                  style={{ height: `${hBank}%` }}
                  className="w-2.5 rounded-t bg-[var(--accent-blue)]"
                />
              </div>
              <span className="text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
                {pt.label}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[var(--accent-emerald)]" />
          Cash Inflow
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[var(--accent-coral)]" />
          Cash Outflow
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[var(--accent-amber)]" />
          Cash Expense
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[var(--accent-blue)]" />
          Bank Balance
        </span>
      </div>
    </div>
  );
};

export interface SplinePoint {
  month: string;
  rev: number;
  cost: number;
}

function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

export const RevenueCostSpline: React.FC<{
  data: SplinePoint[];
  height?: number;
  maxY?: number;
  defaultHoverIndex?: number | null;
}> = ({ data, height = 210, maxY = 1400, defaultHoverIndex = null }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(defaultHoverIndex);
  const width = 680;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;

  const toX = (i: number) => padL + (i / Math.max(1, data.length - 1)) * chartW;
  const toY = (v: number) => padT + (1 - Math.min(maxY, v) / maxY) * chartH;

  const revPts = data.map((d, i) => ({ x: toX(i), y: toY(d.rev) }));
  const costPts = data.map((d, i) => ({ x: toX(i), y: toY(d.cost) }));
  const revPath = smoothPath(revPts);
  const costPath = smoothPath(costPts);
  const areaPath = `${revPath} L ${revPts[revPts.length - 1].x} ${padT + chartH} L ${revPts[0].x} ${padT + chartH} Z`;

  const yTicks = [0, maxY / 2, maxY];
  const activePoint = hoverIdx !== null ? data[hoverIdx] : null;
  const activeCoord = hoverIdx !== null ? revPts[hoverIdx] : null;
  const activeCostCoord = hoverIdx !== null ? costPts[hoverIdx] : null;

  return (
    <div className="relative w-full select-none">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible" onMouseLeave={() => setHoverIdx(defaultHoverIndex)}>
        <defs>
          <linearGradient id="radRevGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent-blue)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent-blue)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {yTicks.map((t) => {
          const y = toY(t);
          return (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="var(--chart-grid)" strokeWidth={1} />
              <text x={padL - 8} y={y + 3.5} textAnchor="end" fill="var(--text-muted)" fontSize={10.5} className="tabular-nums">
                {t > 0 ? `${t}k` : '0'}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="url(#radRevGrad)" />
        <path d={costPath} fill="none" stroke="var(--text-muted)" strokeOpacity={0.65} strokeWidth={1.6} strokeDasharray="4 4" />
        <path d={revPath} fill="none" stroke="var(--accent-blue)" strokeWidth={2.2} strokeLinecap="round" />

        {data.map((d, i) => (
          <text key={d.month} x={toX(i)} y={height - 6} textAnchor="middle" fill={hoverIdx === i ? 'var(--text-primary)' : 'var(--text-muted)'} fontWeight={hoverIdx === i ? 600 : 400} fontSize={10.5}>
            {d.month}
          </text>
        ))}

        {activeCoord && activePoint && (
          <g>
            <line x1={activeCoord.x} x2={activeCoord.x} y1={padT} y2={padT + chartH} stroke="var(--border-strong)" strokeWidth={1} strokeDasharray="3 3" />
            {activeCostCoord && <circle cx={activeCostCoord.x} cy={activeCostCoord.y} r={3.5} fill="var(--bg-surface)" stroke="var(--text-muted)" strokeWidth={2} />}
            <circle cx={activeCoord.x} cy={activeCoord.y} r={4.5} fill="var(--bg-surface)" stroke="var(--accent-blue)" strokeWidth={2.5} />
          </g>
        )}

        {data.map((d, i) => {
          const x = toX(i);
          const colW = chartW / Math.max(1, data.length - 1);
          return <rect key={d.month} x={x - colW / 2} y={padT} width={colW} height={chartH} fill="transparent" className="cursor-crosshair" onMouseEnter={() => setHoverIdx(i)} />;
        })}
      </svg>

      {activePoint && activeCoord && (
        <div
          className="pointer-events-none absolute top-2 z-20 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-tooltip)] text-[11.5px] min-w-[152px]"
          style={{ left: `clamp(8px, calc(${(activeCoord.x / width) * 100}% - 72px), calc(100% - 160px))` }}
        >
          <div className="font-semibold text-[var(--text-primary)] mb-1">{activePoint.month}</div>
          <div className="flex items-center justify-between gap-4 tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-blue)]" /> Sales
            </span>
            <span className="font-semibold text-[var(--text-primary)]">Rs {activePoint.rev}k</span>
          </div>
          <div className="flex items-center justify-between gap-4 tabular-nums mt-0.5">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)]" /> Cost basis
            </span>
            <span className="font-semibold text-[var(--text-primary)]">Rs {activePoint.cost}k</span>
          </div>
        </div>
      )}
    </div>
  );
};

export const MarginGauge: React.FC<{ valuePct: number; label: string; sub: string }> = ({
  valuePct,
  label,
  sub,
}) => {
  const clamped = Math.max(0, Math.min(100, valuePct));
  const cx = 110;
  const cy = 104;
  const r = 74;
  const startAngle = -125;
  const endAngle = 125;
  const valueAngle = startAngle + (clamped / 100) * (endAngle - startAngle);

  const polar = (deg: number, rad: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return { x: cx + rad * Math.cos(a), y: cy + rad * Math.sin(a) };
  };
  const arc = (a1: number, a2: number, rad: number) => {
    const p1 = polar(a1, rad);
    const p2 = polar(a2, rad);
    return `M ${p1.x} ${p1.y} A ${rad} ${rad} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${p2.x} ${p2.y}`;
  };
  const tip = polar(valueAngle, r - 18);

  return (
    <div className="flex flex-col items-center justify-center py-2">
      <svg viewBox="0 0 220 158" className="w-[215px] h-auto overflow-visible">
        <path d={arc(startAngle, endAngle, r)} fill="none" stroke="var(--bg-surface-muted)" strokeWidth={11} strokeLinecap="round" />
        <path d={arc(startAngle, valueAngle, r)} fill="none" stroke="var(--accent-lime)" strokeWidth={11} strokeLinecap="round" />
        <line x1={cx} y1={cy} x2={tip.x} y2={tip.y} stroke="var(--text-primary)" strokeWidth={2.2} strokeLinecap="round" />
        <circle cx={cx} cy={cy} r={5} fill="var(--bg-surface)" stroke="var(--text-primary)" strokeWidth={2.5} />
        <text x={cx} y={cy + 36} textAnchor="middle" fill="var(--text-primary)" fontSize={24} fontWeight={600} className="tabular-nums">
          {clamped.toFixed(1)}%
        </text>
      </svg>
      <div className="text-[12px] font-medium text-[var(--text-primary)] mt-1">{label}</div>
      <div className="text-[11px] font-medium text-[var(--text-muted)] text-center mt-0.5 tabular-nums">{sub}</div>
    </div>
  );
};
