import React from 'react';
import { WhatsappLogo } from '@phosphor-icons/react';
import type { Customer, LedgerEntry } from '../../schemas/erpSchemas';
import { computeCustomerBalance } from '../../engine/ledger';
import { buildWhatsAppUrl } from '../../utils/whatsapp';

export const InvoiceAgingTab: React.FC<{
  customers: Customer[];
  ledgerEntries: LedgerEntry[];
}> = ({ customers, ledgerEntries }) => (
  <section className="cadra-card p-5 space-y-3">
    <h2 className="maxim-bar text-[15px] font-bold text-[var(--text-primary)]">
      Party Khata Aging Exposure
    </h2>
    <div className="divide-y divide-[var(--border-subtle)]">
      {customers
        .filter((c) => !c.isWalking)
        .map((c) => {
          const bal = computeCustomerBalance(c, ledgerEntries);
          return (
            <div
              key={c.id}
              className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px]"
            >
              <div>
                <div className="font-bold text-[var(--text-primary)]">
                  {c.name} <span className="font-normal text-[var(--text-muted)]">· {c.city}</span>
                </div>
                <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  Total billed Rs {bal.totalBilled.toLocaleString()} · Collected Rs{' '}
                  {bal.totalPaid.toLocaleString()}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`font-bold tabular-nums ${
                    bal.netReceivable > 0
                      ? 'text-[var(--brand-crimson)]'
                      : 'text-[var(--accent-emerald)]'
                  }`}
                >
                  Rs {bal.netReceivable.toLocaleString()}
                </span>
                {bal.netReceivable > 0 && (
                  <a
                    href={buildWhatsAppUrl(
                      `Umair Autos (Karachi) Account Update (${c.name}): Open balance due is Rs ${bal.netReceivable.toLocaleString()}. Kindly arrange payment. — S.M. Waleed: 0333-3018956`,
                      c.phone
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--brand-whatsapp)]/15 text-[11px] font-semibold text-[var(--accent-emerald)]"
                  >
                    <WhatsappLogo size={13} weight="fill" />
                    <span>Follow up</span>
                  </a>
                )}
              </div>
            </div>
          );
        })}
    </div>
  </section>
);
