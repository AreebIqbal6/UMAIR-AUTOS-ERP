/**
 * Keyboard navigation & accessibility helpers for mouse-free counter workflows.
 */

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export interface ShortcutGroup {
  group: string;
  items: { keys: string[]; label: string }[];
}

export const KEYBOARD_SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    group: 'Global Counter & Navigation',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Open Command Search (or press /)' },
      { keys: ['Alt', 'N'], label: 'Jump straight to New Invoice Builder' },
      { keys: ['Alt', 'T'], label: 'Open Warehouse Stock Transfer' },
      { keys: ['Alt', '1–8'], label: 'Switch modules (1 Home … 8 Setup)' },
      { keys: ['?'], label: 'Toggle this Keyboard Shortcut Guide' },
      { keys: ['Esc'], label: 'Close active modal or blur search' },
    ],
  },
  {
    group: 'Invoice Desk & Builder (/invoices)',
    items: [
      { keys: ['↓ / J', '↑ / K'], label: 'Move down / up in Invoice Queue' },
      { keys: ['R / Enter'], label: 'Open Receipt / A4 Print Modal' },
      { keys: ['P'], label: 'Open quick Record Payment drawer' },
      { keys: ['N'], label: 'Switch to New Invoice Builder' },
      { keys: ['F2'], label: 'Add new item line in Builder' },
      { keys: ['Ctrl', 'Enter'], label: 'Submit & Post Invoice immediately' },
    ],
  },
  {
    group: 'Receipt Modal, Approvals & Inventory',
    items: [
      { keys: ['T'], label: 'Receipt Modal: Toggle A4 <-> 80mm Thermal' },
      { keys: ['P / D'], label: 'Receipt Modal: Print / Download PDF' },
      { keys: ['J / K', 'A / X'], label: 'Approvals: Select card · Approve / Reject' },
      { keys: ['/'], label: 'Inventory: Focus Brand / Row / Size search' },
    ],
  },
];
