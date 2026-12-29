# LAKBIZ MASTER IMPLEMENTATION TRACKER

- **Repository:** `leed56/Subjects`
- **Branch:** `codex/mobile-pos-scan-cart-20261127`
- **App Directory:** `lakbiz/app`
- **Migrations Directory:** `lakbiz/supabase/migrations`
- **Supabase Project Ref:** `zestppstpwjxriwcuykc`
- **Baseline Commit Audited:** `65f7fca7c2c0563041cee6938d7d4d57cb0ea358`
- **Last Updated:** 2026-12-28

---

## 1. Existing System Audit & Feature Matrix

### Architecture Summary
- **Next.js 16.4.5 (App Router, Turbopack)** + React 19 + TypeScript + Tailwind CSS v4 + Supabase PostgreSQL + PWA (`sw.js` + IndexedDB offline engine).
- **48 App Routes** audited under `lakbiz/app/src/app`.
- **Database Schema Drift Identified:** Local `lakbiz/supabase/migrations` contains 128 SQL files (84 tables), while live Supabase project `zestppstpwjxriwcuykc` has **114 tables** including already-deployed backend foundations not yet mirrored locally:
  - `inventory_locations`, `inventory_location_balances`, `inventory_transfers`, `inventory_transfer_lines`, `inventory_transfer_settings`, `inventory_reconciliation_audit`, `inventory_reservations`, `inventory_stock_commands`
  - `ledger_accounts`, `journal_batches`, `journal_lines` (+ RPCs `initialize_general_ledger`, `post_general_ledger_journal`, `get_general_ledger_trial_balance`)
  - `purchase_shipments`, `purchase_shipment_lines`, `purchase_shipment_receipts`, `purchase_receipt_invoices`, `purchase_receipt_invoice_lines`, `purchase_order_receipts` (+ RPCs `purchase_shipment_command`, `record_purchase_receipt_invoice_atomic`, `record_purchase_receipt_invoice_fx_atomic`)
- **Rule:** Reuse all existing deployed backend foundations; never create parallel duplicate tables or reset production schema.

### Feature Matrix

| Phase | Feature | Original Status | Current Status | Notes / Existing Foundation |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 1** | **POS Final Refinement** | Implemented (verified at `65f7fca`) | **Implemented — Re-verifying** | Viewport-contained desktop POS, split/credit/cash/cheque/bank tenders, `formatLkrFixed`, unit-gated weight dialog, hold/recall, cash shift Z-report, offline cash POS (`finalize_offline_cash_sale_v1`). |
| **Phase 1** | **Barcode Generation & Label Printing** | Missing entirely (only DB uniqueness trigger `products_base_org_barcode_idx` existed) | **Implemented & Verified** | `barcode.ts` (EAN-13 & Code 128, ZXing round-trip verified), `barcode-labels.ts` (thermal rolls + A4 sheets), `/stock/barcodes` studio, `ProductForm` EAN-13 generator, en/si/ta labels. |
| **Phase 1** | **Complete Stocktaking System** | Missing entirely (backend `inventory_reconciliation_audit` & `stock_logs` exist) | **Implemented & Verified** | `stocktake.ts` + `/stock/stocktake` workspace: barcode count scanning, live concurrent-sale movement detection, safe delta adjustments (`stock_in`/`stock_out`/`write_off`), recount workflow, owner/manager approval, role-gated CSV export, en/si/ta labels. |
| **Phase 2** | **Multi-Branch Architecture** | Missing entirely | **Pending** | Needs org-level branch entity, branch switching, branch-scoped sales/stock/expenses/numbering, preserving zero-config single-shop mode. |
| **Phase 2** | **Multi-Warehouse Inventory** | Backend available, frontend missing | **Implemented & Verified** | Wired `/stock/transfers` Locations & Custody Reconciliation tabs to deployed `inventory_locations`, `inventory_location_balances`, and `get_inventory_location_reconciliation`. |
| **Phase 2** | **Stock Transfer Workflow** | Backend available, frontend missing | **Implemented & Verified** | Wired `/stock/transfers` Transfers tab to deployed `create_inventory_transfer_draft`, `dispatch_inventory_transfer`, `mark_inventory_transfer_in_transit`, `receive_inventory_transfer`, and `cancel_inventory_transfer` RPCs. |
| **Phase 3** | **Complete Procurement Lifecycle** | Partially implemented | **Pending** | `/suppliers` + `purchase_orders` / `purchases` / `purchase_order_receipts` / `purchase_receipt_invoices` exist; needs full PR → PO → GRN → Invoice → Payment → Return UI & wiring. |
| **Phase 3** | **Import & Shipment Management** | Backend available (general + textile), frontend textile-only | **Pending** | Live DB has `purchase_shipments`, `purchase_shipment_lines`, `purchase_shipment_command`, `get_purchase_shipment`, and `textile_import_shipments`. |
| **Phase 4** | **Accounting Engine (GL)** | Backend available, frontend missing | **Pending** | Live DB has `ledger_accounts`, `journal_batches`, `journal_lines`, `initialize_general_ledger`, `post_general_ledger_journal`, `get_general_ledger_trial_balance`, immutability triggers. |
| **Phase 4** | **Financial Statements** | Partially implemented | **Pending** | `/reports` & `/vat` exist; needs GL-backed P&L, Balance Sheet, Cash Flow, Trial Balance, Customer/Supplier Aging. |
| **Phase 4** | **Banking & Reconciliation** | Partially implemented | **Pending** | `/banking` & `/banking/pos-routing` handle accounts, transfers, cheques; needs bank statement import & reconciliation workflow. |
| **Phase 5** | **Professional Quotation Management** | Partially implemented (WhatsApp quote text only) | **Pending** | Needs persisted quotations, numbering, validity, revisions, PDF/WhatsApp, convert to order/invoice. |
| **Phase 5** | **Sales Order Management** | Missing entirely | **Pending** | Needs customer sales orders, reservation, partial fulfillment, delivery order, invoice conversion. |
| **Phase 5** | **Instalment Management** | Missing entirely | **Pending** | Needs deposit, schedules, due dates, partial payments, overdue tracking, statements. |
| **Phase 5** | **Online Orders & COD** | Missing entirely | **Pending** | Needs order intake, courier tracking, COD reconciliation, return restock. |
| **Phase 5** | **General Wholesale Management** | Partially implemented (textile + `customer_product_prices`) | **Pending** | Extend `customer_product_prices`, tier pricing, MOQ, unit conversions, credit terms across retail sectors. |
| **Phase 6** | **Customer Loyalty** | Missing entirely | **Pending** | Needs membership, points earn/redeem, tiers, return point reversal, consent preferences. |
| **Phase 6** | **Human Resource Management** | Partially implemented (`/workforce` HVAC-focused) | **Pending** | Extend employee profiles, attendance, leave, shifts, payroll, payslips, advances with strict salary privacy. |
| **Phase 6** | **Commission Management** | Partially implemented (`textile_commission_policies`, `textile_commission_entries`) | **Pending** | Generalize textile commission foundation to multi-sector sales/profit/collection commissions. |
| **Phase 7** | **Restaurant & Café Sector** | Missing entirely | **Pending** | Dedicated isolated sector: menu, modifiers, tables, KOT/KDS, split bills, recipe costing, wastage. |
| **Phase 8** | **Manufacturing & Production** | Missing entirely | **Pending** | Independently enabled module: BOM, production orders, material consumption, WIP, yield, costing. |
| **Phase 9** | **AI Business Assistant** | Missing entirely | **Pending** | Permission-aware assistant backed strictly by deterministic DB queries; confirmation required for writes. |
| **Phase 10** | **Global UI/UX & i18n** | Partially implemented (en/si complete, ta baseline debt) | **Ongoing** | All new modules ship with English, Sinhala, and Tamil translations (no English placeholders). |
| **Phase 11** | **Persistent Auth, Offline & Security** | Implemented (`65f7fca`, `4bde419`, RLS hardening) | **Implemented — Preserve & Verify** | Never regress persistent login, IndexedDB offline cash POS, or multi-tenant RLS. |
| **Phase 12** | **Industry Regression & Release** | Ongoing per phase | **Ongoing** | Automated `npm run verify` + browser QA per phase; production promotion requires owner approval. |

---

## 2. Phase Execution Log

### Phase 1A — Barcode Generation & Label Printing
- **Status:** Completed & Verified
- **Commit SHA:** `e3b796701e721d96cf000ff6fad7d86c0e9ecaee`
- **Preview URL:** https://subjects-fxba7qvpa-nexuserp.vercel.app (`dpl_Es3ET2XtUks6HqBjVwnjdfrSPHyM`, READY)

### Phase 1B — Complete Stocktaking System
- **Status:** Completed & Verified
- **Commit SHA:** `e3b796701e721d96cf000ff6fad7d86c0e9ecaee`
- **Preview URL:** https://subjects-fxba7qvpa-nexuserp.vercel.app (`dpl_Es3ET2XtUks6HqBjVwnjdfrSPHyM`, READY)

### Phase 2 — Multi-Warehouse Inventory & Stock Transfer Workflow
- **Status:** Completed & Verified (80/80 test files, 465/465 tests, 0 lint/type errors, 69 routes built)
- **Files Created / Modified:**
  - `lakbiz/app/src/lib/inventory-transfers.ts` & `lakbiz/app/src/lib/inventory-transfers.test.ts`
  - `lakbiz/app/src/lib/supabase/inventory-transfers-client.ts`
  - `lakbiz/app/src/components/stock/transfers-workspace.tsx`
  - `lakbiz/app/src/app/stock/transfers/page.tsx`
  - `lakbiz/app/src/lib/nav-sections.ts` & `lakbiz/app/src/lib/auth/shop-shell-routes.ts`
- **Database Changes:** None required — reuses existing deployed `inventory_locations`, `inventory_location_balances`, `inventory_transfers`, `inventory_transfer_lines`, and all 6 transfer/reconciliation RPCs.
- **Next Phase to Resume From:** **Phase 3 (Procurement & Import Shipments)** and **Phase 4 (General Ledger Accounting UI wired to deployed `ledger_accounts`, `journal_batches`, `journal_lines`, `get_general_ledger_trial_balance`)**.
