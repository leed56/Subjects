# LakBiz release handover — 17 December 2026

## Release status

The changes are on `codex/mobile-pos-scan-cart-20261127` in `leed56/Subjects`. The application is in `lakbiz/app` and SQL files are in `lakbiz/supabase/migrations`. The local working repository is `C:\subject`. Existing untracked local files were left in place. No production promotion, live migration or customer transaction was performed.

**Release approval is pending.** The hosted database has not received the proposed migrations. Complete the isolated authenticated checks and the approval gates below before a production release.

## Task record

Each commit link contains its complete changed-file list and diff. Paths below identify the main inspected or modified areas. Preview links identify the corresponding Vercel deployment, which may use the shared Supabase project. Use the login page or anonymous demo for inspection and avoid real business transactions.

### 12.7.2 — Grocery category review

**Implemented and verified locally.** Existing category assignment could rely on broad name matching. Added conservative suggestions, review and explicit approval with audit records. Uncertain items remain for review. Owner/manager authorization is enforced by the proposed SQL. Main areas: `src/app/stock/page.tsx`, `src/components/stock/grocery-category-review.tsx`, `src/lib/grocery-category-review.ts`, report department mappings and `src/lib/store/app-store-provider.tsx`. Tests covered classification, permissions and migration behavior. The database migration requires approval.

[a4c3e4b](https://github.com/leed56/Subjects/commit/a4c3e4be7f939d6fac1002854a9dbc654afb1c4b) · [Preview](https://subjects-n2fqle09z-nexuserp.vercel.app/lakbiz/stock)

### 12.7.3 — Product form and identifiers

**Implemented and verified locally.** Validation and identifier checks differed across form and save paths. Added required-field and category validation, duplicate SKU and barcode checks, and a database guard for concurrent writes. Main areas: `src/components/product-form.tsx`, `src/lib/product-form-validation.ts`, stock and store actions, and the identifier migration. Browser checks covered creation, invalid fields and duplicate warnings. Existing collisions require owner review before applying the migration.

[349472e](https://github.com/leed56/Subjects/commit/349472eb34e1d355bb4f2fd07ff377371f4f8310) · [Preview](https://subjects-guqtmrfxr-nexuserp.vercel.app/lakbiz/stock)

### 12.7.4 — Units and package sizes

**Implemented and verified locally.** Package size and selling unit were easy to confuse. Added shared unit handling and clearer quantity labels in stock and POS. Main areas: `src/lib/product-units.ts`, stock and `src/components/sales/atomic-retail-sales-page-v2.tsx`. Unit tests and browser checks passed.

[af18e74](https://github.com/leed56/Subjects/commit/af18e7457df46f544c8dae75d2bb67c76ec1ef2e) · [Preview](https://subjects-qnn1cft8i-nexuserp.vercel.app/lakbiz/sales)

### 12.7.5 — Duplicate catalogue review

**Implemented and verified locally.** Similar names and identifiers needed review without merging distinct variants automatically. Added catalogue integrity review with variant-aware checks. Main areas: `src/components/stock/catalogue-integrity-review.tsx`, `src/lib/catalogue-integrity.ts` and stock. Regression tests and the local browser check passed. Owner decisions remain necessary for ambiguous products.

[25c3cc9](https://github.com/leed56/Subjects/commit/25c3cc9431b8dad45c2f1db3c89df46d2f2f3947) · [Preview](https://subjects-jo8q8isgx-nexuserp.vercel.app/lakbiz/stock)

### 12.7.6 — Valuation and movements

**Implemented and verified locally.** Clarified stock valuation and rejected excessive stock movements. Main areas: `src/lib/inventory-valuation.ts`, stock and store actions. Valuation tests and browser checks passed. Historical reconciliation against physical counts and all hosted movements remains pending.

[0fc9641](https://github.com/leed56/Subjects/commit/0fc9641d1d011b5ac07a16c368d247d229108779) · [Preview](https://subjects-6cjm51q7l-nexuserp.vercel.app/lakbiz/stock)

### 12.8 — POS search and transaction guards

**Implemented and verified locally.** Large default product grids and ambiguous barcode matches slowed checkout. Search now comes first, browsing is explicit, and ambiguous suffix matches require selection. Added a synchronous checkout lock and a scoped catalogue update boundary. Main areas: `src/lib/pos-barcode-match.ts`, `src/lib/supabase/pos-catalogue-details.ts`, grocery dashboard and atomic POS. Local browser checks covered desktop browse and mobile search to cart. The proposed catalogue RPC and its role checks passed isolated SQL tests. Hosted authenticated checkout, concurrent payment and offline replay still need staging verification.

[ee6a161](https://github.com/leed56/Subjects/commit/ee6a1619d786a964246298abcbb2525ca8fde378) · [3cdb0f8](https://github.com/leed56/Subjects/commit/3cdb0f868fecbfe07589bc59737d386e95af8ce5) · [Preview](https://subjects-2zsz9ixaz-nexuserp.vercel.app/lakbiz/sales)

### 12.9 — Bills and customers

**Implemented and verified locally.** Invoice actions and printing were hard to find. Added clear row actions and a print path while preserving issued invoice history. Main areas: `src/app/bills/page.tsx`, `src/app/bills/[id]/page.tsx`, `src/components/bills/bill-row-actions.tsx`. Reviewed customer filtering, empty states, export and partial-payment handling. Browser checks passed on desktop and mobile. Hosted financial correction and settlement require isolated authenticated validation.

[a55b5dd](https://github.com/leed56/Subjects/commit/a55b5dd8d056c0dc48ff58956196d7d13e011b48) · [Preview](https://subjects-in67jnqeq-nexuserp.vercel.app/lakbiz/bills)

### 13 — Subscription and trial expiry

**Implemented and verified locally.** Expiry could leave a trial or paid period writable. Added a shared effective status and proposed server enforcement. Main areas: `src/lib/subscription/can.ts`, `src/lib/subscription/subscription-provider.tsx` and the expiry migration. Boundary tests, isolated SQL checks and mobile browser checks passed. Existing active subscriptions with no period end remain active. Confirm that policy with the owner before applying SQL.

[3726bf8](https://github.com/leed56/Subjects/commit/3726bf81e63dad722bba1b795b5f648ae909dc33) · [Preview](https://subjects-2vlv8ve9n-nexuserp.vercel.app/lakbiz/sales)

### Global dashboard and reporting

**Implemented and verified locally.** Corrected Sri Lanka day boundaries, category remainders, historic category handling and issued-credit-note adjustments. Charts distinguish invoice count and signed values, and missing cost remains unavailable. Main areas: `src/lib/dashboard/retail-intelligence.ts`, `src/components/dashboard/grocery-command-center.tsx`, `src/lib/supabase/return-accounting-client.ts`. Unit tests and a local browser fixture at 1440, 1024, 768 and 390 pixels passed, including sidebar persistence. Authenticated cloud accounting remains unverified.

[7e4164d](https://github.com/leed56/Subjects/commit/7e4164d19de3f57ad736fadd917162ef55d44e08) · [Preview](https://subjects-5ab3uafxw-nexuserp.vercel.app/lakbiz/dashboard)

### 14 — Security and database

**Implemented and verified locally for the proposed grant change.** The read-only review found broad anonymous grants, excessive table privileges and differences between migration histories. Added a scoped grant migration and isolated SQL test. See `docs/SECURITY_AND_MIGRATION_REVIEW_20261217.md` and `lakbiz/supabase/migrations/20261217000003_restrict_private_table_grants.sql`. Live RLS and role enforcement require authenticated rehearsal. Eight definer views and 81 authenticated definer-function warnings need individual review. Leaked-password protection was disabled. No live grants or data were changed.

[9584a52](https://github.com/leed56/Subjects/commit/9584a520267a7548c5889c39804f39e2bbb0780f) · [Preview](https://subjects-3exskfute-nexuserp.vercel.app)

### Multi-industry regression

**Implemented and verified for local demo workflows.** Added `scripts/qa-sector-workflows.mjs` and fixed pre-existing loading stalls in Reports, Textile POS, scheduling and cloud-backed tools. The browser check creates isolated local items, exercises cart selection for retail sectors and checks dashboard, bills, customers, reports and sector routes. It also checks the sign-in message where a cloud workspace is required. Grocery, pharmacy, electronics, mobile, electricals, spare parts, footwear, textile, HVAC and vehicle workspaces are covered. Textile roll checkout, wholesale settlement, vehicle sales and HVAC job writes require authenticated test organizations and remain pending. Existing textile and retail domain tests ran in the verification pipeline.

[b25492c](https://github.com/leed56/Subjects/commit/b25492c4f0bb5a39d210e1fc94ee5b397018b04b) · [Preview](https://subjects-i7r03gklh-nexuserp.vercel.app/lakbiz/login) passed an isolated browser check for login, local demo item creation and POS cart selection. All API requests and external requests were blocked in that browser.

### Messaging configuration guard

**Implemented and verified locally.** The message status route attempted to construct a Supabase client when local configuration was absent. The route now returns a safe unavailable response. Tests cover missing configuration and authenticated access.

[8952595](https://github.com/leed56/Subjects/commit/895259517e8d574dfcd22761ce428211f700da23) · [Ready preview](https://subjects-r9ip40xoe-nexuserp.vercel.app/lakbiz/login) passed the isolated login and cart smoke check.

## Vercel and public routes

The Vercel project is `subjects`, linked to the requested Git repository. Preview builds on the feature branch are ready. The Vercel production deployment is `fb1f6a1aae66829e41703a34ec3550fbee1fee1b` on `codex/void-scanner-test-bill-20261126`. Its root aliases returned HTTP 200. Its `/lakbiz` route returned 404. The public [disruptive.lk/lakbiz](https://disruptive.lk/lakbiz) and its login route returned HTTP 200 and exposed build marker `7e4164d19de3f57ad736fadd917162ef55d44e08` during this review. The public path therefore serves a different build from the Vercel production target. Its routing was not exposed by the project route list and needs owner confirmation. No promotion was performed here. The separate `lakbiz.disruptive.lk` domain was unverified and did not resolve.

The application uses Next.js with base path `/lakbiz` and the default Next build. Vercel's connector did not expose the configured root-directory setting, so confirm `lakbiz/app` in project settings before release. Environment metadata lists Supabase URL and anonymous key for production, preview and development, plus the service role key for production and preview. Public assets from `disruptive.lk/lakbiz` referenced Supabase project `zestppstpwjxriwcuykc`. The connector did not disclose the preview environment URL value. Verify preview and production associations in Vercel before any authenticated testing. No secret values were copied into this document.

## Database release gate

The linked Supabase project `nexus-erp` was healthy. The live migration ledger had 86 entries versus 124 local files at review time. Migration names and timestamps differ, so reconcile definitions and actual schema before applying anything. Do not run a blanket migration push.

1. Confirm the target and a restorable backup or point-in-time recovery window. Capture migration history, grants, RLS policies and function definitions.
2. Rehearse `20261216000001_grocery_category_review.sql`, `20261216000002_product_identifier_guard.sql`, `20261217000001_pos_catalogue_details.sql`, `20261217000002_subscription_expiry.sql` and `20261217000003_restrict_private_table_grants.sql` in a separate environment, in that order after checking dependencies. Resolve identifier collisions with the owner.
3. Test two isolated tenants and owner, manager, cashier, read-only and platform admin roles. Cover atomic sale, retries, stock, returns and financial settlement, offline replay, textile rolls and wholesale, vehicle sales and HVAC. Validate new grants and subscription expiry at boundaries.
4. Obtain owner approval for the exact migrations and release. Apply only reviewed migrations with the migration ledger, compare schema and grants, smoke test and monitor. If a permission change fails, restore captured definitions or grants under the approved rollback plan. Use the verified recovery procedure for data recovery.

## Verification limits

`npm run verify` ran lint, typecheck, translation parity, Vitest and the production build. The latest run passed 362 tests in 64 files, with six existing lint warnings and the existing Tamil translation baseline debt. Local Supabase credentials were absent. The messaging status endpoint now handles that state. Browser requests outside the local origin and mutation requests were blocked. Browser demo changes stayed in isolated browser storage. Hosted authenticated workflows and backup restoration have not been verified. No live customer, stock or financial records were changed.

Run `node scripts/qa-sector-workflows.mjs` against the local build at `http://localhost:3211/lakbiz` for the nine sector checks. Run `node scripts/qa-preview-smoke.mjs <preview-origin> <full-commit-sha>` for the anonymous preview smoke check. The preview script blocks API requests, external origins, WebSockets and mutations. It checks the build marker, login, local demo item creation and POS cart selection.
