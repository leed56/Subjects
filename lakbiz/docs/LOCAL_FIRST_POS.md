# Local-first grocery POS

## Scope

The Pro grocery POS saves eligible walk-in cash sales to IndexedDB before showing a provisional receipt. The regular checkout remains available for other tenders, customer accounts, held bills and tracked inventory when online. The generic offline page supports keyboard barcode scanners and product search. Phone camera scanning remains in the online POS.

The cashier must first sign in online on the device. A verified Pro grocery account downloads a limited catalogue with selling prices and quantities. Offline access lasts up to eight hours, bounded by the subscription expiry. The catalogue is refreshed periodically while the app is open and no local bills are pending.

## Posting and recovery

The local queue retains each sale and its stable ID until the server confirms it. The app retries while an eligible account is signed in and the app is open. Reopening the app and signing in as the original user resumes pending work. An app or browser that is fully closed cannot sync in the background.

The Supabase function uses the existing atomic sale finalizer, checks membership and active write access, and preserves the recorded occurrence time. It accepts offline sale times up to seven days old and up to five minutes ahead of the server clock. Server creation times remain the posting times. A stock conflict, expired access or invalid time can require owner review. Check the official bill and stock before retrying. Do not clear browser data while bills are pending.

Cash-shift closure checks pending bills on the current device. Other devices must be checked separately. Earlier offline bills with a separate customer payment are retained for owner reconciliation after the bill posts. Verify the customer ledger before recording a payment or marking the reminder reviewed.

## Device safety

Use a trusted, dedicated device. Browser storage is not encrypted by this app. Locking the offline page or signing out removes the local access grant while preserving pending bills. Anyone with access to the browser profile may be able to inspect its storage. Clearing site data, private browsing, storage eviction or device loss can destroy unsynced bills. Keep the device available until all bills are confirmed.

Inventory on another device can change while offline. A local reservation protects against overselling within the same browser profile. The server remains authoritative across devices and can reject a sale for insufficient stock. Review blocked sales with the owner. Do not collect cash a second time.

## Rollout

1. Test the migration and application against a separate Supabase staging project with a Pro grocery account and a cashier account.
2. Apply `20261217120000_offline_cash_sale_time.sql` after the existing migrations. It adds the offline RPC and leaves the online RPC unchanged.
3. Deploy the app after the migration. Confirm the deployed base path is `/lakbiz` and HTTPS is available.
4. On a trusted PC, sign in online, open POS and allow the catalogue to finish saving. Install the PWA if desired. Disconnect, reload, scan a simple item, save a cash sale and print the provisional receipt.
5. Reconnect, keep the app open, and verify exactly one official invoice, the occurrence time, stock movement and cash-shift totals. Repeat with two tabs and a stock conflict. Check sign-out, another user, expired access and browser restart.

Do not roll back the application or remove the RPC until all devices have synced or reconciled their pending bills.

## Local checks

Run `npm run verify`, `node scripts/qa-local-pos-pwa.mjs`, and `node scripts/qa-offline-pos-sql.mjs` from `lakbiz/app`. The SQL test runs in an isolated PostgreSQL runtime with the existing v3 finalizer stubbed. It exercises the new wrapper and its authorization, time, replay and inventory guards. The browser smoke test uses a local fixture. Set `LAKBIZ_TEST_URL` to a local production build URL ending in `/lakbiz` to check the Next.js service worker and offline startup as well. Neither test posts to production Supabase.
