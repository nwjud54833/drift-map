# DriftMap High-Level Backend Architecture

This document summarizes the multi-tenant, production backend architecture introduced in `frontend/`.

## Layering

- **Route Gateway (`frontend/app/api/**`)**: Thin Next.js App Router handlers wrapped with `withApiHandler()` (`lib/server/http.ts`), providing request correlation (`X-Request-Id`), structured JSON logging (`lib/server/logger.ts`), browser origin enforcement, `AppError` status mapping (`lib/server/errors.ts`), cursor pagination, and `Idempotency-Key` support (`lib/server/idempotency.ts`).
- **Auth & RBAC (`frontend/lib/server/authz.ts`, `frontend/auth.ts`)**:
  - Auth.js database sessions automatically provision a personal `Organization` + `owner` `Membership` for new accounts via `events.createUser`.
  - Workspaces support both personal ownership (`organizationId IS NULL`) and multi-tenant `Organization` memberships (`viewer`, `maintainer`, `admin`, `owner`).
  - Plan entitlements (`free`, `pro`, `team`, `enterprise`) live in `lib/server/config.ts`.
- **Service Layer (`frontend/lib/server/services/`)**:
  - `organization-service.ts`: Org lifecycle & RBAC member management.
  - `workspace-service.ts`: Cursor-paginated workspaces, `RulePolicy` overrides, local IndexedDB batch import (`POST /api/v1/workspaces/import-batch`).
  - `snapshot-service.ts`: Content-hashed (`contentSha256`, `byteSize`) snapshots with optional S3/R2 gzip blob offloading (`lib/server/storage.ts`).
  - `diff-service.ts`: Rule-policy-aware semantic diffs & cursor-paginated history.
  - `baseline-service.ts`: `ETag` (`304 Not Modified`) baseline & badge endpoints, deduplicated atomic baseline promotion, structured `CiCheckRun` logging, and signed read-only reviews.
  - `token-service.ts`: DB-backed revocable opaque API tokens (`dm_<scope>_<id>.<secret>`, hashed with `SHA-256` + pepper) with `lastUsedAt` / IP tracking and full backwards compatibility for legacy `v1.*` HMAC tokens.
  - `ci-run-service.ts`: CI check-run tracking (`GET/POST /api/v1/workspaces/[workspaceId]/ci-runs`).
  - `webhook-service.ts`: SSRF-hardened DNS-pinned webhooks (`lib/webhook.ts`) with `X-DriftMap-Signature`, `WebhookDelivery` tracking, and exponential backoff retries via `/api/v1/internal/jobs/webhooks`.
  - `retention-service.ts`: Automated pruning of expired rate-limit buckets, idempotency records, old webhook deliveries, and expired non-active snapshots via `/api/v1/internal/jobs/retention`.
  - `user-service.ts`: Onboarding profile save & self-service account deletion (`DELETE /api/v1/user`).
  - `stripe-service.ts`: Timing-safe Stripe webhook signature verification & automated `Organization.plan` updates (`/api/v1/webhooks/stripe`).

## Distributed Rate Limiting & Optional External Adapters

- `lib/server/rate-limit.ts` uses **Upstash Redis** (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) when configured, falls back to atomic Postgres counters (`RateLimitBucket`), and gracefully degrades to bounded local memory during isolated unit tests.
- `lib/server/storage.ts` uses **S3 / Cloudflare R2** via native AWS SigV4 signed `fetch` for snapshots > 64 KiB when `DRIFTMAP_S3_*` env vars are set, and stores snapshots inline in Postgres otherwise.
