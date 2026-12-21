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
| T5 | Device Authorization | **Polling Abuse / Code Guessing / Phishing (D/S)** | Attacker guesses user code or floods `/token` | Unauthorized session or DoS | `RateBucket` `publicLimit` | 8-char unambiguous alphabet (`32^8 ≈ 1.1T` combinations), 10m TTL, IP rate limit, enforce `intervalSeconds` (`slow_down`), user sees client/scopes + explicit Approve/Deny button | Device flow tests | Low–Medium (user-code phishing mitigated by clear warning copy) |
| T6 | Refresh Tokens | **Token Theft / Replay (S/E)** | Compromised refresh token | Persistent account takeover | N/A (new) | Single-use rotation via `DeveloperRefreshToken`; reusing a spent token immediately revokes entire `familyId` and logs `refresh.reuse_detected` | Refresh rotation + reuse detection tests | Low |
| T7 | Access Tokens & PATs | **Credential Theft / Storage Breach (I)** | DB read-only leak or log leak | Account compromise | RLS zero client grants | Store SHA-256 digests only; prefix `dma_`/`dmp_` for scanning; `Cache-Control: private, no-store`; never accept in query params; never log `Authorization` header; PAT plaintext shown once | DB test checking digest-only storage + log audit | Low |
| T8 | CLI Credential Storage | **Local Credential Leakage (I)** | Malicious repo, dotfile commit, or `ps` inspection | Token leaked from developer machine | N/A (new) | Native OS keyring only (Win CredManager via stdin `advapi32`, macOS `security -i` stdin, Linux `secret-tool` stdin). Zero plaintext fallback on disk. `DRIFTMAP_TOKEN` env fallback for headless/CI | Keyring adapter tests + redaction tests | Low (compromised local OS account remains out of scope) |
| T9 | VS Code Extension Host | **Token Leak / Malicious Workspace (I/T)** | Untrusted repo or `settings.json` sync | Token exfiltration or unwanted upload | Explicit Workbench handoff modal | `SecretStorage` only; zero tokens in `settings.json`/`globalState`/`workspaceState`/logs; respect `vscode.workspace.isTrusted` before any cloud action | Extension unit tests + VSIX inspection | Low |
| T10 | Workspace Isolation | **IDOR / Cross-Tenant Access / Stale Role (E/I)** | Attacker passes another workspace ID or retains token after removal | Unauthorized data access | `Workspace.userId` & `ReviewMember` checks | Reevaluate workspace ownership/membership, PAT `workspaceId` lock, scopes, and account suspension on **every** request; never trust embedded role claims | Authz matrix tests + PG17 cross-tenant tests | Low |
| T11 | Database Access | **SQL Injection / Privilege Bypass (T/E)** | Crafted input or client PostgREST access | Data compromise | Prisma parameterized queries + RLS | All queries parameterized; RLS enabled + zero policies + all grants revoked from `PUBLIC`/`anon`/`authenticated`/`service_role` on all 6 new tables | `acl-security` PG17 test suite | Low |
| T12 | Supply Chain & Artifacts | **Malicious Package / Secret in Bundle (T/I)** | Dev secret or vulnerable dep bundled | Consumer compromise | `THIRD-PARTY-NOTICES.txt`, `SHA256SUMS.txt` | `scripts/audit-packages.mjs` scans every entry of `.tgz` & `.vsix`; CycloneDX-style SBOM JSONs; zero runtime deps in CLI/VSIX; honest disclosure that artifacts are checksum-verified, not code-signed | Artifact audit script + SHA-256 verification | Medium (unsigned binaries until code-signing cert approved) |
| T13 | Public Auth Endpoints | **DoS / Brute Force (D)** | High request volume | DB/function quota exhaustion | `RateBucket` (`publicLimit`, `admit`) | Strict body-size cap (8 KiB on auth routes), IP rate limits on `/device` and `/token`, bounded opportunistic event pruning (90d) | Rate-limit & oversized body tests | Low |

**Security disclaimer:** No system provides absolute security. Residual risks above include compromised local OS accounts, phishing of device user codes, and lack of OS code-signing certificates (artifacts provide SHA-256 integrity hashes only).

---

## 4. Rollback & Recovery Procedures

1. **Application rollback:** Redeploy previous immutable Vercel deployment (`296472507f4f081bec5b3921ef09d37b2cfd7e1a`). Existing cookie auth, local CLI, and local VS Code comparison remain 100% compatible.
2. **Database rollback:** New migration `20261222000000_developer_identity` is purely additive — do NOT drop tables during routine application rollback (preserves audit trail and allows clean forward fix).
3. **Emergency credential revocation:** Operators can revoke all active developer sessions/PATs globally via SQL: `UPDATE "DeveloperSession" SET "revokedAt"=now(), "revocationReason"='incident' WHERE "revokedAt" IS NULL;` and `UPDATE "PersonalAccessToken" SET "revokedAt"=now(), "revocationReason"='incident' WHERE "revokedAt" IS NULL;`
4. **Incident response:** Review `DeveloperSecurityEvent` filtered by `event IN ('refresh.reuse_detected', 'authz.denied', 'login.failed')`.
