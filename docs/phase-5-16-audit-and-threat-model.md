# DriftMap Phase 5.16 — Repository Audit, Unified Identity Architecture & STRIDE Threat Model

Verified baseline production state at start of Phase 5.16:
- Production URL: `https://driftmap.in`
- Commit SHA: `296472507f4f081bec5b3921ef09d37b2cfd7e1a`
- Health: `{"status":"ok","db":"connected","commit":"296472507f4f081bec5b3921ef09d37b2cfd7e1a","version":"2.5.13"}`
- Database: Supabase PostgreSQL 17 (`hturtwszgtjrxunwhuyv`), 13 applied migrations, 0 rolled back.
- Baseline packages: `driftmap-cli` `0.1.2` (tarball; npm registry `0.1.1`), `driftmap.driftmap` `0.1.0` (VSIX; unpublished on Marketplace).

---

## 1. Implementation Inventory

| Component | Current Implementation | Security Status | Missing Functionality | Required Changes | Affected Files | Migration | Risk | Verification |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Web Authentication | NextAuth v5 beta (`auth.ts`), Google + GitHub OAuth, PostgreSQL `Session` table, canonical lowercase email, anti-cross-account-linking guard | Strong | No browser consent UI for developer clients | Add `/auth/developer` consent page reusing `auth()` session | `frontend/app/auth/developer/*` | None | Medium | Unit + Playwright E2E |
| Database Schema & RLS | 31 Prisma models, 13 migrations, RLS enabled with zero client policies and revoked `PUBLIC`/`anon`/`authenticated`/`service_role` grants | Strong | No tables for developer OAuth sessions, refresh rotation, PKCE codes, device codes, PATs, or security audit events | Add 6 additive, transactional, RLS-locked tables | `frontend/prisma/schema.prisma`, `frontend/prisma/migrations/20261222000000_developer_identity/migration.sql` | Additive SQL migration (`lock_timeout = 5s`) | High | PG17 migration + ACL/RLS tests |
| API Auth & Rate Limiting | `frontend/lib/server/api.ts`, `frontend/lib/saas/ledger.ts`, `frontend/lib/saas/meter.ts` (`RateBucket`, `lockCustomer`, `entitlement`, `metered`, `requireSameOrigin`) | Strong | No unified Bearer token resolver for `dma_` (access) and `dmp_` (PAT) tokens; no scope enforcement | Add `identity-policy.ts`, `identity-auth.ts`, `identity-service.ts`, Bearer fallback in `GET /api/v1/workspaces` | `frontend/lib/developer/identity-*.ts`, `frontend/app/api/developer/**`, `frontend/app/api/v1/workspaces/route.ts` | Uses new tables | Critical | Unit + PG17 integration + authz tests |
| Baseline / CI Tokens | `baseline-token.ts` HMAC-SHA256 + `timingSafeEqual` + `AccessGrant` table (90d workspace-scoped tokens) | Good (workspace-only) | Cannot represent user-wide or multi-workspace CLI/VS Code sessions or revocable PATs | Preserve backward compatibility; add PATs (`dmp_`) & OAuth sessions (`dma_`/`dmr_`) | Reuse `AccessGrant` reference in Developer Access Automation tab | None | Medium | Existing tests + new PAT tests |
| Account Settings | `/account` (`OnboardingSurveyForm`) | Good | No Developer Access management dashboard | Add `/settings/developer-access` + nav links from Account dropdown & `/account` | `frontend/app/settings/developer-access/*`, `site-header.tsx`, `onboarding-survey-form.tsx` | None | Medium | Unit + Playwright E2E |
| CLI (`driftmap-cli`) | `frontend/bin/driftmap.ts`, bundled by `packages/driftmap/build.mjs` (`esbuild`, zero runtime deps) | Good (local-only, no creds stored) | No `login`, `login --device`, `logout`, `whoami`, `auth`, `workspace` commands; no OS keyring; no `DRIFTMAP_TOKEN` auth | Add `frontend/bin/auth.ts` + OS keyring (`advapi32` CredManager / macOS `security -i` / Linux `secret-tool`) + loopback PKCE S256 + RFC 8628 device flow + auto-refresh | `frontend/bin/auth.ts`, `frontend/bin/driftmap.ts`, `packages/driftmap/package.json` (`0.1.3`) | None | High | Unit + clean-room install + mock server flow tests |
| VS Code Extension | `extensions/vscode/src/extension.ts`, local-only diagnostics & tree view | Good (offline-first, explicit Workbench warning) | No `AuthenticationProvider`, `SecretStorage`, URI handler, Account sidebar, Status Bar, Workspace Trust gate | Add `src/auth.ts` (`AuthenticationProvider` + `SecretStorage` + PKCE URI callback), sidebar Account view, Status Bar, Workspace Trust checks, 9 new commands | `extensions/vscode/src/*`, `extensions/vscode/package.json` (`0.2.0`) | None | High | Unit + isolated VSIX install tests |
| TS & Python SDKs | `packages/sdk`, `packages/python` (local comparison wrappers) | Good | Documentation for `DRIFTMAP_TOKEN` CI/cloud compatibility | Document unified identity & preserve local compatibility | `docs/developer-auth.md` | None | Low | Existing SDK suites (7 TS + 5 Python) |
| Subscriptions & Quotas | `Plan`, `Subscription`, `CustomerOverride`, `UsagePeriod`, `DRIFTMAP_QUOTAS=observe` | Strong | PAT creation should respect `Plan.limits.tokens` via `checkLimit` | Enforce `checkLimit(tx, access, "tokens", ...)` on PAT create | `frontend/lib/developer/identity-service.ts` | None | Medium | PG17 integration tests |
| CSP & Headers | `frontend/middleware.ts` nonce CSP, `frame-ancestors 'none'`, `form-action 'self'` | Strong | Keep `Cache-Control: private, no-store` on all credential responses | Verify all `/api/developer/**` responses include `no-store` & `X-Request-Id` | All new API routes | None | Medium | Security header & route tests |
| Supply Chain & Packaging | `scripts/package-downloads.mjs`, `SHA256SUMS.txt`, `THIRD-PARTY-NOTICES.txt` | Good | No automated archive secret scan or SBOM | Add `scripts/audit-packages.mjs` + generate CycloneDX-style SBOM JSONs | `scripts/audit-packages.mjs`, `docs/sbom-*.json` | None | Medium | Scripted audit in CI/release |

**Reusable Infrastructure Identified:** NextAuth v5 `auth()` / `Session` / `User`, `PrismaPg` + `inTransaction`, `RateBucket` (`publicLimit` / `admit`), `lockCustomer` + `entitlement` + `checkLimit`, `requireSameOrigin` + `readJsonBody` + `apiError` + `isUuid`, `ReviewMember` workspace authorization, `middleware.ts` strict CSP.

---

## 2. Unified Developer Identity Architecture

- **Authoritative identity:** Existing `User` record (Google / GitHub OAuth). No duplicate accounts.
- **Opaque SHA-256-digested tokens** (preferred over stateless JWTs for instant revocation, zero algorithm-confusion surface, and live permission/suspension reevaluation):
  - Access token: `dma_` + 32 random bytes base64url (**15 minutes** TTL)
  - Refresh token: `dmr_` + 32 random bytes base64url (**30 days** session TTL, rotated every use via `DeveloperRefreshToken`, reuse revokes entire `familyId`)
  - Authorization code: `dmc_` + 32 random bytes base64url (**60 seconds** TTL, single-use, PKCE `S256` mandatory)
  - Device code: `dmd_` + 32 random bytes base64url (**10 minutes** TTL, `XXXX-XXXX` user code hashed with SHA-256, 5s polling floor)
  - Personal access token: `dmp_` + 32 random bytes base64url (default **30 days**, max **365 days**, optional workspace lock, prefix `dmp_<8chars>` stored for display)
- **Why not Auth.js as an OAuth Authorization Server?** NextAuth v5 does not expose OAuth 2.1 Authorization Server endpoints (`/authorize`, `/token`, `/device`). Implementing a minimal, strictly standards-aligned OAuth 2.1 PKCE S256 + RFC 8628 layer *directly on top of* existing NextAuth sessions avoids introducing an external IdP (₹0 cost) or duplicate user store.

```mermaid
flowchart LR
  User["Existing DriftMap User\n(Google / GitHub OAuth)"]
  Web["Next.js Web App\n(NextAuth v5 DB Session)"]
  Consent["/auth/developer\nConsent + Device Verify"]
  API["/api/developer/*\n(Opaque Token AuthZ)"]
  CLI["driftmap-cli\n(OS Keyring / DRIFTMAP_TOKEN)"]
  VSC["VS Code Extension\n(SecretStorage + AuthProvider)"]
  CI["GitHub Actions / CI\n(DRIFTMAP_TOKEN PAT)"]
  DB[("Supabase PostgreSQL 17\nRLS-Locked Tables")]

  User --> Web --> Consent --> API --> DB
  CLI -->|"PKCE S256 or Device Code"| Consent
  CLI -->|"Bearer dma_ / dmp_"| API
  VSC -->|"PKCE S256 + vscode:// URI"| Consent
  VSC -->|"Bearer dma_"| API
  CI -->|"Bearer dmp_ (scoped PAT)"| API
```

### CLI Login Sequence (PKCE S256 & Device)

```mermaid
sequenceDiagram
  participant Dev as Developer
  participant CLI as driftmap-cli
  participant Loop as 127.0.0.1:0/callback
  participant Web as /auth/developer
  participant API as /api/developer/auth/*
  participant DB as PostgreSQL (RLS)

  Dev->>CLI: driftmap login
  CLI->>CLI: Generate state, verifier, S256 challenge
  CLI->>Loop: Bind 127.0.0.1 ephemeral port
  CLI->>Web: Open browser with challenge, state, redirect_uri
  Web->>Dev: Require DriftMap sign-in + explicit consent
  Dev->>Web: Approve requested scopes
  Web->>API: POST /authorize (same-origin CSRF)
  API->>DB: Store SHA-256(code), 60s TTL, S256 challenge
  API-->>Loop: 302 redirect?code=dmc_...&state=...
  Loop->>CLI: Verify state (constant-time), close server
  CLI->>API: POST /token (code + code_verifier + redirect_uri)
  API->>DB: Atomically consume code, verify S256, create session + family
  API-->>CLI: dma_ (15m) + dmr_ (30d) [Cache-Control: no-store]
  CLI->>CLI: Store in OS Credential Manager / Keychain / Secret Service
```

### Token Lifecycle & Rotation

```mermaid
stateDiagram-v2
  [*] --> Active: Authorize / Device Approved
  Active --> Active: Refresh (atomic consume dmr_N, issue dma_N+1 + dmr_N+1)
  Active --> RevokedReuse: Reused dmr_N detected (entire familyId revoked)
  Active --> RevokedUser: Logout / Dashboard Revoke
  Active --> Expired: 30d session TTL elapsed
  RevokedReuse --> [*]
  RevokedUser --> [*]
  Expired --> [*]
```

### Authorization Flow

```mermaid
flowchart TD
  Req["Incoming Request\n(Bearer dma_/dmp_ or Cookie)"] --> Parse{"Extract Credential\n(Header only; no query)"}
  Parse -->|Missing/Invalid| R401["401 Unauthorized"]
  Parse -->|Valid Digest| Lookup["DB Lookup (Active, Unexpired, Unrevoked)"]
  Lookup -->|Not found / Revoked| R401
  Lookup -->|OK| Susp{"Subscription Suspended?"}
  Susp -->|Yes| R403S["403 Forbidden"]
  Susp -->|No| Scope{"Required Scope in Credential?"}
  Scope -->|No| R403["403 Insufficient Scope"]
  Scope -->|Yes| WS{"Workspace Restriction &\nCurrent Owner/ReviewMember Role"}
  WS -->|Denied| R403W["403 Forbidden"]
  WS -->|OK| Quota["Existing Plan Limits / RateBucket"]
  Quota -->|Exceeded| R429["429 Too Many Requests"]
  Quota -->|Allowed| Allow["Execute Handler (no-store)"]
```

---

## 3. STRIDE Threat Model

| ID | Component | Threat (STRIDE) | Prerequisites | Impact | Existing Mitigation | Required Mitigation (Phase 5.16) | Verification | Residual Risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | Browser Auth / Consent | **Spoofing / CSRF** on consent approval | Attacker lures signed-in user to malicious page | Attacker mints CLI/VS Code code under victim | `middleware.ts` `frame-ancestors 'none'`, `requireSameOrigin`, `sec-fetch-site` | Enforce `requireSameOrigin` + `auth()` session + explicit consent click + no GET side effects on `/api/developer/auth/authorize` | Route security unit test + Playwright E2E | Low |
| T2 | Local Loopback Callback | **Interception / Tampering / Network Exposure** | Shared host or malicious LAN client | Stolen auth code or session fixation | N/A (new) | Bind `127.0.0.1` only (never `0.0.0.0`), ephemeral port, exact `/callback` path, constant-time `state` check, reject duplicate callbacks, 120s timeout, immediate close, mandatory PKCE `S256` | CLI loopback unit tests | Low (shared OS user risk inherent to loopback) |
| T3 | Redirect URI Validation | **Open Redirect / Code Interception (I/S)** | Attacker modifies `redirect_uri` query param | Authorization code sent to attacker domain | N/A (new) | Strict allowlist: `http://127.0.0.1:<1024-65535>/callback`, `http://[::1]:<1024-65535>/callback`, `vscode://driftmap.driftmap/auth-callback` only; reject userinfo, fragments, query params, other schemes/hosts | Policy unit tests | Low |
| T4 | Authorization Code | **Replay / Bruteforce (S/R)** | Intercepted or guessed code | Unauthorized session | N/A (new) | 256-bit random code, SHA-256 stored only, 60s TTL, atomic `UPDATE ... WHERE consumedAt IS NULL`, PKCE `S256` `timingSafeEqual`, IP rate limit | DB/unit replay & PKCE tests | Low |
| T5 | Device Authorization | **Polling Abuse / Code Guessing / Phishing (D/S)** | Attacker guesses user code or floods `/token` | Unauthorized session or DoS | `RateBucket` `publicLimit` | 8-char unambiguous alphabet (`30^8 ≈ 656B` combinations, unbiased `crypto.randomInt`), 10m TTL, IP + user rate limits (`10/min` user, `30/min` IP on GET lookup), persistent `intervalSeconds` bump (`+5s`, max `60s`) on `slow_down`, `verification_uri` origin check on CLI, clear warning copy | Device flow + route tests | Low–Medium (user-code phishing mitigated by clear warning copy) |
| T6 | Refresh Tokens | **Token Theft / Replay (S/E)** | Compromised refresh token | Persistent account takeover | N/A (new) | Single-use rotation via `DeveloperRefreshToken`; reusing a spent token commits full `familyId` revocation + `refresh.reuse_detected` event; suspension re-checked on rotation; concurrent race allows at most 1 winner | PG17 concurrent race + reuse tests | Low |
| T7 | Access Tokens & PATs | **Credential Theft / Storage Breach (I)** | DB read-only leak or log leak | Account compromise | RLS zero client grants | Store SHA-256 digests only; prefix `dma_`/`dmp_` for scanning; `Cache-Control: private, no-store`; reject `access_token`/`token`/`refresh_token`/`id_token` query params; never log `Authorization` header; PAT plaintext shown once; digests rejected as bearer tokens | DB + route tests | Low |
| T8 | CLI Credential Storage | **Local Credential Leakage / Injection (I/T)** | Malicious repo, dotfile commit, or `ps` inspection | Token leaked from developer machine | N/A (new) | Native OS keyring only (Win CredManager `DriftMapWin32` via stdin, macOS `security -i` stdin, Linux `secret-tool` stdin) with **base64 JSON encoding** (no quote/backslash/control-char injection); strict `cred.host === host` origin isolation; `redirect: "error"`; zero plaintext fallback; `DRIFTMAP_TOKEN` env fallback | Unit + real Win32 CredMan roundtrip test | Low (compromised local OS account remains out of scope) |
| T9 | VS Code Extension Host | **Token Leak / Malicious Workspace (I/T)** | Untrusted repo or `settings.json` sync | Token exfiltration or unwanted upload | Explicit Workbench handoff modal | `SecretStorage` only with schema validation on restore; zero tokens in `settings.json`/`globalState`/`workspaceState`/logs; zero Webviews (no Webview XSS/CSP surface); `vscode://driftmap.driftmap/auth-callback` strict check; `redirect: "error"` + 15s fetch timeout; error redaction; `workspace.isTrusted` gate | `extensions/vscode/auth.test.cjs` | Low |
| T10 | Workspace Isolation | **IDOR / Cross-Tenant Access / Stale Role (E/I)** | Attacker passes another workspace ID or retains token after removal | Unauthorized data access | `Workspace.userId` & `ReviewMember` checks | Reevaluate workspace ownership/membership, PAT `workspaceId` lock, scopes, and account suspension on **every** request + code exchange + device poll + PAT rotate; never trust embedded role claims | Authz matrix + PG17 cross-tenant & removed-member tests | Low |
| T11 | Database Access | **SQL Injection / Privilege Bypass (T/E)** | Crafted input or client PostgREST access | Data compromise | Prisma parameterized queries + RLS | All queries parameterized; RLS enabled + zero policies + all grants revoked from `PUBLIC`/`anon`/`authenticated`/`service_role` on all 6 new tables; `CHECK ("expiresAt" > "createdAt")` on all 5 expiring tables | `acl-security` + PG17 integration suites | Low |
| T12 | Supply Chain & Artifacts | **Malicious Package / Secret in Bundle (T/I)** | Dev secret, test fixture, or vulnerable dep bundled | Consumer compromise | `THIRD-PARTY-NOTICES.txt`, `SHA256SUMS.txt` | `scripts/audit-packages.mjs` scans every entry of `.tgz` & `.vsix` (including `dma_`/`dmr_`/`dmp_`, lifecycle hooks, forbidden paths); `.vscodeignore` excludes `*.test.cjs` and `.gitignore`; lockfile-accurate CycloneDX 1.5 SBOMs (`argparse`/`js-yaml`/`zod`); checksum-verified, **not** digitally signed | Artifact audit script + SHA-256 verification | Medium (unsigned until GitHub/npm provenance or code-signing approved) |
| T13 | Public Auth Endpoints | **DoS / Brute Force / Bypass (D)** | High request volume or spoofed headers | DB/function quota exhaustion | `RateBucket` (`publicLimit`, `admit`) | Strict 8 KiB body cap checked before DB access (`413`), `Content-Type: application/json` (`415`), PostgreSQL-backed distributed `RateBucket`, `ipKey` ignores spoofable `X-Forwarded-For` and uses Vercel edge `x-real-ip` (fail-closed `"unknown"` bucket if absent), bounded opportunistic 90d pruning | Route + rate-limit tests | Low |

**Security disclaimer:** No system provides absolute security. Residual risks above include compromised local OS accounts, phishing of device user codes, and lack of OS code-signing certificates (artifacts provide SHA-256 integrity hashes only).

---

## 4. Phase 5.16.19 Independent Security Review & Findings

Reviewed draft PR #36 (`786c9487ab8d66f075a95cc880a8614e3090a6e4`) against `main` (`296472507f4f081bec5b3921ef09d37b2cfd7e1a`) using OWASP ASVS/API Security, OAuth 2.0 Security BCP (RFC 9700), PKCE (RFC 7636), OAuth for Native Apps (RFC 8252), Device Authorization (RFC 8628), and Token Revocation (RFC 7009).

| ID | Severity | Affected File(s) | Finding | Remediation & Verification |
| --- | --- | --- | --- | --- |
| F1 | **CRITICAL** | `frontend/bin/auth.ts` | Windows Credential Manager P/Invoke compiled `CREDENTIAL` as nested type `Win32.CredMan+CREDENTIAL` while PowerShell referenced `[Win32.CREDENTIAL]` — `set`/`get` always failed on Windows. | Replaced with `Add-Type -TypeDefinition` declaring `namespace DriftMapWin32` (`CREDENTIAL` + `CredMan`). Verified via real Windows Credential Manager roundtrip test in `cli-auth.test.ts` (passed on Win32). |
| F2 | **HIGH** | `frontend/app/signin/page.tsx` | `/signin` ignored `callbackUrl` (only accepting `returnTo=/billing...`), breaking CLI/VS Code browser OAuth and `/settings/developer-access` redirects after sign-in. | Added strict allowlist (`<=1024` chars, no `\\`, no `//`, only `/settings/developer-access` or `/auth/developer(?query)`). Verified by `identity-routes.test.ts` open-redirect tests. |
| F3 | **HIGH** | `frontend/bin/auth.ts`, `extensions/vscode/src/auth.ts` | Missing `redirect: "error"` on `fetch()` calls risked forwarding `Authorization: Bearer` headers on unexpected 3xx redirects. | Added `redirect: "error"` to all CLI and VS Code `fetch()` calls (+ `AbortSignal.timeout(15_000)` in VS Code). Verified in `cli-auth.test.ts` and `auth.test.cjs`. |
| F4 | **HIGH** | `frontend/lib/developer/identity-service.ts` | Missing `suspended` entitlement checks on `issuePkceAuthorizationCode`, `exchangePkceAuthorizationCode`, `decideDeviceAuthorization`, `pollDeviceToken`, and `rotateRefreshToken`; `rotatePersonalAccessToken` lacked `lockCustomer`, `suspended`, `expiresAt > now`, and workspace membership re-check; exchange/poll did not re-check workspace membership. | Added all checks inside transactions (returning `{ ok: false, error }` so security events commit). Verified in `tests/integration/developer-identity.test.ts`. |
| F5 | **HIGH** | `frontend/lib/developer/identity-auth.ts`, `frontend/app/api/developer/**` | `requireBrowserSession(..., true)` allowed mutations when both `Origin` and `Sec-Fetch-Site` were absent; developer mutation routes lacked `Content-Type: application/json` (`415`), `SyntaxError`/`RangeError` mapping (`400`/`413`), and `publicLimit` rate limits; `revoke` ran `publicLimit` before `readJsonBody` (returning `500` on oversized bodies). | Required `Origin` or `Sec-Fetch-Site` on CSRF mutations; added `requireJsonHeader` (`415`), `publicLimit`, and clean `400`/`413` handling (moving `readJsonBody` before `publicLimit` in `revoke`). Verified in `identity-routes.test.ts`. |
| F6 | **MEDIUM** | `extensions/vscode/.vscodeignore`, `scripts/audit-packages.mjs` | Upgraded `audit-packages.mjs` caught `auth.test.cjs` (and `.gitignore`) packaged inside `driftmap-0.2.0.vsix`; VS Code SBOM used `packages/driftmap` lockfile (`zod 4.6.7`) instead of `frontend` (`zod 4.6.6`) and omitted transitive `argparse 2.0.1`. | Excluded `auth.test.cjs`, `*.test.cjs`, and `.gitignore` in `.vscodeignore`; fixed per-package lockfile SBOMs, added `argparse`, token-prefix scans, and install-script checks. Rebuilt VSIX (8 clean files, 0 issues). |
| F7 | **MEDIUM** | `frontend/bin/auth.ts` | IPv6 loopback check used `"::1"` instead of `"[::1]"`; macOS `security -i` lacked full escaping; `resolveBearerToken` did not verify `cred.host === host`; `openBrowser` did not validate URL scheme; loopback listener not closed in `try/finally`; `--host` without value silently defaulted to prod; `5xx` refresh errors deleted credentials; `slow_down` did not back off; `verification_uri` origin unchecked. | Fixed IPv6 check, base64-encoded payloads on all 3 OS keyrings, enforced `cred.host === host`, validated browser URL, added `try/finally`, rejected bare `--host`, kept creds on `5xx`, deleted on `400`/`401`/`403`, added RFC 8628 `+5s` backoff and `verification_uri` origin check. |
| F8 | **MEDIUM** | `frontend/app/api/developer/sessions/route.ts`, `revoke/route.ts`, `identity-auth.ts`, `consent-client.tsx` | `dmp_` PATs could list interactive sessions; `revoke` exposed `{ revoked: true\|false }` oracle; `resolveUserOrDeveloper` fell back to cookies when given a malformed `Authorization` header; `consent-client.tsx` lacked client-side `redirectTo` prefix guard; `sessions` used hardcoded `"pat-denied"` requestId. | Blocked PATs on `GET /sessions` (`403`), returned uniform `{ revoked: true }` (`200`, RFC 7009), delegated any non-null `Authorization` header to `requireDeveloperToken`, guarded `redirectTo`, propagated `correlationId(request)`. |
| F9 | **MEDIUM** | `extensions/vscode/src/auth.ts`, `extension.ts` | `restore()` skipped schema validation; `expires_in` lacked finite clamping; `refreshIfNeeded` ignored `isTrusted` and treated `403` as offline; `handleUri` skipped `code` format validation; error toast didn't redact token prefixes. | Hardened all 5 items in `extensions/vscode/src/auth.ts` and `extension.ts`; verified in `auth.test.cjs`. |
| F10 | **LOW** | `identity-policy.ts`, `identity-auth.ts`, `migration.sql`, `dashboard-client.tsx`, `device/route.ts` | Minor modulo bias in `generateUserCode` (`30^8`); query-param check missed `refresh_token`/`id_token`; expiring tables lacked `CHECK ("expiresAt" > "createdAt")`; `dashboard-client.tsx` lacked `.catch()` on `res.json()` and network errors; `device/route.ts` didn't verify `http(s)` origin. | Switched to `crypto.randomInt`, expanded query-param blocklist, added `CHECK` on all 5 expiring tables, added safe error handling in `dashboard-client.tsx`, validated protocol in `device/route.ts`. |

---

## 5. Developer API Authorization Matrix

| Endpoint | Method | Credential Types | Required Scopes | Workspace AuthZ | Role Requirement | Subscription / Suspension | Rate Limit (`RateBucket`) | Revocation Behavior |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/api/developer/auth/authorize` | `GET` | Browser cookie only | N/A | N/A | Authenticated user | N/A (lookup only) | `10/min` user + `30/min` IP | Rejects unauthenticated (`401`); uniform `404` for invalid/expired code |
| `/api/developer/auth/authorize` | `POST` | Browser cookie + CSRF (`Origin`/`Sec-Fetch-Site`) + `application/json` | N/A | If `workspaceId` set: owner or `ReviewMember` | Owner / Member | Suspended blocked (`403`) | `30/min` user | Same-origin enforced; single-use code (60s TTL) |
| `/api/developer/auth/device` | `POST` | Public (`application/json`, max 8 KiB) | Validated allowlist | N/A | N/A | N/A | `20/min` IP | Device code 10m TTL, hashed digest only |
| `/api/developer/auth/token` | `POST` | Public (`application/json`, max 8 KiB) | Bound to code/device/session | Re-checked on exchange/poll | Re-checked on exchange/poll | Suspended blocked (`403`) | `60/min` IP + RFC 8628 backoff | Single-use code/device; atomic refresh rotation + family reuse revocation |
| `/api/developer/auth/revoke` | `POST` | Bearer or JSON body (max 8 KiB) | N/A | N/A | Token holder | N/A | `60/min` IP | Immediate `revokedAt=now`; uniform `200 { revoked: true }` (RFC 7009) |
| `/api/developer/me` | `GET` | Bearer `dma_` / `dmp_` | `profile:read` | Scoped to PAT `workspaceId` if locked | Token holder | Suspended blocked (`403`) | `60/min` user | Immediate `401` once revoked/expired |
| `/api/developer/workspaces` | `GET` | Bearer `dma_` / `dmp_` | `workspaces:read` | Owner + `ReviewMember`; PAT restricted | Owner / Member | Suspended blocked (`403`) | `60/min` user | Immediate `401` once revoked/expired |
| `/api/developer/workspaces` | `PATCH` | Bearer `dma_` only (`application/json`) | `workspaces:read` | Owner + `ReviewMember` | Owner / Member | Suspended blocked (`403`) | `30/min` user | PATs rejected (`400`); immediate `401` once revoked |
| `/api/developer/sessions` | `GET` | Cookie or Bearer `dma_` (`dmp_` blocked `403`) | `profile:read` | User's own sessions only | Self | Suspended blocked (`403` for `dma_`) | `60/min` user | Immediate `401` once revoked |
| `/api/developer/sessions` | `DELETE` | Browser cookie + CSRF + `application/json` | N/A | User's own sessions only | Self | Authenticated user | `30/min` user | Immediate `revokedAt=now` on target/client/all |
| `/api/developer/tokens` | `GET` | Browser cookie only | N/A | User's own PAT metadata only | Self | Authenticated user | `60/min` user | Never exposes plaintext or `tokenDigest` |
| `/api/developer/tokens` | `POST` | Browser cookie + CSRF + `application/json` | Requested allowlist | If `workspaceId` set: owner or `ReviewMember` | Owner / Member | Suspended (`403`) + `tokens` plan limit (`checkLimit`) | `20/min` user | Plaintext returned once (`201`) |
| `/api/developer/tokens` | `PATCH` | Browser cookie + CSRF + `application/json` | Preserved from existing PAT | Re-checked if `workspaceId` set | Owner / Member | Suspended (`403`), expired (`404`), `lockCustomer` | `20/min` user | Old PAT revoked atomically; new plaintext shown once |
| `/api/developer/tokens` | `DELETE` | Browser cookie + CSRF + `application/json` | N/A | User's own PAT only | Self | Authenticated user | `30/min` user | Immediate `revokedAt=now` |
| `/api/developer/security/activity` | `GET` | Browser cookie only | N/A | User's own events only | Self | Authenticated user | `60/min` user | Never stores raw tokens |
| `/api/v1/workspaces` | `GET` | Cookie or Bearer `dma_` / `dmp_` | `workspaces:read` | Owner only; PAT `workspaceId` locked | Owner | `metered()` (`workspace.list`) + suspended (`403`) | `admit()` rpm/burst | Immediate `401` once revoked |

**Note:** Developer tokens (`dma_`/`dmp_`) are NOT accepted on `/api/admin/**`, `/api/billing/**`, `/api/developer/tokens`, or `DELETE /api/developer/sessions`.

---

## 6. Cross-Platform Verification Matrix

| Platform | Credential Store | Status in Phase 5.16.19 | Evidence |
| --- | --- | --- | --- |
| **Windows (`win32`)** | Windows Credential Manager (`DriftMapWin32` P/Invoke via stdin, base64 + `:driftmap-complete` confirmation) | **Real OS verified (local + CI)** | `cli-auth.test.ts` roundtrip passed locally and on `windows-latest` CI (runs `50904338628`, `51149080061`) |
| **macOS (`darwin`)** | macOS Keychain (`/usr/bin/security -i` via stdin, base64) | **Real OS verified (CI `b9bea50`)** | Run `50904338628` (`macos-latest`, unlocked temp keychain) passed 10/13 (3 skipped). Run `51149080061` timed out acquiring a hosted macOS arm64 runner (capacity, not test failure). |
| **Linux (`linux`)** | Secret Service (`secret-tool` via stdin, base64) | **Real OS verified (CI `b9bea50` + `42c6e6c`)** | `ubuntu-latest` verified BOTH graceful failure without plaintext fallback (`DRIFTMAP_TEST_NO_KEYRING=1`) AND real `gnome-keyring-daemon` + `secret-tool` roundtrip (`DRIFTMAP_TEST_OS_KEYRING=1`) in runs `50904338628` & `51149080061`. |
| **Headless / SSH / Containers / CI** | `DRIFTMAP_TOKEN` env var (ephemeral, never written to disk) | **Unit verified** | `cli-auth.test.ts` covers env usage, zero keyring writes, and redaction |
| **VS Code Desktop** | `vscode.SecretStorage` + `AuthenticationProvider` | **Mocked unit + isolated VSIX install verified** | `auth.test.cjs` + `code --install-extension` (`driftmap.driftmap@0.2.0`) |
| **VS Code Remote SSH / WSL / Dev Containers** | `SecretStorage` + external URI handler | **Not live-tested (requires remote host)** | Uses official `vscode.env.openExternal` + `registerUriHandler` (no hardcoded localhost callback) |

---

## 7. Free Artifact Provenance & Integrity Options (₹0)

Current release artifacts include **SHA-256 integrity checksums** (`SHA256SUMS.txt` + `manifest.json`), which detect accidental corruption or tampering relative to `driftmap.in`, **not** cryptographic code signatures (no Authenticode, Apple notarization, or Sigstore signature yet).

Free zero-cost hardening options when ready to publish (not executed without approval):
1. **GitHub Actions Artifact Attestations (`actions/attest-build-provenance`)** — free for public repositories (Sigstore/Fulcio keyless SLSA provenance verifiable via `gh attestation verify`).
2. **npm Provenance (`npm publish --provenance`)** — free with GitHub Actions OIDC trusted publishing when publishing `driftmap-cli` to npm.
3. **VS Code Marketplace verification** — requires publisher domain verification (`driftmap.in` DNS TXT record, free); Marketplace re-serves signed VSIX packages over HTTPS.

---

## 8. Rollback & Recovery Procedures

1. **Application rollback:** Redeploy previous immutable Vercel deployment (`296472507f4f081bec5b3921ef09d37b2cfd7e1a`). Existing cookie auth, local CLI, and local VS Code comparison remain 100% compatible.
2. **Database rollback:** New migration `20261222000000_developer_identity` is purely additive — do NOT drop tables during routine application rollback (preserves audit trail and allows clean forward fix).
3. **Emergency credential revocation:** Operators can revoke all active developer sessions/PATs globally via SQL: `UPDATE "DeveloperSession" SET "revokedAt"=now(), "revocationReason"='incident' WHERE "revokedAt" IS NULL;` and `UPDATE "PersonalAccessToken" SET "revokedAt"=now(), "revocationReason"='incident' WHERE "revokedAt" IS NULL;`
4. **Incident response:** Review `DeveloperSecurityEvent` filtered by `event IN ('refresh.reuse_detected', 'authz.denied', 'login.failed')`.
