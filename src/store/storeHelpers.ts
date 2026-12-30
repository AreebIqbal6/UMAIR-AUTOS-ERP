import type {
  ApprovalItem,
  AuditLogEntry,
  Customer,
  ExpenseRecord,
  LedgerEntry,
  OperatorRole,
  OwnerAlert,
  Product,
} from '../schemas/erpSchemas';

/**
 * Generates collision-resistant IDs for local offline mutations and batches.
 */
export function makeUniqueId(prefix: string): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  return `${prefix}-${uuid}`;
}

/**
 * Builds an Owner notification entry stamped with terminal device identity and role.
 */
export function createAlertEntry(params: {
  deviceName: string;
  actorRole: OperatorRole;
  category?: OwnerAlert['category'];
  severity?: OwnerAlert['severity'];
  title: string;
  detail: string;
  refId?: string;
}): OwnerAlert {
  return {
    id: makeUniqueId('alr'),
    createdAt: new Date().toISOString(),
    category: params.category ?? 'device_activity',
    severity: params.severity ?? 'info',
    deviceName: params.deviceName,
    actorRole: params.actorRole,
    title: params.title,
    detail: params.detail,
    refId: params.refId,
    read: false,
  };
}

/**
 * Derives the next sequential human-readable code (e.g. INV-1046, EXP-0005, SHF-902) above a floor.
 */
export function nextSequentialId(
  existingIds: readonly string[],
  prefix: string,
  floor: number,
  padDigits = 0
): string {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}-(\\d+)$`, 'i');
  const nums = existingIds
    .map((id) => {
      const m = id.match(re);
      return m ? Number(m[1]) : 0;
    })
    .filter((n) => Number.isFinite(n));
  const nextNum = Math.max(floor, ...nums) + 1;
  const numStr = padDigits > 0 ? String(nextNum).padStart(padDigits, '0') : String(nextNum);
  return `${prefix}-${numStr}`;
}

/**
 * Builds an immutable chronological audit log entry.
 */
export function createAuditLogEntry(params: {
  existingIds: readonly string[];
  actorName: string;
  actorRole: OperatorRole;
  deviceName: string;
  action: AuditLogEntry['action'];
  entityType: AuditLogEntry['entityType'];
  entityId: string;
  summary: string;
}): AuditLogEntry {
  return {
    id: nextSequentialId(params.existingIds, 'AUD', 0, 4),
    createdAt: new Date().toISOString(),
    actorName: params.actorName,
    actorRole: params.actorRole,
    deviceName: params.deviceName,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    summary: params.summary,
  };
}

/**
 * Applies an approved Expense, Stock Transfer, Write-off, or Discount credit cleanly
 * and returns updated arrays without mutating prior Zustand state.
 */
export function applyApprovalMutation(
  state: {
    products: Product[];
    expenses: ExpenseRecord[];
    ledgerEntries: LedgerEntry[];
    customers: Customer[];
  },
  item: ApprovalItem,
  today: string
):
  | { ok: true; products: Product[]; expenses: ExpenseRecord[]; ledgerEntries: LedgerEntry[] }
  | { ok: false; error: string } {
  let nextProducts = state.products;
  let nextExpenses = state.expenses;
  let nextLedger = state.ledgerEntries;

  if (item.type === 'Expense') {
    const exp: ExpenseRecord = {
      id: `apr-exp-${item.id}`,
      date: today,
      title: item.title,
      category: item.expenseCategory ?? 'Freight & Cartage',
      amount: item.numericAmount,
      method: 'Cash',
    };
    nextExpenses = [exp, ...state.expenses.filter((e) => e.id !== exp.id)];
  } else if (item.type === 'Transfer' && item.productId && item.godam && item.toGodam && item.qty) {
    const p = state.products.find((pr) => pr.id === item.productId);
    const avail = p?.stockByGodam[item.godam] ?? 0;
    if (!p || avail < item.qty) {
      return {
        ok: false,
        error: `Cannot approve ${item.refCode}: ${item.godam} only has ${avail} pcs available.`,
      };
    }
    nextProducts = state.products.map((pr) =>
      pr.id === item.productId
        ? {
            ...pr,
            stockByGodam: {
              ...pr.stockByGodam,
              [item.godam!]: avail - item.qty!,
              [item.toGodam!]: (pr.stockByGodam[item.toGodam!] || 0) + item.qty!,
            },
          }
        : pr
    );
  } else if (item.type === 'Write-off' && item.productId && item.godam && item.qty) {
    const p = state.products.find((pr) => pr.id === item.productId);
    const avail = p?.stockByGodam[item.godam] ?? 0;
    if (!p || avail < item.qty) {
      return {
        ok: false,
        error: `Cannot write off ${item.qty} pcs from ${item.godam}: only ${avail} pcs on hand.`,
      };
    }
    nextProducts = state.products.map((pr) =>
      pr.id === item.productId
        ? {
            ...pr,
            stockByGodam: {
              ...pr.stockByGodam,
              [item.godam!]: avail - item.qty!,
            },
          }
        : pr
    );
  } else if (
    item.type === 'Price Change' &&
    item.productId &&
    item.requestedSellPrice !== undefined
  ) {
    const p = state.products.find((pr) => pr.id === item.productId);
    if (!p) {
      return { ok: false, error: `Cannot approve ${item.refCode}: SKU not found.` };
    }
    const nextCost =
      item.requestedCost !== undefined ? item.requestedCost : p.avgCost;
    const nextSell = item.requestedSellPrice;
    nextProducts = state.products.map((pr) =>
      pr.id === item.productId ? { ...pr, avgCost: nextCost, sellPrice: nextSell } : pr
    );
  } else if (item.type === 'Discount') {
    const cust = state.customers.find(
      (c) => c.name.toLowerCase() === item.targetPartyOrGodam.toLowerCase()
    );
    if (cust && item.numericAmount > 0) {
      const creditNote: LedgerEntry = {
        id: `apr-lg-${item.id}`,
        date: today,
        partyId: cust.id,
        partyName: cust.name,
        partyType: cust.isWalking ? 'Walking' : 'Customer',
        entryType: 'Payment',
        method: 'Ledger',
        debit: 0,
        credit: item.numericAmount,
        note: `Approved ${item.refCode}: ${item.title}`,
      };
      nextLedger = [creditNote, ...state.ledgerEntries.filter((l) => l.id !== creditNote.id)];
    }
  }

  return { ok: true, products: nextProducts, expenses: nextExpenses, ledgerEntries: nextLedger };
}

/**
 * Reverts a previously approved item back to pending state cleanly.
 */
export function revertApprovalMutation(
  state: { products: Product[]; expenses: ExpenseRecord[]; ledgerEntries: LedgerEntry[] },
  item: ApprovalItem
): { products: Product[]; expenses: ExpenseRecord[]; ledgerEntries: LedgerEntry[] } {
  let nextProducts = state.products;

  if (item.status === 'approved') {
    if (item.type === 'Transfer' && item.productId && item.godam && item.toGodam && item.qty) {
      nextProducts = state.products.map((pr) =>
        pr.id === item.productId
          ? {
              ...pr,
              stockByGodam: {
                ...pr.stockByGodam,
                [item.godam!]: (pr.stockByGodam[item.godam!] || 0) + item.qty!,
                [item.toGodam!]: Math.max(0, (pr.stockByGodam[item.toGodam!] || 0) - item.qty!),
              },
            }
          : pr
      );
    } else if (
      item.type === 'Price Change' &&
      item.productId &&
      item.previousSellPrice !== undefined
    ) {
      nextProducts = state.products.map((pr) =>
        pr.id === item.productId
          ? {
              ...pr,
              avgCost: item.previousCost !== undefined ? item.previousCost : pr.avgCost,
              sellPrice: item.previousSellPrice!,
            }
          : pr
      );
    } else if (item.type === 'Write-off' && item.productId && item.godam && item.qty) {
      nextProducts = state.products.map((pr) =>
        pr.id === item.productId
          ? {
              ...pr,
              stockByGodam: {
                ...pr.stockByGodam,
                [item.godam!]: (pr.stockByGodam[item.godam!] || 0) + item.qty!,
              },
            }
          : pr
      );
    }
  }

  return {
    products: nextProducts,
    expenses: state.expenses.filter((e) => e.id !== `apr-exp-${item.id}`),
    ledgerEntries: state.ledgerEntries.filter((l) => l.id !== `apr-lg-${item.id}`),
  };
}
