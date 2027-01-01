import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginView } from '../views/LoginView';
import { SetupOpeningView } from '../views/SetupOpeningView';
import { TopNav } from './TopNav';
import { LiveReceiptPreview } from './LiveReceiptPreview';
import { VersionGate } from './VersionGate';
import { AppModals } from './AppModals';
import { useErpStore } from '../store/useErpStore';
import { canSeeModule, type Product, sanitizeProfileVisibility } from '../schemas/erpSchemas';

// React 19 act() test environment flag
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(node: React.ReactElement): void {
  act(() => {
    root.render(node);
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
});

describe('UI component security & UX smoke tests', () => {
  it('renders clean LoginView with linked labels and zero stack jargon or public role buttons', () => {
    render(<LoginView isCloudMode={false} onSuccess={() => {}} />);

    const text = container.textContent ?? '';
    expect(text).not.toMatch(/Neon Postgres/i);
    expect(text).not.toMatch(/ADMIN 1 \(Main\)/i);

    const inputs = container.querySelectorAll('input');
    expect(inputs.length).toBeGreaterThanOrEqual(2);
    const passwordInput = container.querySelector('input[type="password"]');
    expect(passwordInput).not.toBeNull();
  });

  it('renders LiveReceiptPreview with Total Pieces and zero internal avgCost/profit leaks', () => {
    const prod: Product = {
      id: 'p1',
      sku: 'KI-2625',
      brand: 'King',
      name: '26*25 5r',
      category: 'Radiator',
      size: '26*25',
      unitMode: 'pc',
      avgCost: 14321,
      sellPrice: 22000,
      kgPerPc: 5,
      reorderPoint: 2,
      stockByGodam: { '1FA': 10 },
      batches: [],
    };

    render(
      <LiveReceiptPreview
        customer={{
          id: 'c1',
          name: 'Tariq Motors',
          city: 'Karachi',
          isWalking: false,
          openingReceivable: 0,
        }}
        previousLedgerBalance={15000}
        paymentMethod="Cash"
        date="2026-12-31"
        lines={[
          {
            key: 'l1',
            prod,
            unitMode: 'pc',
            qty: 3,
            weightKg: 15,
            sellRate: 22000,
            amounts: {
              billableUnits: 3,
              lineTotal: 66000,
              costBasis: 42963,
              lineProfit: 23037,
            },
          },
        ]}
        subtotal={66000}
        paidAmount={66000}
      />
    );

    const text = container.textContent ?? '';
    expect(text).toContain('Tariq Motors');
    expect(text).toContain('3 pcs');
    expect(text).toContain('66,000');
    expect(text).not.toContain('14,321');
    expect(text).not.toContain('23,037');
    expect(text).not.toContain('1FA');
  });

  it('blocks counter users from seeing Admin slash commands in AppModals palette', () => {
    useErpStore.setState({ operatorRole: 'counter' });
    render(
      <AppModals
        modal="search"
        initialSearchQuery="/"
        onClose={() => {}}
        onNavigate={() => {}}
        onQuickInvoice={() => {}}
        onShowToast={() => {}}
      />
    );

    const text = container.textContent ?? '';
    expect(text).toContain('/new-bill');
    expect(text).not.toContain('/setup');
    expect(text).not.toContain('/approvals');
  });

  it('renders VersionGate blocking modal when remote minRequiredVersion exceeds current', async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          version: '9.9.9',
          minRequiredVersion: '9.9.9',
          releaseNotes: 'Critical security update test',
          updatedAt: '2026-12-31T00:00:00.000Z',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    render(<VersionGate />);

    await act(async () => {
      vi.advanceTimersByTime(3_500);
      await Promise.resolve();
      await Promise.resolve();
    });

    const text = container.textContent ?? '';
    expect(text).toContain('9.9.9');
    expect(text).toMatch(/Update|Reload/i);
    vi.useRealTimers();
  });

  it('normalizes legacy role strings and malformed profileVisibility without throwing', () => {
    expect(canSeeModule('admin_1' as never, 'dashboard', {})).toBe(true);
    expect(canSeeModule('admin_2' as never, 'invoices', { admin_2: {} } as never)).toBe(true);
    const cleaned = sanitizeProfileVisibility({ admin_2: { modules: {} } });
    expect(cleaned.accountant.modules.ledgers).toBe(true);
    expect(cleaned.counter.modules.invoices).toBe(true);
    expect(cleaned.counter.viewProfitAndCost).toBe(false);
  });

  it('renders TopNav with visible Sign Out button and SetupOpeningView free of developer jargon', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    useErpStore.setState({ operatorRole: 'admin1' });

    render(
      <QueryClientProvider client={qc}>
        <div>
          <TopNav
            activeNav="setup"
            onSelectNav={() => {}}
            onQuickInvoice={() => {}}
            lowStockCount={0}
            openReceivablesCount={0}
            pendingApprovalsCount={0}
            theme="light"
            onToggleTheme={() => {}}
            onOpenSearch={() => {}}
            onSignOut={() => {}}
          />
          <SetupOpeningView onShowToast={() => {}} />
        </div>
      </QueryClientProvider>
    );

    const text = container.textContent ?? '';
    expect(text).toContain('Sign Out');
    expect(text).toContain('Shop Profile');
    expect(text).toContain('Bank & Mobile Wallet Accounts');
    expect(text).not.toMatch(/Check API Health/i);
    expect(text).not.toMatch(/neon-postgres/i);
    expect(text).not.toMatch(/Diagnostics JSON/i);
    expect(text).not.toMatch(/IndexedDB/i);
  });
});
