import type { AlertChannel, AlertChannelKind } from "@/generated/prisma/client";
import { decryptSecret, signWebhookPayload } from "@/lib/outbound/crypto";
import { safeFetch, SafeFetchError } from "@/lib/outbound/safe-fetch";
import type { Tx } from "@/lib/saas/ledger";
import type { AlertRequest } from "./incidents";
import { monitorsEnabled } from "./limits";

const MAX_DELIVERY_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000];

function scrubText(value: string, max = 300): string {
  return (
    value
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/@/g, "@\u200b") || "(empty)"
  );
}

export function formatChannelBody(
  kind: AlertChannelKind,
  event: string,
  summary: string,
  monitorName: string,
  details: Record<string, unknown>,
  deliveryId: string,
  timestampIso: string,
): string {
  const safeName = scrubText(monitorName, 120);
  const safeSummary = scrubText(summary, 320);
  const isRecovery = event === "recovery";
  const color = isRecovery ? 0x34d399 : event === "latency" ? 0xfbbf24 : 0xfb7185;
  const heading = isRecovery ? `Recovered: ${safeName}` : `Alert (${event.replace("_", " ")}): ${safeName}`;

  if (kind === "slack") {
    return JSON.stringify({
      text: `${heading} — ${safeSummary}`,
      blocks: [
        { type: "header", text: { type: "plain_text", text: heading.slice(0, 150) } },
        { type: "section", text: { type: "mrkdwn", text: `${safeSummary}\n_Monitor:_ ${safeName} · _UTC:_ ${timestampIso}` } },
      ],
    });
  }
  if (kind === "discord") {
    return JSON.stringify({
      content: `${heading} — ${safeSummary}`,
      allowed_mentions: { parse: [] },
      embeds: [
        {
          title: heading.slice(0, 256),
          description: safeSummary,
          color,
          timestamp: timestampIso,
          fields: Object.entries(details)
            .filter(([, v]) => v !== null && v !== undefined)
            .slice(0, 6)
            .map(([k, v]) => ({ name: scrubText(k, 40), value: scrubText(String(v), 64), inline: true })),
        },
      ],
    });
  }
  // Generic signed HTTPS webhook payload (at-least-once delivery semantics).
  return JSON.stringify({
    id: deliveryId,
    event,
    monitor: safeName,
    summary: safeSummary,
    timestamp: timestampIso,
    details,
  });
}

/**
 * Enqueues durable idempotent AlertDelivery rows for every enabled subscribed channel.
 * External delivery is at-least-once; receivers should deduplicate by X-DriftMap-Delivery-Id / Idempotency-Key.
 */
export async function enqueueAlerts(tx: Tx, userId: string, alerts: AlertRequest[], now = new Date()): Promise<number> {
  if (!alerts.length) return 0;
  const channels = await tx.alertChannel.findMany({
    where: { userId, enabled: true },
    select: { id: true, events: true },
  });
  if (!channels.length) return 0;

  let queued = 0;
  for (const alert of alerts) {
    for (const channel of channels) {
      if (!channel.events.includes(alert.event)) continue;
      const idempotencyKey = `inc:${alert.incidentId}:${alert.event}:${alert.bucketKey}:${channel.id}`.slice(0, 200);
      const res = await tx.alertDelivery.createMany({
        data: [
          {
            idempotencyKey,
            incidentId: alert.incidentId,
            channelId: channel.id,
            event: alert.event,
            state: "pending",
            nextRetryAt: now,
            payload: {
              monitorName: alert.monitorName,
              summary: alert.summary,
              severity: alert.severity,
              details: alert.details ?? {},
            },
          },
        ],
        skipDuplicates: true,
      });
      queued += res.count;
    }
  }
  return queued;
}

export interface SendDeliveryResult {
  state: "sent" | "pending" | "failed";
  httpStatus: number | null;
  latencyMs: number;
  errorCode: string | null;
  nextRetryAt: Date | null;
}

/**
 * Sends one webhook delivery with DNS pinning, zero redirects, optional HMAC-SHA256 signing,
 * and bounded retry classification (retries 429/5xx/network/timeout; fails permanently on other 4xx/SSRF).
 */
export async function sendAlertToChannel(
  channel: Pick<AlertChannel, "id" | "userId" | "kind" | "encryptedUrl" | "encryptedSecret">,
  delivery: {
    id: string;
    idempotencyKey: string;
    event: string;
    attempts: number;
    payload: Record<string, unknown>;
  },
  deps: { fetchFn?: typeof safeFetch; now?: Date; deadlineAt?: number; bypassEnvGate?: boolean } = {},
): Promise<SendDeliveryResult> {
  if (!deps.bypassEnvGate && !monitorsEnabled()) {
    return {
      state: "failed",
      httpStatus: null,
      latencyMs: 0,
      errorCode: "monitoring_disabled",
      nextRetryAt: null,
    };
  }
  const now = deps.now ?? new Date();
  const fetchFn = deps.fetchFn ?? safeFetch;
  const startedAt = Date.now();
  let url: string;
  let secret: string | null = null;
  try {
    url = decryptSecret(channel.encryptedUrl, `channel:${channel.userId}:${channel.id}:url`);
    if (channel.encryptedSecret) {
      secret = decryptSecret(channel.encryptedSecret, `channel:${channel.userId}:${channel.id}:secret`);
    }
  } catch {
    return { state: "failed", httpStatus: null, latencyMs: 0, errorCode: "decrypt_error", nextRetryAt: null };
  }

  const tsSeconds = Math.floor(now.getTime() / 1000);
  const body = formatChannelBody(
    channel.kind,
    delivery.event,
    String(delivery.payload.summary ?? "DriftMap alert"),
    String(delivery.payload.monitorName ?? "Monitor"),
    (delivery.payload.details as Record<string, unknown>) ?? {},
    delivery.id,
    now.toISOString(),
  );

  const headers: Record<string, string> = {
    "content-type": "application/json",
    "user-agent": "DriftMap-Alert/1.0",
    "x-driftmap-delivery-id": delivery.id,
    "idempotency-key": delivery.idempotencyKey,
    "x-driftmap-timestamp": String(tsSeconds),
  };
  if (secret && channel.kind === "webhook") {
    headers["x-driftmap-signature-256"] = signWebhookPayload(body, secret, tsSeconds);
  }

  try {
    const remaining = Math.min(7_000, (deps.deadlineAt ?? Infinity) - Date.now());
    if (remaining <= 0) throw new SafeFetchError("timeout", "Delivery deadline exceeded.");
    const res = await fetchFn(url, {
      method: "POST",
      headers,
      body,
      maxRedirects: 0,
      maxBytes: 16 * 1024,
      requestTimeoutMs: 5_000,
      deadlineMs: remaining,
    });
    if (res.status >= 200 && res.status < 300) {
      return { state: "sent", httpStatus: res.status, latencyMs: res.latencyMs, errorCode: null, nextRetryAt: null };
    }
    const retryable = res.status === 429 || res.status >= 500;
    const attemptNum = delivery.attempts + 1;
    if (retryable && attemptNum < MAX_DELIVERY_ATTEMPTS) {
      const delay = RETRY_DELAYS_MS[Math.min(attemptNum - 1, RETRY_DELAYS_MS.length - 1)];
      return {
        state: "pending",
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        errorCode: `http_${res.status}`,
        nextRetryAt: new Date(now.getTime() + delay),
      };
    }
    return {
      state: "failed",
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      errorCode: `http_${res.status}`,
      nextRetryAt: null,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const code = err instanceof SafeFetchError ? err.code : "network_error";
    const nonRetryable = code === "ssrf_blocked" || code === "invalid_url";
    const attemptNum = delivery.attempts + 1;
    if (!nonRetryable && attemptNum < MAX_DELIVERY_ATTEMPTS) {
      const delay = RETRY_DELAYS_MS[Math.min(attemptNum - 1, RETRY_DELAYS_MS.length - 1)];
      return {
        state: "pending",
        httpStatus: null,
        latencyMs,
        errorCode: code,
        nextRetryAt: new Date(now.getTime() + delay),
      };
    }
    return { state: "failed", httpStatus: null, latencyMs, errorCode: code, nextRetryAt: null };
  }
}

export async function processDueDeliveries(
  inTx: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>,
  limit = 20,
  now = new Date(),
  fetchFn?: typeof safeFetch,
  options: { deadlineAt?: number; bypassEnvGate?: boolean } = {},
): Promise<{ claimed: number; sent: number; retried: number; failed: number }> {
  if (!options.bypassEnvGate && !monitorsEnabled()) {
    return { claimed: 0, sent: 0, retried: 0, failed: 0 };
  }
  // Claim due rows with SKIP LOCKED so concurrent ticks do not stampede the same webhook.
  const deadlineAt = options.deadlineAt ?? Infinity;
  let sent = 0;
  let retried = 0;
  let failed = 0;
  let count = 0;
  // Claim only work we can start. Leave the rest immediately available.
  while (count < limit && Date.now() + 1_000 < deadlineAt) {
    const rows = await inTx(async (tx) => {
      const claimed = await tx.$queryRaw<Array<{ id: string }>>`
        -- Evaluate the locking selection once, even with a nested-loop plan.
        WITH due AS MATERIALIZED (
          SELECT id FROM "AlertDelivery"
          WHERE state = 'pending' AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= ${now})
          ORDER BY "createdAt" ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "AlertDelivery"
        SET "nextRetryAt" = ${new Date(now.getTime() + 120_000)}
        WHERE id = (SELECT id FROM due)
        RETURNING id`;
      if (!claimed.length) return [];
      return tx.alertDelivery.findMany({
        where: { id: { in: claimed.map((r) => r.id) } },
        include: { channel: true },
      });
    });

    const row = rows[0];
    if (!row || Date.now() + 500 >= deadlineAt) break;
    count++;
    if (!row.channel.enabled) {
      await inTx((tx) =>
        tx.alertDelivery.update({
          where: { id: row.id },
          data: { state: "suppressed", errorCode: "channel_disabled", nextRetryAt: null },
        }),
      );
      continue;
    }
    const result = await sendAlertToChannel(
      row.channel,
      {
        id: row.id,
        idempotencyKey: row.idempotencyKey,
        event: row.event,
        attempts: row.attempts,
        payload: (row.payload as Record<string, unknown>) ?? {},
      },
      { fetchFn, now, deadlineAt: deadlineAt - 500, bypassEnvGate: options.bypassEnvGate },
    );
    await inTx((tx) =>
      tx.alertDelivery.update({
        where: { id: row.id },
        data: {
          state: result.state,
          attempts: { increment: 1 },
          httpStatus: result.httpStatus,
          latencyMs: result.latencyMs,
          errorCode: result.errorCode,
          nextRetryAt: result.nextRetryAt,
          ...(result.state === "sent" ? { sentAt: now } : {}),
        },
      }),
    );
    if (result.state === "sent") sent += 1;
    else if (result.state === "pending") retried += 1;
    else failed += 1;
  }
  return { claimed: count, sent, retried, failed };
}
