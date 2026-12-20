# Engineering Learning Journal

Architectural decisions, security trade-offs, and operational conventions for **Umair Autos ERP (Karachi)**.

---

## [2026-12-20] Dec 19–20 Overhaul: Supplier Khata, ADMIN 2 Edit Authority, Barcode Receive & Direct Invoice Allocation

### Architectural Updates
- **Supplier Khata & Payables Restored:** Added `Add Supplier` (`POST /api/erp/suppliers`), automatic Supplier `Bill` ledger entries on `Receive Batch`, `Supplier Khata` running statement (`computeSupplierRunningStatement`), `Record Supplier Payment` (`POST /api/erp/supplier-payments`), and Supplier Khata PDF/WhatsApp share (`shareSupplierLedgerPdf` / `exportSupplierLedgerPdf`).
- **Direct Invoice Payment Allocation:** Added optional `invoiceId` on `PaymentEntrySchema` and atomic `LEAST(subtotal, paid_amount + amount)` updates on `invoices` in Neon Postgres + `computeInvoiceAgingSummary` direct-payment priority so settling an individual bill (including named Walking Customers) immediately zeroes `balanceDue`.
- **RBAC Split (`ADMIN 1` vs `ADMIN 2`):** `canEditRecords` now authorizes both `admin_1` and `admin_2` for daily operational edits (pricing, products, stock, warehouses, balances), while `isMainAdmin` / `canApproveDevices` remains exclusively `admin_1` for device security approvals, profile visibility, and data reset.
- **Inventory & UX Upgrades:** Added `products.fin_type` in Neon Postgres, `+ New SKU` streamlined to Brand/Size/Fin/Rows/Avg Cost/Godown/Qty, barcode scanner & DC search in `Receive Batch`, viewport-aware `SearchableSelect`, and Home **Brand Item & Rate List** with `.xlsx` export.

---

## [2026-12-19] Production Hardening, Dec-18 Client Upgrades & Neon Postgres Pairing

### The Problem & Context
Umair Autos needed a counter-speed wholesale radiator ERP spanning 7 Karachi godowns (`1FA`, `1FB`, `BSM`, `GSA`, `GSB`, `GSC`, `KRG`), real-time Better Auth + Neon Postgres synchronization across terminals, strict financial clarity (eliminating Supplier Khata confusion), and production security hardening (CSRF, CSP, cache control, and scoped payload limits).

### Architecture & Decisions (The "Whys")
- **Choice:** Hono + Drizzle ORM + Neon Serverless Postgres (`@neondatabase/serverless`) + Better Auth, paired with Zustand + IndexedDB (`idb-keyval`) offline outbox.
  - **Rationale:** Zero cold-start friction on Vercel serverless functions while maintaining full ACID transactions (`SELECT ... FOR UPDATE` sorted by SKU ID to eliminate deadlocks) and instant counter responsiveness offline.
- **Choice:** Scoped `bodyLimit` (7 MB on `/api/erp/brands/extract-image`, 1 MB on all other `/api/*` routes) + magic-byte signature validation (`PNG` / `JPEG` / `WebP`).
  - **Rationale:** A blanket 1 MB limit would silently reject legitimate 5 MB brand/price-list photos, whereas keeping 1 MB elsewhere prevents LPDoS payloads.
- **Choice:** Origin/Referer/`Sec-Fetch-Site` CSRF guard (`requireTrustedOrigin`) + `Cache-Control: no-store` on all `/api/*` responses + strict CSP (`img-src 'self' data: blob:`).
  - **Rationale:** Cookie-based Better Auth sessions require defense-in-depth against cross-site mutations and proxy/browser caching of sensitive ledger or profit data.
- **Choice:** Single-source-of-truth profit & cash reconciliation (`computePeriodProfitSeries`, `computeProfitAndLossStatement`, `computeMonthlySummary`, `computeCashDrawerSummary`).
  - **Rationale:** Eliminates discrepancies across Home, Cash Register, Cash Flow Statement, and Profit Analysis (`Daily | Weekly | Monthly | Yearly`). Supplier Khata was removed cleanly from UI and sync endpoints while keeping historical schema tables non-destructive.

### Conventions for Future Maintainers
1. **Vercel ESM Imports:** Every relative import inside `api/`, `src/server/`, `src/db/`, `src/engine/`, and `src/data/` MUST keep the `.js` extension (`import ... from './foo.js'`).
2. **Asia/Karachi (`UTC+5`) Dates:** Always use helpers from `src/utils/date.ts` (`getKarachiTodayIso`, `addDaysToIso`) rather than `new Date().toISOString().slice(0, 10)` so midnight counter bills never shift dates.
3. **Date Controls:** Never use native `<input type="date">` in React views; use `DatePickerInput` (`src/components/DatePickerInput.tsx`).
4. **Quality Gate:** Run `npm run verify` (`eslint .` + `vitest run` + `tsc --noEmit` + `vite build`) before every commit; all checks must pass with zero warnings.
