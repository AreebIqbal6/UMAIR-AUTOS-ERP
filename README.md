<p align="center">
  <img src="public/brand/umair-autos-logo.png" alt="Umair Autos — Wholesale Radiator Dealer" width="420" />
</p>

<h1 align="center">Umair Autos ERP — Wholesale Radiator Dealer System (Karachi)</h1>

<p align="center">
  <strong>A Maxim Thermal Enterprise &middot; Madina Plaza, Shop # G-11, M.A. Jinnah Road, Near Saeed Manzil, Karachi</strong><br />
  English-only counter billing, 7 Karachi warehouses (<code>1FA</code>, <code>1FB</code>, <code>BSM</code>, <code>GSA–GSC</code>, <code>KRG</code>), weighted average costing, party accounts, cash drawer Z-Reports &amp; 4-format offline/USB backups.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Operating_City-Karachi_Only-181b20?style=for-the-badge" alt="Karachi Only" />
  <img src="https://img.shields.io/badge/Stack-React_19_+_TypeScript-9a6d16?style=for-the-badge" alt="React 19 TypeScript" />
  <img src="https://img.shields.io/badge/Backend-Hono_+_Drizzle_+_Better_Auth-181b20?style=for-the-badge" alt="Hono Drizzle Better Auth" />
  <img src="https://img.shields.io/badge/Tests-37%2F37_Passing-0f764a?style=for-the-badge" alt="37 of 37 Tests Passing" />
</p>

---

## Executive Proposal & System Specification

- 📄 **[Read the 13-Page Client Proposal PDF (`Umair-Autos-ERP-System-Proposal.pdf`)](docs/Umair-Autos-ERP-System-Proposal.pdf)**  
  Includes the full Charcoal &amp; Gold UI walkthrough, Karachi 7-warehouse map, confidentiality rules, RBAC permissions, hardware checklist, UAT criteria, and onboarding plan *(Prepared by Areeb Iqbal and Saad bin Irfan)*.

---

## Shop Profile & Supported Product Catalog

| Field | Official Umair Autos Detail |
| :--- | :--- |
| **Business Name** | **UMAIR AUTOS** — Wholesale Radiator Dealer *(Owned by Maxim Thermal)* |
| **Karachi Address** | Madina Plaza, Shop # G-11, M.A. Jinnah Road, Near Saeed Manzil, Karachi |
| **Direct Contacts** | **S.M. Waleed:** `0333-3018956` (WhatsApp), `0316-2586848` &middot; **M. Umair:** `0334-3978359` (WhatsApp) |
| **Email** | `sheikh_umair1993@hotmail.com` |
| **Brands Covered** | **Alpha**, **Ravi**, **King**, **Allwin**, **Super Tech**, **Fuji**, **Landhi Classic**, **Road**, **Core Max** &amp; **Aluminium Radiators/Cores** |

---

## Core Modules & Operational Highlights

| Screen | What It Handles for Umair Autos |
| :--- | :--- |
| **Home (`/`)** | 1-click daily redirects (`+ Add Batch`, `+ Add Customer`, `+ Add Supplier`, `+ Add Godown`, `+ Add Brand`, `+ Cash Expense`, `Daily Closing Summary`), live invoice revenue/cost spline, Brand Item & Rate List with `.xlsx` export, and clarity cards |
| **Bills (`/invoices`)** | Side-by-side **Live Receipt Preview** (`Total Pieces`, `Balance Due`, invoice `Comment / Remarks`, named `Walking Customer`, open Sell Rate, Customer Last-Sold Rate hint, Eye cost/profit privacy toggle), blank-first line entry with auto-select `Qty`, universal case-insensitive SKU & brand-code search (`26*25`, `26,5`, `KI-2625`, `AC`, `Core Max`), `Lock Date` toggle, `From`–`To` `DatePickerInput` filter, `Overdue Walk-Ins` & `Unpaid` filters, direct `invoiceId` payment settlement, and **A4 Invoice** / zero-price 80mm thermal `Godown Parchi` printouts |
| **Stock (`/stock`)** | Brand-wise drill-down across seven Karachi godowns (**1st Floor A**, **1st Floor B**, **Basement**, **Gnd Shop A/B/C**, **Korangi**) + dynamic `+ New Warehouse`, structured Brand setup (`ZigZag` / `Flat Fin` / `Both`, per-fin min/max rows, brand initial code, image extraction), streamlined `+ New SKU` (`Brand`, `Size`, `Fin Type`, `Rows`, `Avg Cost`, `Godown`), Bulk Rate Editor, barcode-enabled multi-line Receiving Batch Invoices (`RCV-*`) linked to Suppliers + DC search, and WhatsApp `*BRAND*` stock exports |
| **Ledger (`/ledgers`)** | Unified financial hub: live Cash/Bank/Receivable/Payable clarity cards, **Cash Flow Statement** (`From`–`To` transaction-by-transaction table, dynamic Cash/Bank In/Out period totals, clickable `INV-*` drill-down + branded **Cash Flow PDF**), **Customer Khata** & **Supplier Khata** with running **`Balance`** column & separate **Share PDF** / **Download PDF** actions, **Misc Loan** & **Cash Reversal** entries, Return Goods with Walk-in Customer Name & Max-Sold Rate guard, and **Cash Drawer OR Bank Account** expenses |
| **Cash (`/cash`)** | Strictly **Cash-only** register (Opening Cash, Cash Inflows, Cash Expenses & printable **80mm Daily Shift Z-Reports**) |
| **Approvals (`/approvals`)** | **Device / System Access** security queue (new devices blocked until **ADMIN 1** live popup or Approvals tab approval + Delete Device), Live Active Devices list, and **ADMIN 1** visibility/module permissions control for **ADMIN 2** & **Accountant** (with **ADMIN 2** enabled for daily record edits) |
| **Reports (`/reporting`)** | **Profit Analysis** (**Daily | Weekly | Monthly | Yearly** + Period Averages & Totals), formal **P&L Statement** (**Per Day | Per Week | Per Month | Per Year | Custom | All Time**), Profit & Loss **PDF**, Customer Profit (including named walk-in/retail cash buyers), Receivable vs Payable summary, and **Excel (`.xlsx`)** / **CSV** exports |
| **Setup (`/setup`)** | Day-1 opening balances, per-SKU handover, Registered Terminal Name device audit, Primary + USB mirror linking (`PDF`, `XLSX`, `SQL`, `JSON`), and **ADMIN 1 (Main)** edit protection |

---

## Architecture & Security Standards

```mermaid
flowchart LR
    UI["React 19 + Tailwind v4 UI<br/>(Native CSS Motion · TanStack Table/Query)"] --> Store["Zustand Store + Store Helpers<br/>(src/store/)"]
    Store --> Engine["Pure Domain Engine<br/>(costing · strict 7-warehouse inventory · ledger · PKT analytics)"]
    Store --> IDB["IndexedDB Vault + Dual Folder/USB Backup<br/>(idb-keyval · showDirectoryPicker)"]
    Store --> Sync["Mutex-Locked Offline Outbox<br/>(src/utils/safeSync.ts -> /api/erp/*)"]
    Sync --> API["Hono REST API + Better Auth RBAC<br/>(src/server/app.ts · api/index.ts)"]
    API --> PG["PostgreSQL + Drizzle ORM<br/>(Sorted FOR UPDATE Locks · Advisory Sequences)"]
```

### Production Hardening Built In
- **Strict Double-Entry Drawer Math:** Customer receipts add inflows; returns and shop expenses strictly **subtract** from Cash Drawer / Bank without inflating daily receivables.
- **ACID Multi-Line Stock & Sequence Integrity:** Sorted `SELECT ... FOR UPDATE` row locks per SKU prevent concurrent deadlocks and intra-invoice oversells; advisory transaction locks generate gap-free `INV-*` sequences.
- **Server-Side 3-Profile RBAC & Device Access Control:** Better Auth + 3-profile login (`ADMIN 1 (Main)`, `ADMIN 2`, `Accountant`), ADMIN 1-only edit/device-approval/delete/permission controls, Origin/Referer/`Sec-Fetch-Site` CSRF guard, `no-store` API headers, SHA-256 CSP, HSTS, `X-Frame-Options: DENY`, scoped `bodyLimit` (1 MB default / 7 MB magic-byte-checked image extraction), trusted-IP rate limiting, and `Idempotency-Key` deduplication.
- **Zero Formula-Injection Exports & Safe Backups:** Excel/CSV cells neutralize leading `=`, `+`, `-`, `@`, `\t`, `\r` payloads; JSON restores strip prototype-pollution keys and validate against strict Zod schemas.
- **Asia/Karachi (`UTC+5`) Date Precision:** Dedicated PKT date helpers prevent midnight invoice/report date drift.

---

## Repository Structure

```text
UMAIR-AUTOS-ERP/
├── api/index.ts                          # Serverless / Vercel Hono handler entry
├── docs/Umair-Autos-ERP-System-Proposal.pdf  # 13-page Umair Autos executive proposal
├── public/
│   ├── brand/                            # Official UA mark, light/dark banners & 1200x630 OG image
│   ├── llms.txt                          # System summary for AI assistants
│   ├── robots.txt & sitemap.xml          # Search/crawler rules
│   └── version.json                      # Client release version gate manifest
├── scripts/bump.cjs                      # Synced SemVer + changelog release bumper
└── src/
    ├── App.tsx & main.tsx                # Router shell, per-route titles, query polling & recovery
    ├── components/                       # TopNav, ReceiptModal, ZReportModal, AuthModal, ErrorBoundary, PageHeader
    ├── data/seedData.ts                  # Karachi 7-warehouse catalog feeds, brands & opening books
    ├── db/                               # PostgreSQL pool (index.ts), CHECK-constrained Drizzle schema & Better Auth
    ├── engine/                           # Pure business math (costing, inventory, ledger, analytics) + Vitest suite
    ├── hooks/                            # Shared accessibility focus-trap hook (useFocusTrap.ts)
    ├── lib/apiClient.ts                  # Terminal identity + timeout-bounded /api fetch client
    ├── schemas/erpSchemas.ts             # Single source of truth Zod schemas & TypeScript contracts
    ├── server/                           # Hono app, auth/role/device middleware & ACID Postgres transactions
    ├── store/                            # useErpStore.ts + extracted pure storeHelpers.ts
    ├── utils/                            # date (PKT), exportSafe, priceListImport, autoBackup, safeSync, exportPdf, exportExcel, whatsapp, pillMotion
    └── views/                            # Dashboard, Approvals, Inventory, Godams, Ledgers, Cash, Reporting, Setup
        ├── inventory/                    # BulkRateEditorModal (CSV/Excel import & template)
        └── invoices/                     # Modular InvoiceDeskTab, InvoiceBuilderTab & InvoiceAgingTab
```

---

## Development & Verification

```bash
# 1. Install dependencies from lockfile
npm ci

# 2. Start local Vite development server
npm run dev

# 3. Full quality gate (ESLint 0 warnings + 36 Vitest tests + tsc --noEmit + Vite PWA build)
npm run verify

# 4. Synced version bump across package.json, Tauri config, Cargo.toml, version.json & CHANGELOG.md
npm run bump patch -- --notes "Fixed receipt rounding issue"
```

---

## Installable Windows Desktop App & Self-Installing Auto-Updates

- **Download Latest Installer:** Open [GitHub Releases](https://github.com/AreebIqbal6/UMAIR-AUTOS-ERP/releases/latest) and install the `Umair Autos ERP_x.y.z_x64-setup.exe` NSIS package.
- **Offline-First:** The desktop app bundles the full frontend (`src-tauri/tauri.conf.json` → `frontendDist: "../dist"`), so it launches instantly even without internet during load-shedding. Cloud sync targets `https://umairautoserp.vercel.app` automatically when online.
- **Signed Auto-Updates (Zero Manual Reinstall):**
  - Every `v*` Git tag triggers `.github/workflows/release-desktop.yml`, which compiles, signs with the repository's Ed25519 signing secret (`TAURI_SIGNING_PRIVATE_KEY` in GitHub Secrets only), and publishes the `.exe`, `.sig`, and `latest.json` updater manifest.
  - Installed desktop apps check `latest.json` automatically on launch and every 30 minutes (or manually via **Shop Settings → Software Version & Auto-Updates**), download with a live progress bar, verify the cryptographic signature, install passively, and restart straight into the new version — keeping all bills, khata, and stock intact.
  - Web/PWA users automatically receive updates via `/version.json`.
- **Shipping a Patch to Every Client in 3 Commands:**
  ```bash
  npm run bump patch -- --notes "Describe the fix clearly"
  git add -A && git commit -m "chore(release): v2.0.1" && git tag -a v2.0.1 -m "Umair Autos ERP v2.0.1"
  git push origin main --follow-tags
  ```
```
