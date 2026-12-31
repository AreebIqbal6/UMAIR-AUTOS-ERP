import {
  canSeeModule,
  type OperatorRole,
  type ProfileVisibilityConfig,
  ROLE_LABELS,
} from '../schemas/erpSchemas';
import type { MainNavId } from '../components/TopNav';

export type StockSubTab = 'stock' | 'godams' | 'intake' | 'new-sku';
export type InvoiceSubTab = 'desk' | 'builder' | 'aging';
export type LedgerSubTab = 'flow' | 'receivables' | 'payables';

export interface ResolvedRoute {
  allowed: boolean;
  canonicalPath: string;
  nav: MainNavId;
  invoiceTab?: InvoiceSubTab;
  stockTab?: StockSubTab;
  ledgerTab?: LedgerSubTab;
  deniedReason?: string;
  notFound?: boolean;
}

export type RoleBasePath = '/admin' | '/counter' | '/accountant';

export function getRoleBasePath(role: OperatorRole): RoleBasePath {
  if (role === 'admin') return '/admin';
  if (role === 'accountant') return '/accountant';
  return '/counter';
}

export function getDefaultRouteForRole(role: OperatorRole): ResolvedRoute {
  if (role === 'admin') {
    return { allowed: true, canonicalPath: '/admin', nav: 'dashboard' };
  }
  if (role === 'accountant') {
    return {
      allowed: true,
      canonicalPath: '/accountant/ledger',
      nav: 'ledgers',
      ledgerTab: 'flow',
    };
  }
  return {
    allowed: true,
    canonicalPath: '/counter/bills',
    nav: 'invoices',
    invoiceTab: 'desk',
  };
}

export function buildRolePath(
  role: OperatorRole,
  nav: MainNavId,
  sub?: { invoiceTab?: InvoiceSubTab; stockTab?: StockSubTab; ledgerTab?: LedgerSubTab }
): string {
  const base = getRoleBasePath(role);
  switch (nav) {
    case 'dashboard':
      return role === 'admin' ? '/admin' : getDefaultRouteForRole(role).canonicalPath;
    case 'invoices':
      if (sub?.invoiceTab === 'builder') return `${base}/bills/new`;
      if (sub?.invoiceTab === 'aging') return `${base}/bills/aging`;
      return `${base}/bills`;
    case 'stock':
      if (sub?.stockTab === 'godams') return `${base}/stock/godowns`;
      if (sub?.stockTab === 'intake') return `${base}/stock/receive`;
      if (sub?.stockTab === 'new-sku') return `${base}/stock/new`;
      return `${base}/stock`;
    case 'ledgers':
      if (sub?.ledgerTab === 'receivables') return `${base}/ledger/customers`;
      if (sub?.ledgerTab === 'payables') return `${base}/ledger/suppliers`;
      return `${base}/ledger`;
    case 'cash':
      return `${base}/cash`;
    case 'approvals':
      return '/admin/approvals';
    case 'reporting':
      return `${base}/reports`;
    case 'setup':
      return '/admin/setup';
  }
}

function isSubTabAllowedForRole(
  role: OperatorRole,
  nav: MainNavId,
  sub: { invoiceTab?: InvoiceSubTab; stockTab?: StockSubTab; ledgerTab?: LedgerSubTab }
): boolean {
  if (role === 'admin') return true;
  if (role === 'counter') {
    if (nav === 'stock' && (sub.stockTab === 'intake' || sub.stockTab === 'new-sku')) {
      return false;
    }
    if (nav === 'invoices' && sub.invoiceTab === 'aging') {
      return false;
    }
  }
  if (role === 'accountant') {
    if (nav === 'invoices' && sub.invoiceTab === 'builder') {
      return false;
    }
  }
  return true;
}

function parseModuleSegments(
  segments: string[]
): {
  matched: boolean;
  nav: MainNavId;
  invoiceTab?: InvoiceSubTab;
  stockTab?: StockSubTab;
  ledgerTab?: LedgerSubTab;
} {
  const [first = '', second = ''] = segments;
  if (!first || first === 'home' || first === 'dashboard' || first === 'overview') {
    return { matched: true, nav: 'dashboard' };
  }
  if (first === 'bills' || first === 'invoices' || first === 'invoice') {
    if (second === 'new' || second === 'builder') {
      return { matched: true, nav: 'invoices', invoiceTab: 'builder' };
    }
    if (second === 'aging' || second === 'ar') {
      return { matched: true, nav: 'invoices', invoiceTab: 'aging' };
    }
    return { matched: second === '' || second === 'desk', nav: 'invoices', invoiceTab: 'desk' };
  }
  if (first === 'new-bill' || first === 'new-invoice') {
    return { matched: true, nav: 'invoices', invoiceTab: 'builder' };
  }
  if (first === 'aging') {
    return { matched: true, nav: 'invoices', invoiceTab: 'aging' };
  }
  if (first === 'stock' || first === 'inventory') {
    if (second === 'godowns' || second === 'godams' || second === 'warehouses') {
      return { matched: true, nav: 'stock', stockTab: 'godams' };
    }
    if (second === 'receive' || second === 'intake' || second === 'batch') {
      return { matched: true, nav: 'stock', stockTab: 'intake' };
    }
    if (second === 'new' || second === 'new-sku' || second === 'add') {
      return { matched: true, nav: 'stock', stockTab: 'new-sku' };
    }
    return { matched: second === '', nav: 'stock', stockTab: 'stock' };
  }
  if (first === 'godowns' || first === 'godams' || first === 'warehouses') {
    return { matched: true, nav: 'stock', stockTab: 'godams' };
  }
  if (first === 'receive' || first === 'intake') {
    return { matched: true, nav: 'stock', stockTab: 'intake' };
  }
  if (first === 'new-sku') {
    return { matched: true, nav: 'stock', stockTab: 'new-sku' };
  }
  if (first === 'ledger' || first === 'ledgers' || first === 'khata') {
    if (second === 'customers' || second === 'receivables' || second === 'ar') {
      return { matched: true, nav: 'ledgers', ledgerTab: 'receivables' };
    }
    if (second === 'suppliers' || second === 'payables' || second === 'ap') {
      return { matched: true, nav: 'ledgers', ledgerTab: 'payables' };
    }
    return { matched: second === '' || second === 'flow', nav: 'ledgers', ledgerTab: 'flow' };
  }
  if (first === 'customers') {
    return { matched: true, nav: 'ledgers', ledgerTab: 'receivables' };
  }
  if (first === 'suppliers') {
    return { matched: true, nav: 'ledgers', ledgerTab: 'payables' };
  }
  if (first === 'cash' || first === 'drawer' || first === 'expenses') {
    return { matched: second === '', nav: 'cash' };
  }
  if (first === 'approvals' || first === 'devices' || first === 'audit') {
    return { matched: second === '', nav: 'approvals' };
  }
  if (first === 'reports' || first === 'reporting' || first === 'profit') {
    return { matched: second === '', nav: 'reporting' };
  }
  if (first === 'setup' || first === 'settings' || first === 'updates' || first === 'backups') {
    return { matched: second === '', nav: 'setup' };
  }
  return { matched: false, nav: 'dashboard' };
}

const ROLE_PREFIXES: Record<string, OperatorRole> = {
  admin: 'admin',
  counter: 'counter',
  accountant: 'accountant',
};

export function resolveRoleRoute(
  pathname: string,
  role: OperatorRole,
  profileVisibility?: Partial<Record<'accountant' | 'counter', ProfileVisibilityConfig>>
): ResolvedRoute {
  const clean = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const fallback = getDefaultRouteForRole(role);

  if (clean === '/' || clean === '/login') {
    return fallback;
  }

  const segments = clean.split('/').filter(Boolean);
  const explicitPrefixRole = ROLE_PREFIXES[segments[0]];

  if (explicitPrefixRole) {
    if (explicitPrefixRole !== role) {
      return {
        ...fallback,
        allowed: false,
        deniedReason: `Access restricted: ${ROLE_LABELS[explicitPrefixRole]} portal requires signing in with that role.`,
      };
    }

    const rest = segments.slice(1);
    if (rest.length === 0) {
      return fallback;
    }

    const parsed = parseModuleSegments(rest);
    if (!parsed.matched) {
      return {
        allowed: true,
        notFound: true,
        canonicalPath: clean,
        nav: fallback.nav,
      };
    }

    const moduleAllowed = canSeeModule(role, parsed.nav, profileVisibility);
    const subAllowed = isSubTabAllowedForRole(role, parsed.nav, parsed);
    if (!moduleAllowed || !subAllowed) {
      return {
        ...fallback,
        allowed: false,
        deniedReason: `Access restricted: your role (${ROLE_LABELS[role]}) cannot open ${clean}.`,
      };
    }

    return {
      allowed: true,
      canonicalPath: buildRolePath(role, parsed.nav, parsed),
      nav: parsed.nav,
      invoiceTab: parsed.invoiceTab,
      stockTab: parsed.stockTab,
      ledgerTab: parsed.ledgerTab,
    };
  }

  // Legacy / short flat URLs -> map to role-prefixed canonical URL if permitted
  const parsed = parseModuleSegments(segments);
  if (!parsed.matched) {
    return {
      allowed: true,
      notFound: true,
      canonicalPath: clean,
      nav: fallback.nav,
    };
  }

  const moduleAllowed = canSeeModule(role, parsed.nav, profileVisibility);
  const subAllowed = isSubTabAllowedForRole(role, parsed.nav, parsed);
  if (!moduleAllowed || !subAllowed) {
    return {
      ...fallback,
      allowed: false,
      deniedReason: `Access restricted: your role (${ROLE_LABELS[role]}) cannot open ${clean}.`,
    };
  }

  return {
    allowed: true,
    canonicalPath: buildRolePath(role, parsed.nav, parsed),
    nav: parsed.nav,
    invoiceTab: parsed.invoiceTab,
    stockTab: parsed.stockTab,
    ledgerTab: parsed.ledgerTab,
  };
}

export type SlashCommandAction =
  | { type: 'route'; nav: MainNavId; invoiceTab?: InvoiceSubTab; stockTab?: StockSubTab; ledgerTab?: LedgerSubTab }
  | { type: 'modal'; modal: 'transfer' | 'brand-codes' }
  | { type: 'quick'; quick: 'customer' | 'supplier' | 'godam' | 'brand' | 'expense' }
  | { type: 'theme' }
  | { type: 'logout' };

export interface SlashCommandDef {
  id: string;
  command: string;
  aliases: string[];
  title: string;
  subtitle: string;
  badge: string;
  badgeColor: string;
  shortcut?: string;
  roles: OperatorRole[];
  requiredModule?: MainNavId;
  requiredSub?: { invoiceTab?: InvoiceSubTab; stockTab?: StockSubTab; ledgerTab?: LedgerSubTab };
  action: SlashCommandAction;
}

const SLASH_COMMANDS: SlashCommandDef[] = [
  {
    id: 'cmd-home',
    command: '/admin',
    aliases: ['/home', '/dashboard', '/overview'],
    title: 'Owner Overview & KPIs',
    subtitle: 'Executive sales spline, godown summary, cash & bank cards',
    badge: 'Owner',
    badgeColor: 'text-[var(--brand-crimson)]',
    shortcut: 'Alt+1',
    roles: ['admin'],
    requiredModule: 'dashboard',
    action: { type: 'route', nav: 'dashboard' },
  },
  {
    id: 'cmd-counter-portal',
    command: '/counter',
    aliases: [],
    title: 'Counter Portal (Billing)',
    subtitle: 'Open counter invoice desk',
    badge: 'Counter',
    badgeColor: 'text-[var(--brand-crimson)]',
    roles: ['counter'],
    requiredModule: 'invoices',
    action: { type: 'route', nav: 'invoices', invoiceTab: 'desk' },
  },
  {
    id: 'cmd-accountant-portal',
    command: '/accountant',
    aliases: [],
    title: 'Accountant Portal (Ledger)',
    subtitle: 'Open cash flow, bank graph & khata hub',
    badge: 'Accounts',
    badgeColor: 'text-[var(--accent-emerald)]',
    roles: ['accountant'],
    requiredModule: 'ledgers',
    action: { type: 'route', nav: 'ledgers', ledgerTab: 'flow' },
  },
  {
    id: 'cmd-bills',
    command: '/bills',
    aliases: ['/invoices', '/admin/bills', '/counter/bills', '/accountant/bills', '/desk'],
    title: 'Bills & Invoice Desk',
    subtitle: 'Search bills, reprint A4/80mm receipts, void or record payments',
    badge: 'Bills',
    badgeColor: 'text-[var(--brand-crimson)]',
    shortcut: 'Alt+3',
    roles: ['admin', 'counter', 'accountant'],
    requiredModule: 'invoices',
    requiredSub: { invoiceTab: 'desk' },
    action: { type: 'route', nav: 'invoices', invoiceTab: 'desk' },
  },
  {
    id: 'cmd-new-bill',
    command: '/new-bill',
    aliases: ['/bills/new', '/new-invoice', '/admin/bills/new', '/counter/bills/new'],
    title: 'New Bill / Invoice Builder',
    subtitle: 'Live receipt preview, open sell rate & Walking Customer (Cash)',
    badge: 'Action',
    badgeColor: 'text-[var(--brand-crimson)]',
    shortcut: 'Alt+N',
    roles: ['admin', 'counter'],
    requiredModule: 'invoices',
    requiredSub: { invoiceTab: 'builder' },
    action: { type: 'route', nav: 'invoices', invoiceTab: 'builder' },
  },
  {
    id: 'cmd-aging',
    command: '/aging',
    aliases: ['/bills/aging', '/admin/bills/aging', '/accountant/bills/aging', '/ar'],
    title: 'Receivables Aging (AR)',
    subtitle: 'Current, 8–15d and 16d+ overdue party invoices',
    badge: 'Bills',
    badgeColor: 'text-[var(--accent-amber)]',
    roles: ['admin', 'accountant'],
    requiredModule: 'invoices',
    requiredSub: { invoiceTab: 'aging' },
    action: { type: 'route', nav: 'invoices', invoiceTab: 'aging' },
  },
  {
    id: 'cmd-stock',
    command: '/stock',
    aliases: ['/inventory', '/admin/stock', '/counter/stock'],
    title: 'Stock & Rate Lookup',
    subtitle: 'Universal SKU search (KI-2625, 26*25) across all 7 godowns',
    badge: 'Stock',
    badgeColor: 'text-[var(--accent-blue)]',
    shortcut: 'Alt+4',
    roles: ['admin', 'counter'],
    requiredModule: 'stock',
    requiredSub: { stockTab: 'stock' },
    action: { type: 'route', nav: 'stock', stockTab: 'stock' },
  },
  {
    id: 'cmd-godowns',
    command: '/godowns',
    aliases: ['/godams', '/warehouses', '/stock/godowns', '/admin/stock/godowns', '/counter/stock/godowns'],
    title: 'Karachi Godowns Map',
    subtitle: '1FA, 1FB, BSM, GSA–GSC, KRG bay capacity & brand breakdown',
    badge: 'Stock',
    badgeColor: 'text-[var(--accent-blue)]',
    roles: ['admin', 'counter'],
    requiredModule: 'stock',
    requiredSub: { stockTab: 'godams' },
    action: { type: 'route', nav: 'stock', stockTab: 'godams' },
  },
  {
    id: 'cmd-receive',
    command: '/receive',
    aliases: ['/intake', '/batch', '/stock/receive', '/admin/stock/receive'],
    title: 'Receive Stock Batch (GRN)',
    subtitle: 'Multi-line purchase batch invoice updating weighted avg cost',
    badge: 'Owner',
    badgeColor: 'text-[var(--accent-blue)]',
    roles: ['admin'],
    requiredModule: 'stock',
    requiredSub: { stockTab: 'intake' },
    action: { type: 'route', nav: 'stock', stockTab: 'intake' },
  },
  {
    id: 'cmd-new-sku',
    command: '/new-sku',
    aliases: ['/stock/new', '/admin/stock/new', '/add-sku'],
    title: 'Add New Product SKU',
    subtitle: 'Create radiator SKU with smart brand code & godown stock',
    badge: 'Owner',
    badgeColor: 'text-[var(--accent-blue)]',
    roles: ['admin'],
    requiredModule: 'stock',
    requiredSub: { stockTab: 'new-sku' },
    action: { type: 'route', nav: 'stock', stockTab: 'new-sku' },
  },
  {
    id: 'cmd-ledger',
    command: '/ledger',
    aliases: ['/ledgers', '/cashflow', '/admin/ledger', '/accountant/ledger', '/bank'],
    title: 'Ledger, Cash Flow & Bank',
    subtitle: 'Opening balances, cash/bank graph & transaction statement',
    badge: 'Ledger',
    badgeColor: 'text-[var(--accent-emerald)]',
    shortcut: 'Alt+5',
    roles: ['admin', 'accountant'],
    requiredModule: 'ledgers',
    requiredSub: { ledgerTab: 'flow' },
    action: { type: 'route', nav: 'ledgers', ledgerTab: 'flow' },
  },
  {
    id: 'cmd-customers',
    command: '/customers',
    aliases: ['/khata', '/receivables', '/ledger/customers', '/admin/ledger/customers', '/accountant/ledger/customers'],
    title: 'Customer Khata (AR)',
    subtitle: 'Running party balances, settlements & WhatsApp statements',
    badge: 'Ledger',
    badgeColor: 'text-[var(--accent-emerald)]',
    roles: ['admin', 'accountant'],
    requiredModule: 'ledgers',
    requiredSub: { ledgerTab: 'receivables' },
    action: { type: 'route', nav: 'ledgers', ledgerTab: 'receivables' },
  },
  {
    id: 'cmd-suppliers',
    command: '/suppliers',
    aliases: ['/payables', '/ap', '/ledger/suppliers', '/admin/ledger/suppliers', '/accountant/ledger/suppliers'],
    title: 'Supplier Khata (AP)',
    subtitle: 'Payable balances, vendor running statement & payouts',
    badge: 'Ledger',
    badgeColor: 'text-[var(--accent-emerald)]',
    roles: ['admin', 'accountant'],
    requiredModule: 'ledgers',
    requiredSub: { ledgerTab: 'payables' },
    action: { type: 'route', nav: 'ledgers', ledgerTab: 'payables' },
  },
  {
    id: 'cmd-cash',
    command: '/cash',
    aliases: ['/drawer', '/zreport', '/admin/cash', '/counter/cash', '/accountant/cash'],
    title: 'Cash Drawer & Z-Report',
    subtitle: 'Physical cash formula, expenses & shift closing count',
    badge: 'Cash',
    badgeColor: 'text-[var(--accent-emerald)]',
    shortcut: 'Alt+6',
    roles: ['admin', 'counter', 'accountant'],
    requiredModule: 'cash',
    action: { type: 'route', nav: 'cash' },
  },
  {
    id: 'cmd-approvals',
    command: '/approvals',
    aliases: ['/devices', '/audit', '/admin/approvals'],
    title: 'Device Approvals & Permissions',
    subtitle: 'Approve/revoke counter PCs & manage module visibility',
    badge: 'Owner',
    badgeColor: 'text-[var(--brand-crimson)]',
    shortcut: 'Alt+2',
    roles: ['admin'],
    requiredModule: 'approvals',
    action: { type: 'route', nav: 'approvals' },
  },
  {
    id: 'cmd-reports',
    command: '/reports',
    aliases: ['/reporting', '/profit', '/pnl', '/admin/reports', '/accountant/reports'],
    title: 'Profit & Sales Reports (PDF/Excel)',
    subtitle: 'Period averages, P&L statement & ExcelJS exports',
    badge: 'Reports',
    badgeColor: 'text-[var(--accent-blue)]',
    shortcut: 'Alt+7',
    roles: ['admin', 'accountant'],
    requiredModule: 'reporting',
    action: { type: 'route', nav: 'reporting' },
  },
  {
    id: 'cmd-setup',
    command: '/setup',
    aliases: ['/settings', '/updates', '/version', '/backup', '/backups', '/admin/setup'],
    title: 'Shop Setup, Backups & Updates',
    subtitle: 'Opening balances, USB backup, version check & auto-updates',
    badge: 'Owner',
    badgeColor: 'text-[var(--brand-crimson)]',
    shortcut: 'Alt+8',
    roles: ['admin'],
    requiredModule: 'setup',
    action: { type: 'route', nav: 'setup' },
  },
  {
    id: 'cmd-transfer',
    command: '/transfer',
    aliases: ['/move-stock'],
    title: 'Transfer Stock Between Godowns',
    subtitle: 'Move radiator cores with live source-warehouse stock check',
    badge: 'Action',
    badgeColor: 'text-[var(--accent-blue)]',
    shortcut: 'Alt+T',
    roles: ['admin', 'counter'],
    requiredModule: 'stock',
    action: { type: 'modal', modal: 'transfer' },
  },
  {
    id: 'cmd-add-customer',
    command: '/add-customer',
    aliases: ['/new-customer', '/customer'],
    title: 'Register New Customer',
    subtitle: 'Quick 3-field party registration (Name, Phone, City)',
    badge: 'Action',
    badgeColor: 'text-[var(--accent-emerald)]',
    roles: ['admin', 'counter', 'accountant'],
    action: { type: 'quick', quick: 'customer' },
  },
  {
    id: 'cmd-add-supplier',
    command: '/add-supplier',
    aliases: ['/new-supplier', '/supplier'],
    title: 'Add New Supplier',
    subtitle: 'Create vendor payable account',
    badge: 'Action',
    badgeColor: 'text-[var(--accent-emerald)]',
    roles: ['admin', 'accountant'],
    requiredModule: 'ledgers',
    action: { type: 'quick', quick: 'supplier' },
  },
  {
    id: 'cmd-add-godown',
    command: '/add-godown',
    aliases: ['/new-godown', '/add-godam', '/godown'],
    title: 'Add New Warehouse / Godown',
    subtitle: 'Register an additional Karachi storage location',
    badge: 'Owner',
    badgeColor: 'text-[var(--brand-crimson)]',
    roles: ['admin'],
    requiredModule: 'stock',
    action: { type: 'quick', quick: 'godam' },
  },
  {
    id: 'cmd-add-brand',
    command: '/add-brand',
    aliases: ['/new-brand', '/brand'],
    title: 'Add New Brand',
    subtitle: 'Configure brand initial code, fin types & row limits',
    badge: 'Owner',
    badgeColor: 'text-[var(--brand-crimson)]',
    roles: ['admin'],
    requiredModule: 'stock',
    action: { type: 'quick', quick: 'brand' },
  },
  {
    id: 'cmd-expense',
    command: '/expense',
    aliases: ['/add-expense'],
    title: 'Quick Cash Expense',
    subtitle: 'Deduct a shop voucher directly from Cash Drawer',
    badge: 'Action',
    badgeColor: 'text-[var(--brand-crimson)]',
    roles: ['admin', 'counter', 'accountant'],
    requiredModule: 'cash',
    action: { type: 'quick', quick: 'expense' },
  },
  {
    id: 'cmd-brand-codes',
    command: '/brand-codes',
    aliases: ['/codes'],
    title: 'Brand SKU Code Directory',
    subtitle: 'Lookup 2-letter brand prefixes (KI, AL, RV, AW, etc.)',
    badge: 'Lookup',
    badgeColor: 'text-[var(--text-secondary)]',
    shortcut: 'B',
    roles: ['admin', 'counter'],
    action: { type: 'modal', modal: 'brand-codes' },
  },
  {
    id: 'cmd-theme',
    command: '/theme',
    aliases: ['/dark', '/light'],
    title: 'Toggle Light / Dark Theme',
    subtitle: 'Switch between Warm Cream & Obsidian Dark mode',
    badge: 'System',
    badgeColor: 'text-[var(--text-secondary)]',
    roles: ['admin', 'counter', 'accountant'],
    action: { type: 'theme' },
  },
  {
    id: 'cmd-logout',
    command: '/logout',
    aliases: ['/signout', '/switch-role', '/login'],
    title: 'Sign Out (Switch Role)',
    subtitle: 'End current session & return to /login',
    badge: 'Auth',
    badgeColor: 'text-[var(--brand-crimson)]',
    roles: ['admin', 'counter', 'accountant'],
    action: { type: 'logout' },
  },
];

function isCommandAllowedForRole(
  cmd: SlashCommandDef,
  role: OperatorRole,
  profileVisibility?: Partial<Record<'accountant' | 'counter', ProfileVisibilityConfig>>
): boolean {
  if (!cmd.roles.includes(role)) return false;
  if (cmd.requiredModule && !canSeeModule(role, cmd.requiredModule, profileVisibility)) {
    return false;
  }
  if (cmd.requiredModule && cmd.requiredSub && !isSubTabAllowedForRole(role, cmd.requiredModule, cmd.requiredSub)) {
    return false;
  }
  return true;
}

export function getSlashCommandsForRole(
  role: OperatorRole,
  profileVisibility?: Partial<Record<'accountant' | 'counter', ProfileVisibilityConfig>>
): (SlashCommandDef & { displayPath?: string })[] {
  return SLASH_COMMANDS.filter((cmd) => isCommandAllowedForRole(cmd, role, profileVisibility)).map(
    (cmd) => ({
      ...cmd,
      displayPath:
        cmd.action.type === 'route'
          ? buildRolePath(role, cmd.action.nav, {
              invoiceTab: cmd.action.invoiceTab,
              stockTab: cmd.action.stockTab,
              ledgerTab: cmd.action.ledgerTab,
            })
          : undefined,
    })
  );
}

export function findRestrictedSlashMatch(
  rawQuery: string,
  role: OperatorRole,
  profileVisibility?: Partial<Record<'accountant' | 'counter', ProfileVisibilityConfig>>
): SlashCommandDef | null {
  const q = rawQuery.trim().toLowerCase();
  if (!q.startsWith('/')) return null;

  // Check explicit other-role portal prefix first (e.g. /admin, /counter, /accountant)
  const firstSeg = q.slice(1).split('/')[0];
  const prefixRole = ROLE_PREFIXES[firstSeg];
  if (prefixRole && prefixRole !== role) {
    return {
      id: `restricted-portal-${prefixRole}`,
      command: `/${prefixRole}`,
      aliases: [],
      title: `${ROLE_LABELS[prefixRole]} Portal`,
      subtitle: 'Requires signing in with that role',
      badge: 'Restricted',
      badgeColor: 'text-[var(--brand-crimson)]',
      roles: [prefixRole],
      action: { type: 'route', nav: 'dashboard' },
    };
  }

  // Never flag a query that exactly matches a permitted command or alias for this role.
  const isPermittedExact = SLASH_COMMANDS.some((cmd) => {
    if (!isCommandAllowedForRole(cmd, role, profileVisibility)) return false;
    return [cmd.command, ...cmd.aliases].some((n) => n.toLowerCase() === q);
  });
  if (isPermittedExact) return null;

  for (const cmd of SLASH_COMMANDS) {
    if (isCommandAllowedForRole(cmd, role, profileVisibility)) continue;
    const names = [cmd.command, ...cmd.aliases].map((s) => s.toLowerCase());
    if (names.some((n) => n === q)) {
      return cmd;
    }
  }
  return null;
}
