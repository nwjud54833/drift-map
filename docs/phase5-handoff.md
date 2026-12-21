# DriftMap acquisition and release guide

Commercial position for diligence is pre-launch, $0 verified revenue. Neither synthetic ledger rows nor configured prices demonstrate sales. No valuation, traffic or customer claim is made.

## Product and architecture

See the [Phase 5.11 architecture and validation record](phase5-validation.md) for the trust boundaries and known limitations.

See [the feature walkthrough](../PHASE5.md) for the ten phases and [the extension guide](../extensions/vscode/README.md). The root composite Action runs the bundled Node CLI. TypeScript SDK and VS Code share the frontend comparison library. Python delegates local comparison to Node. Next.js App Router serves the Workbench, developer portal, account, billing, administration and the authenticated API. Local workspaces use IndexedDB. Hosted workspaces use Auth.js database sessions and PrismaPg on PostgreSQL. Studio comparison, chronology and GraphQL use browser workers. No new external analysis or proxy service is required.

Identity is stored in User, Account, Session, VerificationToken and UserProfile. Workspace owns ContractSnapshot, PayloadSample and comparisons. AccessGrant scopes report and CI access. Subscription, Plan, CustomerOverride and usage periods, counters and events drive account entitlements. AdminRole and AdminAudit govern privileged operations. Monitoring and AI have their own policies, run history and protected credentials. Inspect frontend/prisma/schema.prisma for the authoritative relations.

The only Phase 5 migration is [20261221000000_workspace_reviews](../frontend/prisma/migrations/20261221000000_workspace_reviews/migration.sql). It creates ReviewMember, ReviewInvite and ReviewActivity with indexes in one transaction. Foreign keys can briefly block writes on User and Workspace. The lock timeout is five seconds. Membership and pending invitations follow account and workspace lifetime. Activity follows the workspace. RLS is enabled with no client policies. PUBLIC and the three Supabase API roles have their table rights revoked. The server must have effective access, so RLS alone cannot enforce ownership for its privileged connection. Review roles do not grant raw workspace endpoint access.

## Local checkout

1. Use Node 22 and npm. Run npm ci under frontend, then under packages/driftmap. Use a clean clone, with no shared node_modules directories. Under frontend run npm run typecheck, npm run lint and npm test. Under packages/driftmap, packages/sdk and extensions/vscode run npm test separately. Under packages/python use Python 3.10+ and python -m unittest discover -s tests.
2. Use an isolated local PostgreSQL 17 database. Set DATABASE_URL for this development database via the shell and run npx prisma migrate deploy from frontend. Set a fresh AUTH_SECRET, AUTH_URL for the exact localhost origin and AUTH_TRUST_HOST=true only in a trusted local environment. For actual OAuth use dedicated development client IDs and secrets. Register the matching origin with /api/auth/callback/google and /api/auth/callback/github.
3. Use npm run dev with the same origin in Chrome. Keep the isolated DATABASE_URL in the build shell because page collection imports Prisma. Run npm run build with VERCEL and VERCEL_ENV unset to build without migrating. Use npm start for the optimized build. The local tests never require real customer data.
4. For destructive database tests follow .github/workflows/postgres-integration.yml using a separate empty, disposable loopback database and schema both named driftmap_test. The database suite deletes fixtures across entire tables. Never use a hosted database, copied customer data or an ordinary development database. Only set TEST_DATABASE_URL and DRIFTMAP_TEST_DATABASE_CONFIRMATION=I_VERIFIED_EMPTY_NON_PRODUCTION after independent target verification. Enable RUN_DB_TESTS=1 in the test process and DRIFTMAP_TEST_SUPABASE_ACL=1 only with the disposable role rehearsal. Use npm test in frontend. Clear the test flags before normal development.

## Configuration and deployment

[Environment names](phase5-environment.txt) are a source inventory, with no values. Keep credentials in the existing hosting secret controls. Do not export them with the repository.

- DATABASE_URL selects the existing server's pooled Supabase runtime. DATABASE_URL_UNPOOLED should be the matching direct or session connection for the production migration hook. Prisma CLI reads DATABASE_URL. Verify target and privileges independently.
- Preserve AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET, AUTH_GITHUB_ID and AUTH_GITHUB_SECRET. Verify the Auth.js origin and trusted forwarding headers. Keep the owner allowlist DRIFTMAP_ADMIN_EMAILS restricted and reconcile it with database roles.
- Preserve DRIFTMAP_SECRETS_KEY, its ID and historical keys. Losing the keyring can make previously encrypted credentials unreadable. Keep external AI, scheduled monitoring, webhooks to live receivers and payment activation out of the test run. See [monitor operations](monitoring-operations.md).
- Keep DRIFTMAP_QUOTAS=observe, manual subscriptions, dashboard and usage recording at their existing values. NEXT_PUBLIC variables enter the browser bundle. Never store secrets there. Preserve NEXT_PUBLIC_SHOW_LISTING_LINK=on for the active Sell Micro SaaS listing. The repository keeps its existing build-time gate. No remote listing or environment was changed.
- Scope CI baseline and promotion credentials separately in GitHub Secrets. Keep promotion out of untrusted PR jobs. Review the Action inputs before enabling insights. Existing CLI Markdown may embed raw-document review URLs. Use JSON for private results.
- No live payment activation exists here. For a future authorized sandbox exercise only, use the loopback driftmap_test database and schema in development, DRIFTMAP_BILLING=stripe_test and test-only STRIPE_TEST_SECRET_KEY and STRIPE_TEST_WEBHOOK_SECRET. The receiver is /api/v1/billing/webhook. Test duplicates, signature rejection, cancellations and idempotency. A real processor launch requires a separate implementation review and authorization.

### Release and rollback after approval

1. Review PR #29 independently. Phase 5 depends on that exact tree including its intelligence migration. Check the actual migration ledger against both branches before considering deployment. Hold for any mismatch. Take an encrypted recovery point and rehearse restoration offline. Confirm existing subscription and credential checks on the candidate.
2. Require explicit release authorization before merging. Branch pushes or PR creation may auto-deploy Vercel previews. Retain the existing project and frontend root. Use protected GitHub checks. The production build runs scripts/migrate-on-vercel.mjs before compilation, so approval covers every pending migration, even if the build subsequently fails. No production execution forms part of this guide.
3. Check /api/health, SHA and database status. Use designated separate users to verify OAuth, saved workspaces, restricted reads, invitations, revocation, exports and monitoring off. Confirm the listing link when configured.
4. Roll back to the last known compatible immutable deployment if needed. Preserve the new tables, grants, ownership changes and accounting records. An older version may lack membership, report or key handling. Disable incompatible routes, avoid stale privilege caches, and reconcile grants and transfers before reopening. Never drop tables or restore over active data as a routine application rollback.

## Buyer checklist

Verify ownership and license provenance for code, brand, domains, customer agreements and all assets. Transfer GitHub, existing Vercel and Supabase projects, DNS registration, OAuth applications and marketplace ownership through their respective owner invitation processes. Require MFA, verify buyer access from a separate session, record recovery contacts, rotate credentials in a coordinated handoff, then remove former staff access. Validate the owner role through provider identity and audit records. Never transfer raw browser sessions, customer payloads, live secret files or plaintext backups with the code.

The [dependency inventory](phase5-licenses.tsv) records declared licenses and versions from both npm lockfiles, including optional and development entries. Regenerate with node docs/phase5-inventory.mjs. Geist and Space Grotesk notices are under frontend/public/licenses. The VSIX bundles js-yaml and Zod with MIT notices. Python uses the standard library with setuptools for builds. Packaging and automated browser tools are external development tools. Validate redistribution obligations and any untracked contractual restrictions separately.

## Cost and limitations

Incremental infrastructure spend in this implementation is ₹0. Browser computation, local packaging and disposable PostgreSQL used existing resources. Existing Vercel, Supabase, GitHub Actions, storage, bandwidth, domain renewal and account eligibility remain buyer diligence items. No guarantee of free commercial hosting, unused allowances or future cost is made. Additional review traffic consumes database and function quotas. No paid integration, remote migration or service activation was used.

Large graphs show bounded clusters. Impact depends on user declarations. Studio view state is session-local. Unsupported schema vocabulary can prevent analysis. GraphQL compares schema signatures, not resolver behavior. PDF relies on the browser print dialog. Report links are revocable bearer capabilities and expose path names. Revocation cannot recall saved copies. Workspace collaboration covers reviews, not shared raw payload editing. No live external payment or OAuth flow is certified by fixture tests.
