# LakBiz audit fixes

## Scope

This branch addresses the 17 December screenshot and source audit. Changes are local to the isolated worktree. No production records, accounts, deployments or Supabase settings were changed.

## Changes

- Verify a staff account belongs to the requesting shop before changing its password. Protect owner accounts and reject failed or unassigned membership lookups. Add regression tests.
- Check effective subscription expiry in privileged team, notification and reminder endpoints. Reject unverified bulk messaging access.
- Align settings, team, customer, supplier, expense and POS controls with write access. Show the POS restriction reason and describe USB input accurately.
- Add database policies for expense and organization updates and guards to 14 privileged write functions. Revoke anonymous access to eight tenant views while retaining signed-in access.
- Display fractional rupees and use recorded general expenses in income-tax estimates. Keep job-linked expenses separate to avoid counting them twice. Hide the expense-based estimate when expenses cannot be loaded.
- Clarify plan expiry, SMS configuration versus verified delivery, and incomplete inventory cost values.

## Verification

Run the following commands from `lakbiz/app` after installing dependencies with `npm ci`.

```text
npm run qa:view-only:sql
npm run lint
npm run typecheck
npm run test -- --maxWorkers=2
npm run build
```

The SQL check uses an isolated in-process PostgreSQL database. It exercises expiry policies, anonymous view access and the 14 guarded functions with an expired subscription. Its schema contains placeholders for the full application tables. Full authorization and business behavior still require testing against a staging copy of the actual schema.

The local SQL check, type check, production build and all 372 tests passed. Lint completed with six warnings and no errors.

## Release and remaining checks

1. Check which code is deployed and restrict team mutations if the vulnerable version is live. Review the account fix promptly.
2. Back up the database. Reconcile the live migration ledger with the repository before applying anything. The reviewed live ledger and local migration names differed.
3. Review the subscription expiry migration `20261217000002` and the new migrations `20261217074431` and `20261217081013` in dependency order. Confirm all referenced functions, tables and views exist in the target schema. Test the full migration sequence in staging.
4. In staging, test active and expired shops using owner, manager, cashier and data-entry accounts. Check cross-shop account handling, expense and settings writes, POS checkout, returns and credit notes, reports and read-only access. Test rollback and recovery before a production release.
5. Review remaining Supabase security advisories individually, including authenticated security-definer functions and views. Enable and verify leaked-password protection in the Supabase authentication settings where available. The changes on this branch do not close every advisory.
6. Have the shop review the two missing product costs, the inactive item with stock and suspect categories. Verify SMS delivery and physical scanner input on approved test devices. Confirm tax registration and rates with the shop's accountant.

The live shop data was left unchanged. No production migration or deployment was performed.
