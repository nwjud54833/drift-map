# DriftMap Phase 6 — Monitoring Operations, Security & Key Rotation

## 1. Environment Variables (Keep Disabled Until Approved)

| Variable | Purpose | Default |
| :--- | :--- | :--- |
| `DRIFTMAP_MONITORS_ENABLED` | Centralized master gate enforced across scheduler ticks, monitor creation/edits, manual checks, incident mutations, channel creation, and test/scheduled alert delivery (`503 monitoring_disabled`). Pause (`enabled: false`) and delete remain allowed for cleanup | `"off"` (anything other than `"on"` blocks execution) |
| `DRIFTMAP_MONITOR_MAX_PROBE_MS` | Per-monitor hard probe timeout ceiling (1,000–10,000ms) | `8000` |
| `DRIFTMAP_MONITOR_SCHEDULER_PAUSED` | Emergency env pause (also supported via DB `MonitorSystemState.paused`) | unset (`false`) |
| `DRIFTMAP_MONITOR_CRON_SECRET` | 32+ byte bearer token shared with Supabase Vault | required for `POST /api/internal/monitor-tick` |
| `DRIFTMAP_SECRETS_KEY` | Active 32-byte AES-256-GCM key (64 hex chars or base64) | required to encrypt/decrypt channel URLs, HMAC secrets, and auth headers |
| `DRIFTMAP_SECRETS_KEY_ID` | Optional active key identifier (defaults to SHA-256 prefix) | auto-derived |
| `DRIFTMAP_SECRETS_KEYS_PREVIOUS` | Optional JSON map `{"oldId":"<hex\|base64>"}` for zero-downtime key rotation | unset |
| `DRIFTMAP_MONITOR_TICK_LIMIT` | Global monitors claimed per 5-min tick (1–64) | `32` |
| `DRIFTMAP_MONITOR_TENANT_LIMIT` | Max monitors claimed per tenant per tick (1–20) | `5` |
| `DRIFTMAP_MONITOR_CONCURRENCY` | Parallel outbound checks per tick (1–16) | `8` |
| `DRIFTMAP_MONITOR_TICK_DEADLINE_MS` | Soft wall-clock deadline per tick (5,000–55,000) | `45000` |

## 2. Encrypted Envelope Format & Key Rotation

All sensitive monitoring secrets (`AlertChannel.encryptedUrl`, `AlertChannel.encryptedSecret`, `Monitor.encryptedAuthHeader`) use authenticated AES-256-GCM encryption with unique random 12-byte nonces and AAD binding:

```
v1:<keyId>:<iv_b64url>:<tag_b64url>:<ciphertext_b64url>
```

### Zero-Downtime Key Rotation Procedure
1. Move the current `DRIFTMAP_SECRETS_KEY` value into `DRIFTMAP_SECRETS_KEYS_PREVIOUS` under its active `keyId` (e.g. `{"k1":"<old_hex>"}`).
2. Generate a new 32-byte key (`openssl rand -hex 32`), set `DRIFTMAP_SECRETS_KEY` and `DRIFTMAP_SECRETS_KEY_ID="k2"`.
3. Redeploy — existing envelopes encrypted with `k1` decrypt cleanly while all new writes encrypt with `k2`.
4. Run a maintenance script (or let updates re-encrypt rows where `needsReencryption(env) === true`), then remove `k1` from `DRIFTMAP_SECRETS_KEYS_PREVIOUS`.
5. **Recovery note:** Losing the key that encrypted an envelope makes those rows unrecoverable; affected customers must re-enter their webhook URLs or auth headers. Keep an encrypted offline backup of `DRIFTMAP_SECRETS_KEY` in your secret manager.

## 3. Webhook Delivery Semantics (At-Least-Once)

External Slack, Discord, and generic HTTPS webhook delivery is **at-least-once**, not exactly-once.

- Every delivery carries a durable unique `idempotencyKey` (`inc:<incidentId>:<event>:<bucketKey>:<channelId>`).
- Generic HTTPS webhooks include:
  - `X-DriftMap-Delivery-Id`: unique delivery UUID
  - `Idempotency-Key`: durable logical event key
  - `X-DriftMap-Timestamp`: Unix epoch seconds
  - `X-DriftMap-Signature-256`: `t=<ts>,v1=<hex HMAC-SHA256(ts + "." + rawBody, secret)>`
- Receivers should verify the signature using constant-time comparison, reject timestamps older than 5 minutes, and deduplicate by `Idempotency-Key`.

## 4. Scheduler Capacity & Infrastructure Eligibility

- With `MAX_MONITORS_PER_TICK = 32`, `CONCURRENCY = 8`, `MAX_PROBE_TIMEOUT_MS = 8,000`, and a 5-minute tick (`12` ticks/hr): worst-case all-timeout tick is **`32 × 8s / 8 = 32s`**, leaving **`13s` headroom** inside the `45s` soft deadline (`60s` Vercel `maxDuration`). Unstarted monitors are explicitly released immediately rather than waiting for lease expiry. Theoretical ceiling is **`384` checks/hr (`276,480` checks/mo)**.
- **Commercial-use notice:** Vercel's Terms of Service (Section 4) restrict the **Hobby** plan to personal/non-commercial use. Launching DriftMap Monitoring as a paid commercial SaaS requires upgrading to **Vercel Pro** (or hosting the worker on a commercial-eligible platform). Supabase Free permits commercial apps but imposes 500 MB DB, 5 GB egress/month, 7-day inactivity pause, and no automated PITR backups.
