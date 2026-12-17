# Security and migration review

## Scope and evidence

The linked Supabase project is `nexus-erp` (`zestppstpwjxriwcuykc`). The project reported healthy on 17 December 2026. The review used read-only metadata queries, migration history and Supabase advisors. No live rows or permissions were changed. No customer credentials were used for testing.

RLS is enabled on the inspected organization, membership, subscription and base transaction tables. The `products`, `sales`, `sale_lines` and `job_items` views intentionally use owner privileges to mask financial fields. Their definitions include organization membership or role predicates. Changing them to invoker views without testing would risk exposing costs or breaking access. Advisor findings still require review, including eight security-definer views and 81 authenticated security-definer function warnings. The inspected functions had no anonymous execution privilege. Leaked-password protection was reported disabled. Storage had no buckets or object policies in the inspected project.

The inspected tables and views have broad anonymous grants, and several tables have excessive truncate, reference and trigger grants. RLS limits ordinary row access where enabled. Table grants still warrant reduction. Some authorized direct write policies and legacy synchronization paths remain. They require a separate compatibility and authorization review before tightening financial writes.

## Proposed migration order

1. Reconcile the live migration ledger with the repository by comparing SQL definitions and schema state. The live ledger has 86 entries and the local tree has 124 migration files. Names and timestamps differ. Name mismatches alone do not prove a migration is missing. Do not run a blanket migration push.
2. Review `20261216000001_grocery_category_review.sql` and `20261216000002_product_identifier_guard.sql` against the target schema and existing identifier collisions. Resolve collisions through owner review before enabling uniqueness enforcement.
3. Review `20261217000001_pos_catalogue_details.sql` with the current POS and offline sync paths. Validate role-specific price visibility and the scoped catalogue lookup using two isolated test organizations.
4. Review `20261217000002_subscription_expiry.sql` against existing trial and active subscriptions. Confirm that any active account with no period end is intended to remain writable. Test expiry boundaries and server-side denial.
5. Review `20261217000003_restrict_private_table_grants.sql`. It removes anonymous access to the listed private resources and removes truncate, reference and trigger rights from authenticated clients. Existing authenticated row privileges and the view definitions remain unchanged. The local SQL test checks these grants in an isolated database.

## Release gate

Obtain owner approval for the exact migrations and production release. Confirm the target project and a restorable backup or point-in-time recovery window first. Record current grants, policies, function definitions and migration history. Rehearse the reviewed SQL in a separate environment with representative sanitized data and actual authenticated roles. Test two tenants, owner, manager, cashier, read-only and platform admin access, as well as checkout, returns, stock, offline replay and all supported sectors.

After rehearsal, apply only approved migrations in order, using the normal migration history mechanism. Compare the resulting schema and grants, run smoke tests and monitor errors. Restore the captured grants or definitions if a permission change breaks a workflow. Use the approved backup and recovery procedure for data recovery. Do not manually mark unrelated migrations as applied.

## Remaining risks

The local tests do not establish end-to-end tenant isolation in the hosted database. Direct legacy writes, synchronization replay and atomic transaction enforcement need further review before permissions can be tightened safely. Review privileged functions individually for caller authorization and fixed search paths. Enable leaked-password protection after confirming plan availability and user impact. Verify backup retention and a restore rehearsal with the project owner.
