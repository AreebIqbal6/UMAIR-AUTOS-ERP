import { describe, expect, it } from 'vitest';
import {
  buildRolePath,
  findRestrictedSlashMatch,
  getDefaultRouteForRole,
  getSlashCommandsForRole,
  resolveRoleRoute,
} from './rbacRoutes';

describe('4-Role RBAC portals & slash commands (/admin1, /admin2, /accountant, /counter)', () => {
  it('maps each of the 4 roles to its strict prefixed portal home', () => {
    expect(getDefaultRouteForRole('admin1').canonicalPath).toBe('/admin1');
    expect(getDefaultRouteForRole('admin2').canonicalPath).toBe('/admin2');
    expect(getDefaultRouteForRole('accountant').canonicalPath).toBe('/accountant/ledger');
    expect(getDefaultRouteForRole('counter').canonicalPath).toBe('/counter/bills');
  });

  it('builds canonical paths cleanly for sub-screens', () => {
    expect(buildRolePath('counter', 'invoices', { invoiceTab: 'builder' })).toBe(
      '/counter/bills/new'
    );
    expect(buildRolePath('accountant', 'ledgers', { ledgerTab: 'payables' })).toBe(
      '/accountant/ledger/suppliers'
    );
    expect(buildRolePath('admin1', 'setup')).toBe('/admin1/setup');
    expect(buildRolePath('admin2', 'stock', { stockTab: 'intake' })).toBe('/admin2/stock/receive');
  });

  it('allows admin1 everywhere, admin2 everywhere EXCEPT /admin1, and strictly isolates counter & accountant', () => {
    // Admin 1 can enter every portal
    expect(resolveRoleRoute('/admin1', 'admin1').allowed).toBe(true);
    expect(resolveRoleRoute('/admin2', 'admin1').allowed).toBe(true);
    expect(resolveRoleRoute('/accountant/ledger', 'admin1').allowed).toBe(true);
    expect(resolveRoleRoute('/counter/bills', 'admin1').allowed).toBe(true);

    // Admin 2 can enter /admin2, /accountant, /counter — NEVER /admin1 or /admin1/setup
    expect(resolveRoleRoute('/admin2', 'admin2').allowed).toBe(true);
    expect(resolveRoleRoute('/accountant/ledger', 'admin2').allowed).toBe(true);
    expect(resolveRoleRoute('/counter/bills', 'admin2').allowed).toBe(true);
    expect(resolveRoleRoute('/admin1', 'admin2').allowed).toBe(false);
    expect(resolveRoleRoute('/admin1/setup', 'admin2').allowed).toBe(false);
    expect(resolveRoleRoute('/admin1/approvals', 'admin2').allowed).toBe(false);
    // Admin 2 cannot bypass /setup via another portal prefix
    expect(resolveRoleRoute('/admin2/setup', 'admin2').allowed).toBe(false);

    // Counter & Accountant strictly isolated
    expect(resolveRoleRoute('/admin1', 'counter').allowed).toBe(false);
    expect(resolveRoleRoute('/admin2', 'counter').allowed).toBe(false);
    expect(resolveRoleRoute('/accountant/ledger', 'counter').allowed).toBe(false);
    expect(resolveRoleRoute('/counter/stock/receive', 'counter').allowed).toBe(false);
    expect(resolveRoleRoute('/admin1', 'accountant').allowed).toBe(false);
    expect(resolveRoleRoute('/admin2', 'accountant').allowed).toBe(false);
    expect(resolveRoleRoute('/counter/bills/new', 'accountant').allowed).toBe(false);
  });

  it('enforces slash command hierarchy accurately across all 4 roles', () => {
    expect(findRestrictedSlashMatch('/cash', 'counter')).toBeNull();
    expect(findRestrictedSlashMatch('/admin1', 'counter')).not.toBeNull();
    expect(findRestrictedSlashMatch('/admin2', 'counter')).not.toBeNull();
    expect(findRestrictedSlashMatch('/transfer', 'counter')).not.toBeNull();
    expect(findRestrictedSlashMatch('/setup', 'counter')).not.toBeNull();

    expect(findRestrictedSlashMatch('/admin1', 'admin2')).not.toBeNull();
    expect(findRestrictedSlashMatch('/setup', 'admin2')).not.toBeNull();
    expect(findRestrictedSlashMatch('/admin2', 'admin2')).toBeNull();
    expect(findRestrictedSlashMatch('/accountant', 'admin2')).toBeNull();
    expect(findRestrictedSlashMatch('/counter', 'admin2')).toBeNull();
    expect(findRestrictedSlashMatch('/transfer', 'admin2')).toBeNull();

    expect(findRestrictedSlashMatch('/admin1', 'admin1')).toBeNull();
    expect(findRestrictedSlashMatch('/admin2', 'admin1')).toBeNull();
    expect(findRestrictedSlashMatch('/accountant', 'admin1')).toBeNull();
    expect(findRestrictedSlashMatch('/counter', 'admin1')).toBeNull();
  });

  it('returns only permitted slash commands for counter (no /transfer, /setup, /approvals)', () => {
    const counterCmds = getSlashCommandsForRole('counter').map((c) => c.command);
    expect(counterCmds).toContain('/new-bill');
    expect(counterCmds).toContain('/cash');
    expect(counterCmds).not.toContain('/transfer');
    expect(counterCmds).not.toContain('/setup');
    expect(counterCmds).not.toContain('/approvals');
    expect(counterCmds).not.toContain('/admin1');
    expect(counterCmds).not.toContain('/admin2');
  });
});
