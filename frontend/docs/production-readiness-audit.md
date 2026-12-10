# DriftMap production readiness

Audit date 2026-12-10. Candidate is the working tree on `release/auth-and-logo`, based on `5f33707`. The local gates passed. Production sign-off remains pending the environment checks below.

## Resolved in this audit

- The Action ignored the configured comparison rules on push. Push and pull-request comparisons now use the same arguments before deciding whether to promote. A regression test launches the Action in a child process with a custom ruleset and checks its output and exit code. The comparison child also receives fewer credentials: the Action's comment token, promotion token and raw baseline-path input are removed from its environment.
- JSON-only mutation guards accepted media types beginning with `application/json`, including JSON sequences. The guards now compare the exact media type while preserving case-insensitive matching and charset parameters. A regression test covers both outcomes.
- The frontend production dependency audit originally reported one critical and three high-severity dependency entries. The resolved tree uses cross-spawn 7.1.2 and Effect 3.22.6. Prisma remains on 7.10.1. The ESLint dependency chain was patched too. The CLI now uses patched esbuild and Zod versions. Final full registry audits reported zero known vulnerabilities for both lockfiles.

## Checks on the candidate

| Check | Result | Exit |
| --- | --- | --- |
| Frontend lint and TypeScript | Both passed | 0 each |
| Frontend Vitest | 427 passed across 49 files | 0 |
| CLI and Action build and tests | 23 passed, including the actual push-path regression | 0 |
| Prisma schema validation | Passed | 0 |
| Production build with Vercel variables unset | Passed, Prisma client generated, local migrations skipped | 0 |
| Full npm audit, frontend and CLI | Zero reported vulnerabilities in each | 0 each |

The Next.js build reported 103 kB shared first-load JavaScript, 119 kB for the homepage, 116 kB for sign-in and 236 kB for the Workbench. These are build estimates. Production web vitals, cold-start times and database latency under load were not measured.

## Runtime and deployment review

- **Authentication.** Google and GitHub use Auth.js with Prisma-backed database sessions. The session callback assigns the adapter user's ID. Session lookup rejects expired records, and active sessions cannot silently link another provider identity. Production callbacks are expected at `https://driftmap.in/api/auth/callback/google` and `https://driftmap.in/api/auth/callback/github` when the public origin is the apex domain. Provider-console registrations, actual browser cookie attributes and completed callback exchanges require live verification.
- **Workspace isolation and recovery.** Workspace queries include the authenticated owner. Snapshot lookups constrain workspace membership, and Prisma declares composite workspace/snapshot relations. Cloud diff and snapshot writes use transactions. The client handles expired sessions and missing workspaces explicitly. Loading cloud mode fetches detail for every workspace, including snapshots and samples. Large accounts may see increasing payload size and latency.
- **Tokens.** Signed read, promote, badge and review tokens are workspace- and scope-bound, use HMAC with constant-time signature comparison, and expire after 90 days. Review tokens bind snapshot IDs. Signed links are bearer credentials. Per-token revocation is unavailable, so access logs and issue reports containing complete signed URLs need restricted handling.
- **Environment and secrets.** The tracked environment template is `frontend/.env.example`; the local environment file is gitignored. A limited tracked-file scan for private-key markers and selected provider credential formats found no matches outside environment files. Public environment references inspected were the app URL, commit SHA and checkout URL. This scan does not establish the absence of secrets in history, external logs or untracked artifacts. Keep local context dumps out of the release.
- **Operations.** Only Vercel production builds run migrations. The script prefers the direct connection, rejects invalid configuration and propagates migration failure. Preview environments need an independently prepared schema. The uncached health route returns HTTP 503 on a failed database ping. Early access throttling is process-local and does not establish a deployment-wide limit.

## Outstanding release gates

1. Run the DB integration suite against a confirmed isolated PostgreSQL database. This session had no `TEST_DATABASE_URL`. Verify transaction rollback, cross-user denial and a workspace save/reload against real storage.
2. On the candidate Preview, complete Google and GitHub sign-in with test identities, save and reload a cloud workspace, sign out and verify subsequent access is denied. Confirm healthy database connectivity and the deployed commit there.
3. Run the candidate Action on a disposable hosted PR and verify the sticky comment and subsequent push promotion with scoped test credentials. Current results exercise local runners and simulated GitHub API responses.
4. Confirm the preview-protection bypass credential previously shared in chat has been revoked or rotated. Rotation was outside this audit. No value is reproduced here.

## Files changed by the audit

- `action/run.mjs`, `packages/driftmap/test/action.test.mjs`
- `frontend/lib/server/api.ts`, `frontend/lib/server/media-type.ts`, `frontend/app/api/early-access/route.ts`, `frontend/app/api/v1/user/profile/route.ts`, `frontend/tests/server/api.test.ts`
- `frontend/package.json`, `frontend/package-lock.json`, `packages/driftmap/package.json`, `packages/driftmap/package-lock.json`
- `frontend/docs/production-readiness-audit.md`

The existing visual work predates this audit. No UI files were edited during the audit.
