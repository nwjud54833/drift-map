# DriftMap database access and independent security release

## 16 December 2026 · standalone security release deployed

[PR 22](https://github.com/nwjud54833/drift-map/pull/22) merged as `2e1fbcdad4cb5fd5377e5ca057118a738dc0d851`. Vercel deployment `dpl_2XtKBDeMUVA1V25csw5kTqeCHqtm` was READY. Live health returned HTTP 200, connected and that SHA. Only migration eight shipped. The commercial migration requires separate approval.

- A non-promoted Vercel production-context build ran PrismaPg in read-only transactions with the existing runtime and migration URL selection. Both matched the linked database's migration fingerprint and reported postgres as login and effective owner with full CRUD on 12 tables. This is a privileged application identity. Tenant isolation still depends on server authorization. No public diagnostic route was added.
- The Supabase Data API is enabled for public and graphql_public. After deployment all 12 public tables had RLS enabled. The three API roles had no effective table rights. No explicit column privileges, PUBLIC relation privileges or permissive table or sequence defaults for the owner remained. The eight applied migration checksums matched the original local SQL bytes.
- A DPAPI CurrentUser snapshot taken at 07:56:48 UTC restored in memory. All 12 tables matched before and after the isolated hotfix. After deployment all 11 application table digests matched the snapshot. The migration ledger advanced as expected. Refresh the recovery point before the commercial migration.
- Chrome confirmed both OAuth provider redirects and callback URLs, signed-out session behavior, workspace and diff API denials, and local comparison persistence after reload. Full provider sign-in and authenticated cloud writes still require a designated test account.

## Historical preflight · 15 December 2026

The following records the original findings and procedure against `430be54d961e4e3645a33e7d6b035ca0e53f3cf3`. The results above supersede its original identity hold. Do not replay the hotfix.

The first release should ship the [existing-table hotfix SQL](../prisma/migrations/20261215003000_private_application_tables/migration.sql) alone from production main. The [commercial migration SQL](../prisma/migrations/20261215010000_saas/migration.sql) requires separate approval. These files are the complete proposed SQL. The seven prior migration files are unchanged and were checked against the seven applied checksums. Do not deploy this whole working directory as a hotfix. The production build runs all pending migrations.

## Evidence and limits

- The linked Supabase production project runs PostgreSQL 17.12. Read-only catalog queries used `supabase_read_only_user` as both current_user and session_user. It inherits pg_read_all_data and monitoring rights, has BYPASSRLS, and cannot create in public or write application tables. A final read still found seven applied migrations, twelve tables without RLS and zero browser DML grants.
- The owner of all twelve tables is `postgres`. It has BYPASSRLS, schema USAGE and CREATE, table CRUD, REFERENCES and TRIGGER. It inherits anon, authenticated, service_role, authenticator, pg_database_owner, pg_read_all_data, pg_monitor, pg_signal_backend, pg_create_subscription and supabase_privileged_role with transitive monitoring permissions. Membership is directional. None of the three API roles inherits any other role, can create in public, is superuser or can become the owner. Only service_role among the three bypasses RLS. PUBLIC and all three roles have public schema USAGE. Retain USAGE to avoid breaking other services.
- There were no explicit column ACLs, no PUBLIC relation grants, no policies, no forced RLS, no public sequences or public functions, no app triggers, and no public tables in supabase_realtime. Table-level REFERENCES extended to the 79 existing columns. No user-facing schema changes were made. The public schema can be created into by the database owner and postgres among ordinary roles. Six managed event triggers were observed for API schema reloads and extension management. Their configuration is untouched.
- App dependencies use [PrismaPg](../lib/db/prisma.ts) and [Auth.js](../auth.ts), not direct client-side Supabase CRUD. Authentication, user sessions, workspace ownership, scoped grants and server-side staff checks must continue to gate requests. Table owners bypass RLS. The application remains responsible for cross-customer isolation.
- **REST**: both browser roles lack SELECT, INSERT, UPDATE and DELETE on all twelve tables. Schema USAGE alone does not allow rows. No direct CRUD path was established. `TRUNCATE`, `TRIGGER`, `REFERENCES` and `MAINTAIN` were real PostgreSQL grants. They do not prove the browser can execute arbitrary SQL through PostgREST. No destructive API probe was performed.
- **GraphQL and RPC**: no public or GraphQL schema views or materialized views, no dependent views on these tables, no public routines, no catalog-linked application routines and no accessible definer function with a direct quoted application-table reference were found. The callable graphql_public.graphql invoker is a placeholder and pg_graphql was absent. No evidence of exposed customer rows. The PostgREST exposed-schema override was absent from database role settings. Check the external Data API schema list in the Supabase dashboard before release. HTTP access as real anonymous and signed-in clients, external schema configuration and arbitrary dynamic SQL cannot be certified by these catalog checks.
- [PostgreSQL RLS](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) does not protect table-wide operations such as TRUNCATE and REFERENCES. [Supabase grants and RLS](https://supabase.com/docs/guides/api/securing-your-api) are separate controls. The SQL removes privileges as well as enabling default-deny RLS. No new client policies are required.

## Permission matrix

Before → after. X means TRUNCATE, REFERENCES, TRIGGER and MAINTAIN only. – means no table or column rights. All means the owner retains full rights. Read means the trusted Supabase audit identity retains SELECT via pg_read_all_data plus BYPASSRLS. The first twelve before values are production observations. X* is what the previous pending migration would inherit from the production owner's defaults. Those 15 tables do not yet exist in production. The after values for API roles, PUBLIC and the equivalent owner were verified on local PostgreSQL 17.12. The hosted audit identity's after column is expected from existing role attributes. No production grant was changed.

| Table | RLS | anon | authenticated | service_role | PUBLIC | postgres owner | audit role |
|---|---|---|---|---|---|---|---|
| User | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| Account | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| Session | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| VerificationToken | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| UserProfile | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| EarlyAccessRequest | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| Workspace | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| ContractSnapshot | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| PayloadSample | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| ContractDiff | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| ContractChange | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| \_prisma_migrations | Off → On | X → – | X → – | X → – | – → – | All → All | Read → Read |
| Plan | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| Subscription | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| CustomerOverride | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| SubscriptionHistory | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| UsagePeriod | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| UsageCounter | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| UsageEvent | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| RateBucket | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| AccessGrant | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| StorageEntry | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| AdminRole | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| AdminAudit | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| BillingCustomer | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| Checkout | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |
| PaymentEvent | On → On | X* → – | X* → – | X* → – | – → – | All → All | Read → Read |

For **every row above**, runtime, pool and migration identities have unknown direct production results. When the effective role is postgres the owner column applies. A different runtime without a specific policy or RLS bypass could lose ordinary reads and writes. The migration checks ownership first. The disposable role dm_app_owner had login and effective identity dm_app_owner, BYPASSRLS, no superuser rights, and CRUD, REFERENCES and TRIGGER on every table. The role dm_public_probe inherited no privileges, isolating PUBLIC grants. A separate inherited-grant fixture caused the migration to refuse an unexpected grant.

## Defaults and future migrations

Before hardening, postgres had the X table defaults above in public, no corresponding global API grant, and no application API grants on sequences or functions in its schema defaults. The managed supabase_admin role has separate public defaults including CRUD for clients. Do not run DriftMap migrations as supabase_admin. Do not change managed defaults. The hotfix scopes default ACL changes to the executing owner in the current schema. It changes no other owner's defaults. This affects future objects created by that owner in that schema, so verify any future non-DriftMap use separately.

The migration refuses unexpected inherited and global table or sequence grants. PostgreSQL [schema defaults cannot subtract global grants](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html). The built-in PUBLIC EXECUTE on routines is intentionally not changed globally. Every new function must explicitly revoke EXECUTE within its creation transaction. The pending migration does this for dm_new_customer(), dm_track_storage() and dm_row_bytes(jsonb). They run as invoker. New tables must enable RLS and deny API grants before commit. Future migration reviews must check for views, functions and changed defaults. The opt-in suite fails on unexpected tables, exposed views and callable routines in the test schema.

## Identity gate and narrower runtime proposal

Vercel production metadata showed sensitive DATABASE_URL, no production DATABASE_URL_UNPOOLED, and no subsequent URL update since the inspected build. [Migration selection](../scripts/migrate-on-vercel.mjs) falls back to DATABASE_URL, and [PrismaPg](../lib/db/postgres-adapter.ts) uses DATABASE_URL with no configured role override. postgres was the observed writer of application-shaped statements in aggregate statement statistics. Historical Prisma migration writes were not attributable in retained statistics. Ownership, health and statement correlation do not prove session_user or current_user on the deployed pool.

In trusted contexts with the original credentials securely injected, run these independently from frontend. The [identity probe](../scripts/check-db-identity.ts) loads no env files and runs a read-only transaction. It prints identities, inherited memberships and aggregate permissions only. Never put its result on a public route.

```sh
npx tsx scripts/check-db-identity.ts runtime
npx tsx scripts/check-db-identity.ts migration
```

Compare both role names and the expected schema, table counts and role flags. Require ownership of all existing relations by the migration principal and CREATE in the intended schema. Require app access to all necessary rows after RLS, accounting for the invoker triggers. Stop on a mismatch. Vercel's masked secret is unavailable to this local session. Obtain evidence in an authorized server context before changing production. Do not convert secrets to readable settings or expose connection strings.

If runtime is postgres, proposed separate change for approval only: use a non-owner server login with no BYPASSRLS, role creation, schema CREATE, API-role inheritance, administrative memberships or access to migration history. Keep ownership and migrations on a separate trusted direct/session connection. Define app-only RLS policies and explicit per-operation grants for the runtime. Include the trigger writes to Subscription and StorageEntry and execution of dm_row_bytes. Restrict audit/history to the required insert and read paths. Separate administrative writes from regular runtime credentials if stronger isolation is needed. Rehearse with the actual new identity before switching. No login, password, policy or connection change for this proposal is included.

## Reproduction and verification

Run only on a newly initialized, empty loopback PostgreSQL 17 cluster, with PGHOST=127.0.0.1, a dedicated port and PGDATABASE=driftmap_test. Run [fixture SQL](../tests/integration/supabase-acl-fixture.sql) via psql with ON_ERROR_STOP as the disposable cluster administrator. Do not run the fixture on Supabase or reuse a real account. It creates test-only roles. Authenticate dm_app_owner locally and target database and schema driftmap_test via TEST_DATABASE_URL. Use the same port, no other URL options, and set DRIFTMAP_TEST_DATABASE_CONFIRMATION=I_VERIFIED_EMPTY_NON_PRODUCTION. Keep the application URL distinct and local. Run from frontend with VERCEL and VERCEL_ENV unset.

1. Run `node tests/integration/setup-db.mjs`, then `npm run verify:db-auth`. The Auth.js adapter generates the actual user ID. The smoke script now uses the returned ID for both the workspace and cleanup.
2. Set RUN_DB_TESTS=1 and DRIFTMAP_TEST_SUPABASE_ACL=1 for `npm test`. Require all three suites, including [database security](../tests/integration/database-security.test.ts), and no skipped security cases. Run the normal frontend and CLI suites separately without those two flags.
3. For the independent upgrade rehearsal, point a temporary Prisma config outside the repo at a copy of the seven unchanged migrations. Apply those first, seed a disposable user and workspace and confirm all three API roles inherit X. Add a column SELECT grant and PUBLIC UPDATE to the fixture. Add only the security migration, apply it, verify all twelve tables and test legacy session and workspace writes. Finally use the complete nine migrations to verify the SaaS backfill. No real customer data goes into this native cluster.
4. Verify no invalid indexes or constraints and no unexpected pending SQL. The separate offline restoration uses in-memory PostgreSQL and compares every row both ways before, between and after migrations.

Results on 15 December 2026: 461 frontend, 23 CLI/Action and 60 PostgreSQL tests passed, including 13 new regression cases. Both installation paths passed. Tested denials include ordinary reads, plan and subscription edits, role assignment, accounting changes, function execution and table truncation. The fresh Auth.js and 1 MiB workspace smoke left zero synthetic users. Local Prisma status was current with empty schema diff, 63 valid indexes, 60 validated constraints, 30 foreign keys and RLS on 27 tables. Lint, typecheck, Prisma validation, local production build and full and runtime npm audits passed for their applicable packages. Both temporary servers are stopped.

## Rollout, recovery and rollback

1. Resolve the identity gate, review external API exposure and obtain explicit production approval. Start from the verified production revision. Include only migration 20261215003000_private_application_tables in the security hotfix in addition to the seven prior files. Confirm its checksum and the pending list. Never use migrate deploy on this combined branch for the hotfix. No manual SQL replay alongside Prisma.
2. The encrypted recovery point public-20261215-110639.dpapi was captured on 15 December 2026 at 11:06:44 UTC (16:36:44 IST). It includes the twelve application tables, seven schema scripts, grant metadata and owner defaults. The snapshot is bound to the local Windows profile. SHA-256 and migration checksums were verified. Offline restore matched all rows before and after each step. This does not include hosted project settings or an off-host recovery key. Retain both archives and refresh again before approved changes if there have been writes. See [restore procedure](saas.md#migration-rehearsal-and-recovery-point-15-december-2026).
3. Schedule a quiet window. Enabling RLS took AccessExclusiveLock locally and can block reads and writes on each relation until commit. The five-second timeout applies to each lock acquisition, not the total transaction. The hotfix has no data backfill. The later SaaS migration separately locks User and five storage source tables in SHARE ROW EXCLUSIVE mode during backfill. The isolated in-memory restore took 27 ms for security and 67 ms for SaaS. Production duration is unknown. On lock failure the SQL transaction rolls back. Inspect Prisma's failure entry and actual database state before any approved retry.
4. Verify the twelve-table ACL matrix, production session handling, workspace operations, server access and browser-role denials. For production use only catalog checks and authorized, non-destructive designated-account workflows. Defer SaaS until separately authorized, then require the 27-table matrix, no client function execution, audited owner setup, manual subscriptions, observation-mode quotas and no live payments.
5. **Database recovery**: do not roll back good ACLs with a blanket GRANT, disable RLS, drop tables or restore the snapshot over newer data. For a runtime lockout, pause affected operations and use an approved forward migration for only the verified server identity, with explicit RLS policies and minimum DML grants. Inspect archived privileges, test the narrowed repair on an isolated copy and recheck client denials. For actual data loss restore to isolation and reconcile affected records under separate authorization.
6. **Application rollback**: the recorded production deployment was `dpl_GBkSRbmEvk1hzgbLbbTwcX2w3RA7`, READY at the baseline above. Reconfirm availability before the release. Keep the security migration and any committed ledger or history data. Prior code lacks new entitlement, suspension and revocation checks. Before reverting after SaaS launch, restrict affected cloud writes, token issuance, hosted baselines, promotions, shared reviews and badges upstream, or keep the secured handlers running. Do not let old signed links regain access. Reopen after verifying enforcement and reconciling any accounting gap.
