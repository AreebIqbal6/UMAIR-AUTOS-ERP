import React, { useEffect, useMemo } from 'react';
import { CaretRight } from '@phosphor-icons/react';
import { fmtNum } from '../utils/format';

interface PageHeaderProps {
  breadcrumbs: string[];
  title: string;
  lowStockCount: number;
  totalUnits: number;
  totalSkus?: number;
  warehouseCount?: number;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  breadcrumbs,
  title,
  lowStockCount,
  totalUnits,
  totalSkus = 10,
  warehouseCount = 7,
}) => {
  const lowPct = useMemo(() => {
    const denom = Math.max(1, totalSkus);
    return Math.min(100, Math.max(0, Math.round((lowStockCount / denom) * 100)));
  }, [lowStockCount, totalSkus]);

  const breadcrumbSchema = useMemo(
    () =>
      JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbs.map((name, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name,
        })),
      }),
    [breadcrumbs]
  );

  useEffect(() => {
    const id = 'erp-breadcrumb-jsonld';
    let script = document.getElementById(id) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = id;
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }
    script.textContent = breadcrumbSchema;
  }, [breadcrumbSchema]);

  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-4">
      <div>
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-muted)] mb-1"
        >
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb + idx}>
                {idx > 0 && <CaretRight size={10} weight="bold" className="opacity-60" />}
                <span className={isLast ? 'text-[var(--accent-blue)] font-semibold' : ''}>
                  {crumb}
                </span>
              </React.Fragment>
            );
          })}
        </nav>
        <h1 className="maxim-bar text-[24px] sm:text-[28px] leading-[1.15] font-bold tracking-[-0.025em] text-[var(--text-primary)]">
          {title}
        </h1>
      </div>

      <div className="inline-flex items-center gap-3 px-3.5 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-pill)] self-start sm:self-auto">
        <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold tabular-nums text-[var(--text-primary)]">
          <span className="w-2 h-2 rounded-full bg-[var(--accent-emerald)]" />
          <span>{warehouseCount} Warehouses</span>
        </div>
        <span className="h-4 w-px bg-[var(--border-subtle)]" />
        <div className="flex items-center gap-2.5">
          <div className="leading-tight">
            <div className="text-[11.5px] font-semibold text-[var(--text-primary)] tabular-nums">
              {fmtNum(totalUnits)} units on hand
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)] tabular-nums">
              {lowStockCount} below reorder
            </div>
          </div>
          <div className="w-12 h-1.5 rounded-full bg-[var(--bg-surface-muted)] overflow-hidden flex">
            <span
              className="h-full bg-[var(--accent-emerald)]"
              style={{ width: `${100 - lowPct}%` }}
            />
            <span
              className="h-full bg-[var(--accent-coral)]"
              style={{ width: `${lowPct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
