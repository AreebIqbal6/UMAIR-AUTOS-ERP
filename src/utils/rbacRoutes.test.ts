import { describe, expect, it } from 'vitest';
import {
  buildRolePath,
  findRestrictedSlashMatch,
  getDefaultRouteForRole,
  getSlashCommandsForRole,
  resolveRoleRoute,
} from './rbacRoutes';

describe('RBAC role routes & slash commands', () => {
  it('maps each role to its strict prefixed portal home', () => {
    expect(getDefaultRouteForRole('admin').canonicalPath).toBe('/admin');
    expect(getDefaultRouteForRole('counter').canonicalPath).toBe('/counter/bills');
    expect(getDefaultRouteForRole('accountant').canonicalPath).toBe('/accountant/ledger');
  });

  it('builds canonical paths cleanly for sub-screens', () => {
    expect(buildRolePath('counter', 'invoices', { invoiceTab: 'builder' })).toBe(
      '/counter/bills/new'
    );
    expect(buildRolePath('accountant', 'ledgers', { ledgerTab: 'payables' })).toBe(
      '/accountant/ledger/suppliers'
    );
    expect(buildRolePath('admin', 'setup')).toBe('/admin/setup');
  });

  it('denies cross-role URL navigation strictly', () => {
    const counterHitsAdmin = resolveRoleRoute('/admin/setup', 'counter');
    expect(counterHitsAdmin.allowed).toBe(false);
    expect(counterHitsAdmin.deniedReason).toBeTruthy();

    const accountantHitsCounter = resolveRoleRoute('/counter/bills/new', 'accountant');
    expect(accountantHitsCounter.allowed).toBe(false);
  });

  it('does not falsely block /cash for counter even though /cashflow is restricted', () => {
    expect(findRestrictedSlashMatch('/cash', 'counter')).toBeNull();
    expect(findRestrictedSlashMatch('/admin', 'counter')).not.toBeNull();
    expect(findRestrictedSlashMatch('/setup', 'counter')).not.toBeNull();
  });

  it('returns only permitted slash commands for counter', () => {
    const counterCmds = getSlashCommandsForRole('counter').map((c) => c.command);
    expect(counterCmds).toContain('/new-bill');
    expect(counterCmds).toContain('/cash');
    expect(counterCmds).not.toContain('/setup');
    expect(counterCmds).not.toContain('/approvals');
  });
});
