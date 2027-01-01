# Changelog — Umair Autos ERP

## [2.1.2] - 2026-12-31
- Auto-clear stale PWA Service Worker caches on chunk load errors in ErrorBoundary and vite:preloadError, and fix duplicate c-walking key in DashboardView

## [2.1.1] - 2026-12-31
- Ensure legacy Neon idempotency_key columns exist and guard unique idempotency index creation against duplicate legacy rows without dropping data

## [2.1.0] - 2026-12-31
- Self-healing Neon Postgres schema sync, double-entry Trial Balance, fiscal period lock, distributed rate limiting, structured request observability, client diagnostics, React UI and PostgreSQL 17 CI integration tests

## [2.0.3] - 2026-12-31
- Added native Windows Save As dialogs for PDF/Excel/JSON exports, fail-safe 1s OTA reload timeout + cache bypass escape hatch, hardened 80mm LAN thermal printer IPC UI, and accessible inline Void Bill confirmation.

## [2.0.2] - 2026-12-31
- Added strict role-prefixed portals (/admin, /counter, /accountant, /login), global RBAC / slash command palette for every module & action, removed role-switch dropdown, and fixed live Neon short-username login.

## [2.0.1] - 2026-12-31
- Restored signature Charcoal & Gold UI on top of v2.0.0 accounting fixes, clean login, Tauri desktop app, and signed OTA auto-updates.

All notable releases of **Umair Autos ERP** (Web, PWA, and Windows Desktop Installer) are documented here.

## [2.0.0] - 2026-12-30
- Complete role-based ERP rebuild with flat labeled sidebar for Counter (`/`), Accountant (`/accountant`), and Owner/Admin (`/admin`) portals.
- P0 accounting integrity fixes: integer PKR amounts, draft → posted → void state machine with automatic stock/ledger rollback, overpayment caps, reconciled cash drawer, bank ledger opening balances, and full supplier payable statements.
- Hardened Counter login (`/login`) with zero cost/profit leakage in counter payloads and strict server-side RBAC.
- Added installable **Tauri v2 Windows Desktop App** (`.exe` NSIS installer) with offline-first bundled assets, least-privilege capabilities, strict CSP (no `'unsafe-eval'`), and SSRF-safe private-LAN thermal receipt printing.
- Added **Ed25519-signed auto-updates** (desktop `latest.json` via GitHub Releases) and **Web/PWA OTA updates** (`/version.json`) with visible version badges across Login, Sidebar, and Shop Settings → Software Version & Auto-Updates.
- Added SHA-pinned GitHub Actions CI, Gitleaks secret scanning, version parity gate, fixed nightly backup workflow, and automated signed desktop release workflow.

## [1.0.0] - 2026-12-01
- Initial Umair Autos wholesale radiator dealer ERP release covering 7 Karachi warehouses (`1FA`, `1FB`, `BSM`, `GSA–GSC`, `KRG`), weighted average costing, party khata, cash drawer Z-Reports, and offline IndexedDB backup vault.

## [2.3.4] - 2027-01-01
- Fix cloud-bootstrap sync for Accountant, Admin 2, and Cashier (restores live Supplier Khata, Bank Opening Balance, Stock Evaluation, and P&L Profit), hide Return/Leak from Cashier, and polish Reports/Builder labels

## [2.3.3] - 2027-01-01
- Complete Accountant and Cashier polish: hard-scoped 3-tab role navigation, zero logo overlap, zero 403 polling, Cashier Sell Rate lookup and Request Rate approval flow, clean UUID vouchers, Supplier Payable rows, active Reports month default, and reconciled Cash Reversal Trial Balance

## [2.3.2] - 2027-01-01
- Permanent fix for toLocaleString crash across all roles, root-level OTA auto-updater outside ErrorBoundary, universal numeric hydration, and CI guard

## [2.3.1] - 2027-01-01
- Fix mobile 390px TopNav logo overlap by hiding the extra Sync pill below sm breakpoint and tightening logo max-width so UMAIR AUTOS, icons, Sign Out, and UA fit cleanly with zero overlap

## [2.3.0] - 2027-01-01
- Client-ready release: visible Sign Out button, zero developer jargon (removed System Health & Diagnostics), real Shop Profile & Bank/Wallet Accounts UI, real cloud Password Change & Backup Restore endpoints, cold-start password preservation, money consolidated to Home/Ledger/Reports, operational Bills & Stock screens, auto-selected latest bill, Unpaid filter fix, Post Draft Bill, Void Expense, Edit/Archive SKU, and Edit/Delete Supplier

## [2.2.6] - 2027-01-01
- Live 5-second cloud sync with ETag/304 zero-byte idle polling, cross-tab instant BroadcastChannel sync, complete Price & Requests Approvals tab with synced Approve/Reject/Undo, alert read cloud sync, POST_DRAFT_INVOICE dedup fix, session-expiry feedback, and TopNav Live 5s Sync Now pill

## [2.2.5] - 2027-01-01
- Eliminate role-switch `toLocaleString` crash by normalizing Cashier-stripped cost/profit fields on cloud hydration & IndexedDB rehydration, clearing React Query bootstrap cache on sign-out, and reconciling Cashier/Admin aging totals (`INV-1045`, customer bank ledger entries, and residual debits)

## [2.2.4] - 2026-12-31
- Fix Windows Desktop App sign-in: Better Auth bearer tokens + Tauri-origin SameSite=None Partitioned cookies + desktop API URLs for device polling and brand image upload

## [2.2.3] - 2026-12-31
- Mobile responsiveness fixes: fit TopNav cleanly on 360-390px phones without clipping UA button, role-aware MobileBottomNav without label clipping, non-colliding mobile invoice table, bottom nav clearance, and clean Home Quick Access labels

## [2.2.2] - 2026-12-31
- Saad 31-Dec feedback: fix invoice close cross, live amount-in-words on all money inputs, 80mm thermal Godown Parchi print, Share PDF & Image, phone-less WhatsApp contact picker, interactive KPI cards & redline low-stock list, and Remove Godown with atomic stock transfer

## [2.2.1] - 2026-12-31
- Restrict bill/return/expense/transfer voiding and backdating strictly to Admin 1, and unify all 4 role passwords to umair123

## [2.2.0] - 2026-12-31
- 4-Role Portal RBAC (/admin1, /admin2, /accountant, /counter) with strict hierarchy, auto-provisioning of counter@umairautos.pk, 15s multi-location live sync with conflict recovery, row-level overpayment and double-sell race locks, and PostgreSQL 17 concurrency CI tests

## [2.1.3] - 2026-12-31
- Normalize legacy role strings and sanitize profileVisibility during IndexedDB rehydration (persist v8) to eliminate mobile ErrorBoundary crash on existing devices

