# DriftMap subscriptions, usage and operations

This branch adds account-level commerce to the existing Next.js 15 App Router app. The first release is for **manual assignments**. Provider checkout and webhooks are off in production. No hosted payment, remote migration or infrastructure change is part of local verification.

## How the system works

DriftMap authenticates users through the existing Google and GitHub providers and Auth.js database sessions. The billing principal is the existing User ID. The Auth.js Account table represents a linked identity. Signing in through another linked provider cannot grant another quota for the same User. Workspace authorization still checks the owning User. Team is a higher resource tier for a single owner. There is no organization, seat billing, collaboration or advanced analytics service in this change.

The server uses the existing PrismaPg client and Supabase PostgreSQL. No Redis, queue, new package, scheduled monthly reset or client-side trust is required.

| Layer | Responsibility |
|---|---|
| `lib/saas/policy.ts` | Validate feature and limit objects, derive subscription state and UTC month boundaries, format safe failures. |
| `lib/saas/ledger.ts` | Resolve plan and overrides, manage transactions and row locks, reserve counters, calculate usage and maintain rate buckets. |
| `lib/saas/meter.ts` | Authorize features and credentials, check capacity, execute a handler in the transaction and commit usage only on success. |
| `lib/saas/report.ts` | Build the customer projection without bearer credentials, raw samples or provider keys. |
| `lib/saas/admin.ts`, `admin-read.ts` | Validate staff commands, lock changes, record audits and build the owner view. |
| `lib/saas/billing.ts` | Payment adapter, order creation, signature verification and reconciliation against current provider state. |
| `components/billing/` | Usage & billing, commerce controls and shared usage, activity and request components. |

### Database objects

The [standalone security hotfix](supabase-security.md) shipped separately as migration eight. The ninth migration, [20261215010000_saas](../prisma/migrations/20261215010000_saas/migration.sql), is additive and requires separate production approval. [Prisma models](../prisma/schema.prisma) describe the relations. Keep SQL triggers, constraints and row-level security in the migration, as Prisma schema comparison alone cannot verify them.

- **Plan, Subscription, CustomerOverride, SubscriptionHistory** hold plan JSON, one assignment per user, optional partial overrides and a history of customer requests, operator decisions and provider changes. Plan edits capture before and after values in AdminAudit. A trigger initializes new users. Existing accounts receive Free.
- **UsagePeriod, UsageCounter, UsageEvent** separate immutable time windows, totals unique by window and metric, and per-operation metadata. An optional request hash is unique by principal and operation. Counters have range constraints and use bigint. Adjustments may have a signed event quantity, but the resulting total must be nonnegative and JavaScript-safe.
- **StorageEntry** maps a workspace and source record to its logical byte count. PostgreSQL triggers handle insert, update and delete on Workspace, ContractSnapshot, PayloadSample, ContractDiff and ContractChange. Each row counts its JSONB text bytes after removing createdAt, updatedAt, capturedAt and generatedAt. This is a logical allowance. Indexes, physical storage, authentication tables and usage logs are excluded.
- **AccessGrant** stores scope groups, workspace, expiry, review binding and revocation time. Only signed bearer values leave the token issuer. The ledger stores no raw tokens.
- **RateBucket** stores hashed fixed-window keys and counts. Expired keys are pruned in bounded batches during traffic.
- **AdminRole, AdminAudit** separate authority from subscription and record staff reads and changes. The web application has no role grant API.
- **Checkout, BillingCustomer, PaymentEvent** bind plan, amount, currency convention, order, customer and subscription references. Event IDs are primary keys. Checkout session and subscription references are unique. The application does not persist card data or full webhook payloads.

### Seed values and lifecycle

| Plan | Monthly INR | Annual INR | Comparisons | Workspaces | Snapshots per workspace | CI grants | Hosted CI | Shared links | Bytes | Requests/minute | Burst/10s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Free | 0 | 0 | 100 | 3 | 10 | 1 | 50 | 3 | 50,000,000 | 30 | 12 |
| Pro | 499 | 5,988 | 10,000 | 50 | 500 | 10 | 5,000 | 100 | 2,000,000,000 | 120 | 35 |
| Team | 1,499 | 17,988 | 50,000 | 200 | 2,000 | 50 | 25,000 | 500 | 10,000,000,000 | 600 | 100 |
| Enterprise | Quote | Quote | 50,000 | 200 | 2,000 | 50 | 25,000 | 500 | 10,000,000,000 | 600 | 100 |

The existing INR prices above are migration defaults. Check the catalog with the owner before publishing. The API stores integer minor units. The owner enters monthly and full annual totals in major units. Each plan supports INR, USD, EUR, GBP, AUD, CAD, SGD, NZD, CHF or AED. Changing the currency does not convert the amounts. The owner can change these entries without a build. Feature keys are `cloud`, `ci`, `reviews` and `promotion`. Promotion also needs CI. Unavailable plans cannot be newly assigned. Existing assignments continue to resolve. Enterprise plans can be kept out of other customers' catalogs by disabling self-service. Overrides replace individual keys until expiry or replacement, including across plan changes. Submit two empty objects to clear overrides.

The public /pricing page reads the plan catalog. Enterprise starts with Team allowances and requires a quote. Each subscription covers one account. For a private contract, create a unique plan under /admin/commerce, leave public listing off and assign it to one customer. Public requests go to /billing for confirmation. Turning off the dashboard or manual subscriptions pauses new requests.

The three additional keys `daily`, `apiRequests` and `documentBytes` default to `"unlimited"` for each seed. Use the literal string `"unlimited"` for an open allowance. Zero is a finite cap where permitted. Both rate fields have a minimum of one for finite values. Daily usage counts successful server comparisons since midnight UTC. Adjusting a monthly comparison total does not rewrite daily activity. Document size uses UTF-8 bytes per input, including reserialized JSON samples or text for specifications. Transport and parser safety limits still apply. The monthly API budget counts successful metered operations such as cloud writes, grant issuance, hosted reads through a grant and comparisons. It excludes admin and public traffic, account management, user profile updates, ordinary workspace, snapshot and diff downloads, deletion and cached comparisons.

**Precedence.** Suspension blocks normal operations first. One assignment controls the account. Trial and complimentary terms use the assigned plan without stacking allowances. Expiration, cancellation taking effect or exhausted grace selects Free. Nonexpired overrides then replace only listed keys, even on Free. Clear overrides separately when ending an exception. Feature permissions still apply in observation mode. The server resolves time boundaries on access. Operators grant and extend manual terms, change plans, handle upgrade requests, correct counters and change overrides. Customers can request a change or schedule cancellation but cannot approve their own grants.

Free uses UTC calendar months. Paid monthly usage aligns to the subscription start, including on annual contracts. Dates clamp to the end of short months. Upgrades, downgrades and renewals keep the currently open window and all usage. The next window realigns to the applicable monthly boundary and may be short. Windows are half-open and created on demand. No historical counters are cleared.

A manual active paid assignment normally lasts one term. Reassigning the same active paid plan and cycle extends the term unless an explicit duration is supplied. Trials require a duration. Complimentary access can be indefinite. A past-due assignment has up to three days of grace. Expiry and cancellation resolve to Free on access without deleting data. Scheduled cancellation retains access to the end of the term. Suspension takes precedence and blocks normal cloud activity while preserving billing reads, cancellation and credential revocation. Over-limit customers can still read, export locally, delete and revoke. In enforcement mode, new resources in an exhausted category and increases above the storage allowance are blocked. Existing items are never evicted to meet quota.

## Enforcement inventory

All paths below are under `app/api`. Authenticated usage includes admitted operations, failed work and rejections recorded by the meter. This number excludes malformed input rejected before admission, anonymous probes, administrative reads, static pages and Auth.js traffic. It is not an HTTP access-log count.

| Operation | Server cost and policy |
|---|---|
| `auth/[...nextauth]`, `health` | Auth.js sessions, callbacks and lightweight health probe. No commercial quota. Existing provider and middleware behavior is unchanged. |
| `early-access` POST | Public insert with PostgreSQL limits of 10 attempts per IP per hour and 3 per normalized email per hour. Only the deployment proxy supplies IPs on Vercel. Local callers share a bucket. |
| `v1/user/profile` POST | Authenticated survey write, API rate and activity only. Onboarding and Workbench server pages also read session/profile state outside the meter. |
| `v1/workspaces` GET/POST, `v1/workspaces/{id}` GET/PATCH/DELETE | Owner-scoped list, batched details, create, update or delete. Creates check capacity. Writes check the cloud feature and storage growth. Reads and deletes remain possible after downgrade. |
| `v1/workspaces/{id}/snapshots` GET/POST, `v1/snapshots/{id}` GET/PATCH/DELETE | Snapshot list, import, read, rename and removal. Imports reserve one snapshot before parsing. Removing a snapshot revokes matching hosted review links. |
| `v1/diffs` GET/POST | Saved reads cost no comparison. New saved comparisons cost one on success. Raw payloads also create two snapshots and optionally a workspace. A repeated stored snapshot pair and direction returns the saved diff under lock. |
| `v1/workspaces/{id}/baseline/token` POST | Owner-only credential issuance. One active CI grant per workspace includes separate read, promote and badge signatures. One hosted review grant per snapshot pair. Reissuing the same active binding reuses its expiry. |
| `v1/workspaces/{id}/baseline` GET/POST | One hosted CI operation for each successful fetch or promotion. Promotion requires a promote bearer token, adds one snapshot and checks storage. A fetch plus promotion consumes two operations. |
| `v1/workspaces/{id}/badge` GET, `review` GET | Scoped authentication, feature checks and rate limits. No hosted CI debit. Badge accepts badge or read scope for compatibility. |
| `v1/billing/*` | Authenticated billing reads and changes use rate and activity accounting. Webhooks use their own signature and IP checks. |
| `v1/admin/commerce`, `v1/admin/reveal`, `v1/admin/survey-export`, `v1/waitlist` | Staff admission, role or existing verified-admin guards, audit records. Reveal requires an owner. The same allowlist, database role and suspension checks also protect the older admin pages. |
| Browser and CLI | IndexedDB, browser inference, local comparisons, graph, local exports, URL-fragment shares and offline CLI run locally. No synthetic metering calls. GitHub comments and optional notifications use the runner's network. Only genuine hosted requests use DriftMap quotas. |

### Transaction, retry and rate semantics

1. Resolve the principal from the session or signed claims. Reject unauthorized mutations and invalid input. Admission uses a separate short PostgreSQL transaction with atomic upserts. Admitted attempts still use rate capacity if later work fails.
2. Limit per user/account, endpoint and grant. Expensive comparisons, promotions and snapshot creates share an additional ten-second bucket of half the burst rounded up. Admin operations have a separate 60/minute endpoint cap. In observation, absent enforcement or explicit unlimited rate settings, abuse protection remains active with at least 1,200/minute and 200/10 seconds per account. A higher configured allowance increases the corresponding ceiling. Fixed windows can straddle boundaries.
3. A second transaction locks the customer's subscription for update and the applicable plan for share. One operation per account runs in this critical section. Others queue up to the transaction bounds. The same lock orders assignments, adjustments, overrides, reconciliation and resource changes. Prisma waits up to 10 seconds for acquisition and sets a 15-second transaction timeout.
4. Verify grant status, feature flags, retries and capacity. A counter reservation, new records, trigger-generated storage entries and success events commit together. Handler exceptions, non-2xx responses and excessive storage growth roll back together. Accounting exceptions deny the operation. Rejection telemetry is best effort if the database itself is down.
5. For retryable POST creates, send a unique `Idempotency-Key` per logical request, 1–256 printable non-space ASCII characters. Reuse the key only for the same retry. The meter hashes workspace scope and key. Completed duplicate keys return 409 and clients should reload persisted state. Failed transactions release the key. Promotion prefers the commit SHA. The admin endpoint also deduplicates supplied keys per actor. Independent unkeyed raw imports and repeated remote GETs count separately.

Clients receive 401 for missing/invalid authentication, 403 for unavailable features, 404 for missing or concealed resources, 409 for state or idempotency conflicts, 429 for quota/rate exhaustion and 503 for accounting unavailability. Policy responses include `error` and `code`. Legacy validation responses retain `error` and the existing 400/413/415/422 contract. `Retry-After` and `RateLimit-Reset` are seconds when a meaningful reset exists. Session responses report `RateLimit-Limit` and `RateLimit-Remaining` when available. Bearer errors conceal customer usage. Hosted 429s produce CLI error exit 2. Action promotion runs only on an opted-in passing main push. Enforcement of the repository's branch rules remains in GitHub.

Legacy signed links have no grant IDs and cannot be enumerated offline. First successful use adopts an eligible binding under quota. A revoked legacy binding remains invalid. Both token signature expiry and database expiry are checked. A new grant lasts 90 days. A review or badge URL is a bearer capability. Redact query strings, authorization headers and cookies from logs. Public links can spend their owner's rate budget.

## Customer and administrator API

Use same-origin JSON for session mutations. Authentication always determines the customer. Billing operations do not accept a supplied user ID, price, status or role. Use `localhost` consistently for development because Next.js can normalize loopback IPs in request URLs and cause an origin mismatch.

| Method and path | Request or response |
|---|---|
| GET `/api/v1/billing/meter` | Signed-in Workbench summary with plan, usage, remaining allowances and UTC resets. Excludes history and credentials. |
| GET `/api/v1/billing/summary` | Subscription, effective entitlements, usage, pending request, available plans, recent saved comparisons, subscription changes, invoices and test-mode availability. The UI is `/billing`. |
| GET `/api/v1/billing/{subscription,entitlements,usage,history,plans}` | Returns the named field. Usage includes current period, used, remaining, resource counts and grant IDs for revocation. History contains up to 50 recent events. Summary lists up to 15 comparison summaries, 20 subscription events and 30 payment events. |
| POST `/api/v1/billing/request` | `{"plan":"pro","cycle":"annual"}` queues an owner-reviewed change with HTTP 202. The latest request replaces previous requests. An assignment or provider sync clears it. No access is granted by requesting a plan. |
| POST `/api/v1/billing/checkout` | Same choice schema. Creates a test checkout for an eligible offering using the server price. Disabled without the isolated test settings below. |
| POST `/api/v1/billing/cancel` | `{"confirm":true}` schedules term-end cancellation. Indefinite grants require staff action. |
| POST `/api/v1/billing/revoke` | `{"grantId":"<uuid>"}` immediately revokes the caller's CI bundle or hosted review. No bearer tokens are returned. |
| POST `/api/v1/billing/webhook` | Raw test provider event, maximum 256 KiB, signed Stripe header. Returns 404 when disabled. |
| GET `/api/v1/admin/commerce` | Optional `q` (email substring or exact ID), `plan` (assigned tier), `page` (zero-based, 25 rows) and `user` (detail ID). Returns masked account data, totals, 30-day activity, quota and rate denials, audit summary, customer detail and role-filtered payment data. Owner receives the latest 50 pending requests. Protect staff search query strings in access logs. |
| POST `/api/v1/admin/commerce` | Strict command schema below. Confirm every mutation with `confirm:true` and a 5–240 character `reason` without personal data or secrets. Use a unique retry key. |

### Operating the dashboards

The customer dashboard has a plan selector, request and cancellation controls, progress indicators at 80%, 90% and 100%, active credentials, UTC reset dates and usage history. Snapshot capacity is shown for the fullest workspace. Status reflects effective expiry even when the subscription table still records its last assigned state.

The existing `/admin` navigation links to `/admin/commerce`. Access requires a server-authenticated member of `DRIFTMAP_ADMIN_EMAILS` **and** an explicit `AdminRole` row for that exact user ID. Suspension denies staff access. Bootstrap the first owner only after an approved migration.

1. Have the operator sign in through an existing verified Google or GitHub identity. Independently verify the Auth.js User ID and the provider's immutable Account.providerAccountId. Use a trusted server-side operator session. Do not trust identity values supplied by a browser.
2. Securely inject the target `DATABASE_URL`, the server's `DRIFTMAP_ADMIN_EMAILS` allowlist, `DRIFTMAP_OWNER_USER_ID`, `DRIFTMAP_OWNER_PROVIDER` (`google` or `github`) and `DRIFTMAP_OWNER_SUBJECT` (provider account ID) into that process only. Keep the site allowlist configured server-side.
3. From frontend run `npx tsx scripts/initialize-owner.ts --initialize-first-owner` once. The transaction locks role creation, checks the linked account, allowlisted email and active identity, refuses a second owner bootstrap and writes an audit record. Discard the three bootstrap variables. Confirm the operator can enter /admin/commerce and an unrelated customer cannot.
4. Revoke membership through the role table and allowlist. Role administration is a trusted database operation with no client grant route. Keep an independent operator record of any such database edits. Survey and waitlist aggregates require an email-verified administrator. Email reveal additionally requires an owner role.

| Role | Permissions |
|---|---|
| analyst | Masked customer and usage projections. No invoice or payment list. |
| billing | Read billing metadata, adjust counters and reconcile existing checkout state. |
| owner | All commerce commands, plan configuration, customer assignment, suspension and overrides. |

Operators cannot target themselves with account changes. Role assignment remains out of band. The commerce page shows the 20 most recent audit entries. The underlying audit contains the reason and decision metadata. High-impact actions require confirmation on the client and valid confirmation fields on the server.

- `action:"plan"` requires `id`, `name`, `monthlyPaise`, `annualPaise`, `available`, `selfServe`, all twelve limits and all four feature booleans. An optional private paid plan term `durationDays` of 1–3650 days replaces the calendar term unless a manual assignment supplies its own days. Example limits object for the seeded Free tier follows below. Free must remain available at zero cost with checkout off. Public paid plans require two positive prices or two zero amounts for quotes. Omitted currency preserves the current currency or defaults to INR on creation. Test checkout only supports positive INR prices.
- `action:"assign"` requires `userId`, `planId`, `cycle` (monthly or annual), `status` (active, trialing, past_due, canceled or expired), `complimentary` and optionally `days` (1–3650, required for trials). Check the requested cycle before approving. Managed subscriptions must be canceled and reconciled before replacement.
- `action:"expiry"` requires `userId` and a future UTC ISO timestamp `endsAt` for a manual active paid plan or trial. Extend a trial with this action.
- `action:"revoke"` requires `userId` and `grantId`. The grant must belong to the target user.
- `action:"override"` requires `userId`, partial `limits`, partial `features` and optional `days`. This replaces the override. Use it for extra capacity or custom rates.
- `action:"adjust"` requires `userId`, `resource` (comparisons, ci or apiRequests) and nonzero signed `delta`. Positive values consume quota and negative values credit it. The resulting counter cannot be negative.
- `action:"suspend"` requires `userId` and `suspended`. The underlying term continues to run.
- `action:"reconcile"` requires `userId`. It reads the current test provider subscription. It cannot turn a browser redirect into an entitlement.

```json
{"daily":"unlimited","documentBytes":"unlimited","apiRequests":"unlimited","comparisons":100,"workspaces":3,"snapshots":10,"tokens":1,"ci":50,"reviews":3,"bytes":50000000,"rpm":30,"burst":12}
```

## Billing integration and security boundaries

The initial provider choice is one test adapter behind `BillingProvider`. [Stripe Checkout](https://docs.stripe.com/api/checkout/sessions/create) maps onto the existing order structure, recurring intervals and promotion codes. [Razorpay Subscriptions](https://razorpay.com/docs/payments/subscriptions/) is an alternative to evaluate for an India-focused launch. A merchant-of-record product would require its own tax, payout, contract and webhook review. Avoid multiple integrations until the business confirms the merchant account, supported payment methods, recurring mandates, taxes, refund policy, currency and reconciliation requirements.

Test mode requires **all** of the following, with no secrets in the browser or repository.

- A non-production Node runtime, loopback PostgreSQL database named `driftmap_test`, query `schema=driftmap_test` and no other URL options. Use an independent disposable cluster without tunnels.
- `DRIFTMAP_BILLING=stripe_test`, `STRIPE_TEST_SECRET_KEY` (test prefix only), `STRIPE_TEST_WEBHOOK_SECRET`. Keep these unset on Vercel. Use `http://localhost:3000/billing` for the isolated checkout return. Legacy public links are restricted to Stripe test links outside production.
- For a real sandbox rehearsal, forward signed test events to the webhook path. The adapter targets API version `2025-04-30.basil`. Check signature failures, duplicate deliveries, event ordering and provider cancellation with test data before approving live billing. Production cannot enable this adapter by setting an environment flag.

The webhook checks [Stripe signatures](https://docs.stripe.com/webhooks/signature) over the raw body with a five-minute tolerance and constant-time comparison. An IP bucket limits attempts to 240 per minute. Live events are rejected. For [subscription events](https://docs.stripe.com/billing/subscriptions/webhooks), the server reads the completed checkout and latest subscription, verifies customer, order metadata, term, quantity, INR amount and provider identity, then records the event and change transactionally. Unbound events can retry. A superseded order cannot replace a newer subscription. Invoice events can also trigger reconciliation. Refund and dispute events are historical records. Refunds and disputes require a manual access decision. No actual revenue is reported. Test orders cannot establish real revenue.

The integration suite uses a controlled provider implementation against real PostgreSQL. No external checkout, coupon, card, settlement or webhook delivery has been validated. Provider calls occur under the customer lock, with a four-second timeout per HTTP request. External effects cannot roll back with SQL. Reconcile interrupted checkouts and cancellations against provider records before retrying. There is no scheduled reconciliation worker, automatic dispute adjudication, live proration or production payment adapter.

## Server switches

| Variable | Initial behavior and rollback |
|---|---|
| `DRIFTMAP_BILLING_DASHBOARD` | On by default. `off` hides the page and disables customer billing reads, requests and checkout. Cancellation and revocation remain available through the API. |
| `DRIFTMAP_MANUAL_SUBSCRIPTIONS` | On by default. `off` disables requests, assignments, expiry edits and overrides while preserving security controls. |
| `DRIFTMAP_USAGE_RECORDING` | On by default. `off` disables commercial usage debits and quota checks. Resource inventories, grants, retry protection, audit and abuse safeguards remain. Missing historical charges cannot be reconstructed automatically. |
| `DRIFTMAP_QUOTAS` | Use `observe` initially. Unknown or absent values also observe. `off` retains recording without commercial checks. Only `enforce` blocks overages with recording enabled. |
| `DRIFTMAP_BILLING` | Leave unset. `stripe_test` requires the isolated conditions above. Live payments are hard-disabled and require a separate reviewed release. |

## Rollout and recovery

1. Review the migration, catalog, current customer counts, outliers, trusted staff, privacy/retention requirements and production rollback deployment. Obtain a fresh verified encrypted backup and test a restore into an isolated target. No production changes have been authorized here.
2. Rehearse the upgrade from all eight prior migrations on an isolated database. Check that subscriptions match users, workspace/snapshot counts match pre-upgrade and storage rows cover all five tables. The migration uses a single SQL transaction with a SHARE ROW EXCLUSIVE lock on User and the five storage sources during backfill. This can block writes. Measure duration and reserve a quiet window before production.
3. On an approved release only, use the existing Supabase PrismaPg runtime connection and a direct or session-mode `DATABASE_URL_UNPOOLED` for migrations. The existing `scripts/migrate-on-vercel.mjs` runs deploy only when `VERCEL=1` and `VERCEL_ENV=production`. Confirm pending migrations before allowing that build. Never run reset or db push against customer data. New tables enable RLS without client policies. Confirm the trusted Prisma role has the necessary database ownership/permissions and browser roles cannot read or write them. Keep the application and migration schema aligned.
4. Start with `DRIFTMAP_QUOTAS=observe` to log `would_reject` while retaining usage. This mode still enforces authentication, suspension, feature flags and rate limits. Commercial rate and capacity limits produce observations while independent abuse controls continue to reject excessive traffic. Bootstrap staff. Review existing large accounts, issue temporary overrides if appropriate, and check legacy signed links. Verify onboarding, hosted baseline, revocation, cloud save, role restrictions and CLI failures. Keep real payments disabled.
5. Compare events, counters, active resource counts and storage aggregates. Investigate anomalies, confirm quota messaging and switch to strict enforcement after approval. Monitor rate and quota denials, 503s, lock waits, storage drift, slow dashboard reads and payment retries. Establish usage-event retention and export policy before large deployments. The application currently retains history while the account exists.
6. To roll back limits, return to observation or restore the prior plan/override with a reason. For application regression, restore the previous Vercel build, leave the additive migration intact and verify existing reads/writes and triggers. Older code does not enforce the new quotas or revocation ledger. Restrict affected public endpoints during rollback if necessary. Do not drop accounting history. Use a forward corrective migration for schema issues and a separately authorized recovery process for actual data damage.

### Migration rehearsal and recovery point, 15 December 2026

Read-only checks against the linked production Supabase project found all seven existing migrations with matching checksums. The 12 public application tables including Prisma migration history had no unvalidated constraints or orphaned workspaces. No conflicting names were found for the incoming types, tables or functions. No production SQL changes were applied.

A single consistent logical read captured all 12 tables at **01:34:25 IST (14 December 20:04:25 UTC)**. The original local archive `public-20261214-200421.dpapi` is encrypted under the current Windows user, outside the repository. It includes the schema migration scripts and a SHA-256 digest of the application data. The profile and its DPAPI key material are required to decrypt it. This recovery point does not cover project settings, roles, provider configuration or writes made after capture.

For recovery, use a trusted process under the same Windows identity to decrypt with DPAPI CurrentUser in memory. Verify the SHA-256 of the base64-decoded data, check each SQL script against the archived migration checksums and replay the original schema in an isolated target. Restore typed rows in dependency order, deferring the two workspace snapshot pointers until snapshots exist. Verify both directions with EXCEPT ALL before any authorized recovery. Never replay the dump into a running production database. Refresh and reverify the recovery point before release if data has changed.

The [newer recovery point and two-stage rehearsal](supabase-security.md#rollout-recovery-and-rollback) supersede the original timing below. The offline restore used in-memory PostgreSQL (PGlite) and compared every original row before and after the new migration. All matched. Free subscriptions covered all users and the storage inventory covered all five sources. The migration took 112 ms on this in-memory copy. Treat this as a subsecond rehearsal on a small snapshot, not a production lock-time guarantee. The five-second lock acquisition timeout is separate from backfill time. If lock acquisition fails, stop and check Prisma migration state before retrying.

Native disposable PostgreSQL applied the new migration and reported no schema drift. Across the migrated schema the inspection found 63 indexes and 60 constraints including 30 foreign keys. The new migration adds 16 foreign keys and enables RLS on all 15 new tables. The linked project's table owner has the existing table rights, CREATE and TRIGGER. A production health request returned a connected database and one matching recent probe session used the owner role. Vercel masks the actual application DSN. This correlation cannot establish the effective deployment identity conclusively. Before approval, confirm the runtime and migration roles through the trusted deployment configuration, particularly if only `DATABASE_URL` is configured. After authorized migration, verify the runtime role can use the new tables and triggers and that anonymous and authenticated browser roles have no direct access. Do not grant public access to solve a Prisma permissions error.

### Read-only reconciliation examples

```sql
SELECT count(*) AS missing_subscriptions FROM "User" u
LEFT JOIN "Subscription" s ON s."userId"=u.id WHERE s."userId" IS NULL;

SELECT source, count(*) AS entries, sum(bytes) AS logical_bytes
FROM "StorageEntry" GROUP BY source;

SELECT outcome, resource, count(*) FROM "UsageEvent"
WHERE "createdAt" >= now() - interval '24 hours' GROUP BY outcome, resource;

SELECT p.id, c.resource, c.used, COALESCE(sum(e.quantity),0) AS recorded
FROM "UsageCounter" c JOIN "UsagePeriod" p ON p.id=c."periodId"
LEFT JOIN "UsageEvent" e ON e."userId"=p."userId" AND e.resource=c.resource
 AND e."createdAt">=p.start AND e."createdAt"<p."end"
 AND e.outcome IN ('ok','adjusted','debited')
GROUP BY p.id,c.resource,c.used HAVING c.used<>COALESCE(sum(e.quantity),0);
```

Investigate transactions crossing window boundaries before treating an event timestamp discrepancy as a missing debit. Apply a documented correction only after review.

## Verification and performance

16 December 2026 · candidate based on secured main `2e1fbcd`. The only pending migration is `20261215010000_saas`. An isolated rehearsal on the latest restored snapshot retained every existing row and verified Free subscription and storage backfills. The disposable database matched the Prisma schema. All 464 frontend, 23 CLI/Action and 63 integration tests passed. Live billing, owner initialization and production SaaS verification remain pending separate approval.

Use `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` in frontend with Vercel flags unset. Run `npm test` separately in packages/driftmap. The default frontend suite is hermetic. For integration, use an empty, isolated PostgreSQL instance on 127.0.0.1 with database and schema `driftmap_test`. Set `TEST_DATABASE_URL` separately from the application URL, confirm `DRIFTMAP_TEST_DATABASE_CONFIRMATION=I_VERIFIED_EMPTY_NON_PRODUCTION`, run `node tests/integration/setup-db.mjs`, then run `npm test` with `RUN_DB_TESTS=1`. For the 13 additional ACL tests, first prepare the [security role fixture](supabase-security.md#reproduction-and-verification) on a new disposable PostgreSQL cluster before migrating and enable `DRIFTMAP_TEST_SUPABASE_ACL=1`. These tests write and remove synthetic records. Do not use a shared database.

Local results on 15 December 2026

- 461 frontend tests, 23 CLI/Action tests and 60 isolated PostgreSQL tests passed (544 total including the opt-in security fixture). Lint, typecheck, Prisma validation and generation and the local production build passed. No new package was required.
- A seeded upgrade retained five existing workspaces and five snapshots on an over-limit Free account. All nine migrations applied from scratch in a separate local rehearsal. Prisma status was current and the schema diff was empty.
- Twenty concurrent requests with a five-comparison override finished in 295 ms on the fresh local cluster. Five succeeded, 15 received 429 and the persisted count was five. The tests also cover expiry, cancellation, concurrent plan change, token revocation, review cleanup, byte rollback, scoped reads, staff permissions, idempotency and signed event handling.
- Chrome loaded both dashboards at 1440px, 820px and 390px without horizontal overflow on a local production build. A synthetic session submitted a plan request (202). An owner assigned complimentary Pro to another synthetic user (200). Auth.js sessions were seeded in the isolated database. No live provider login occurred. On a disposable account the owner script rejected the wrong provider identity, initialized the verified operator once, rejected replay and left one initialization audit entry.
- Stripe sandbox credentials were unavailable. Local provider simulations and signature tests passed, including failed payments, renewal, cancellation, retries, stale events and tampered orders. Verify actual Stripe Checkout, test cards and signed event delivery separately. Live payments remain disabled.
- Next.js reported 133 kB first-load JS for billing, 135 kB for commerce and 238 kB for Workbench. The cloud loader skips empty details and batches ten workspaces per request. A single loopback run with one tiny snapshot per workspace used 2 requests / 45 ms for 10, 6 / 170 ms for 50, and 11 / 275 ms for 100. The previous one-detail-per-workspace request pattern would have used 11, 51 and 101 requests. These are loader measurements, not user-visible production timings.
- Large workspaces still load complete snapshot details. Batches split on selected size/server failures and back off once on a short rate denial. A single very large workspace can exceed hosting limits. Storage sums, per-account serialization, two database transactions per operation, webhook network latency and aggregate dashboard queries need representative remote load testing before high-volume rollout.
