import { z } from "zod";
import { encryptSecret, generateWebhookSigningSecret } from "@/lib/outbound/crypto";
import { sanitizeTargetHint, validateHttpsTargetUrl } from "@/lib/outbound/ip";
import { assertMonitorsEnabled, effectiveMonitorLimits, MONITOR_CHANNEL_EVENTS } from "./limits";
import { Denied } from "@/lib/saas/policy";
import { entitlement, lockCustomer, type Tx } from "@/lib/saas/ledger";
import { quotaMode } from "@/lib/saas/rollout";

export const createMonitorSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    workspaceId: z.string().uuid(),
    targetUrl: z.string().trim().min(1).max(2048),
    healthUrl: z.string().trim().min(1).max(2048).nullable().optional(),
    direction: z.enum(["response", "request", "event"]).default("response"),
    intervalMinutes: z.number().int().min(15).max(1440).default(60),
    timeoutMs: z.number().int().min(1000).max(10000).default(8000),
    expectedStatus: z.array(z.number().int().min(100).max(599)).min(1).max(10).default([200]),
    latencyThresholdMs: z.number().int().min(100).max(30000).default(3000),
    cooldownMinutes: z.number().int().min(5).max(1440).default(30),
    failureThreshold: z.number().int().min(1).max(10).default(2),
    authHeader: z.string().trim().min(1).max(1024).nullable().optional(),
  })
  .strict();

export const updateMonitorSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    targetUrl: z.string().trim().min(1).max(2048).optional(),
    healthUrl: z.string().trim().min(1).max(2048).nullable().optional(),
    direction: z.enum(["response", "request", "event"]).optional(),
    intervalMinutes: z.number().int().min(15).max(1440).optional(),
    timeoutMs: z.number().int().min(1000).max(10000).optional(),
    expectedStatus: z.array(z.number().int().min(100).max(599)).min(1).max(10).optional(),
    latencyThresholdMs: z.number().int().min(100).max(30000).optional(),
    cooldownMinutes: z.number().int().min(5).max(1440).optional(),
    failureThreshold: z.number().int().min(1).max(10).optional(),
    enabled: z.boolean().optional(),
    authHeader: z.string().trim().min(1).max(1024).nullable().optional(),
  })
  .strict();

export const createChannelSchema = z
  .object({
    kind: z.enum(["slack", "discord", "webhook"]),
    name: z.string().trim().min(1).max(100),
    url: z.string().trim().min(1).max(2048),
    events: z.array(z.enum(MONITOR_CHANNEL_EVENTS)).min(1).max(MONITOR_CHANNEL_EVENTS.length).default([
      "breaking_drift",
      "downtime",
      "recovery",
    ]),
  })
  .strict();

function validateAuthHeaderValue(raw: string): { value: string; hint: string } {
  if (/[\r\n\0]/.test(raw)) {
    throw new Denied("Authentication header cannot contain control characters.", 409, "invalid_header");
  }
  const scheme = raw.split(/\s+/)[0];
  const hint = /^Bearer$/i.test(scheme)
    ? `Bearer ••••${raw.slice(-4)}`
    : /^Basic$/i.test(scheme)
      ? "Basic ••••"
      : `Custom ••••${raw.slice(-4)}`;
  return { value: raw, hint: hint.slice(0, 48) };
}

function validateChannelUrlForKind(kind: "slack" | "discord" | "webhook", rawUrl: string): URL {
  const url = validateHttpsTargetUrl(rawUrl);
  if (!url) {
    throw new Denied("Channel URL must be a public HTTPS URL on port 443.", 409, "invalid_url");
  }
  const host = url.hostname.toLowerCase();
  if (kind === "slack" && host !== "hooks.slack.com" && host !== "hooks.slack-gov.com") {
    throw new Denied("Slack channel URL must use hooks.slack.com.", 409, "invalid_url");
  }
  if (
    kind === "discord" &&
    !((host === "discord.com" || host === "discordapp.com") && url.pathname.startsWith("/api/webhooks/"))
  ) {
    throw new Denied("Discord channel URL must use discord.com/api/webhooks/.", 409, "invalid_url");
  }
  return url;
}

export async function enforceMonitorLimit(
  tx: Tx,
  userId: string,
  resource: "maxMonitors" | "maxChannels" | "minIntervalMinutes",
  proposedValue: number,
) {
  const { suspended, limits } = await effectiveMonitorLimits(tx, userId);
  if (suspended) throw new Denied("Account suspended. Contact support.", 403, "suspended");
  const mode = quotaMode();

  // Minimum interval floor of 15 min is always enforced regardless of observe mode.
  if (resource === "minIntervalMinutes") {
    if (proposedValue < 15) {
      throw new Denied("Minimum monitoring interval is 15 minutes.", 409, "interval_too_short");
    }
    if (mode !== "off" && proposedValue < limits.minIntervalMinutes) {
      if (mode === "observe") {
        await tx.usageEvent.create({
          data: { userId, operation: "observe", resource: "monitorInterval", outcome: "would_reject", quantity: 0 },
        });
      }
      throw new Denied(
        `Your plan supports a minimum interval of ${limits.minIntervalMinutes} minutes.`,
        429,
        "monitorInterval",
      );
    }
    return;
  }

  const max = limits[resource];
  if (mode === "off" || proposedValue <= max) return;
  if (mode === "observe") {
    await tx.usageEvent.create({
      data: { userId, operation: "observe", resource, outcome: "would_reject", quantity: 0 },
    });
  }
  // Monitoring resource caps remain active as operational safeguards even in observe mode.
  throw new Denied(
    `${resource === "maxMonitors" ? "Active monitor" : "Alert channel"} limit (${max}) reached. Upgrade your plan or remove an existing item.`,
    429,
    resource,
    undefined,
    max,
  );
}

export function serializeMonitor(m: {
  id: string;
  workspaceId: string;
  name: string;
  targetUrl: string;
  healthUrl: string | null;
  direction: string;
  intervalMinutes: number;
  timeoutMs: number;
  expectedStatus: number[];
  latencyThresholdMs: number;
  cooldownMinutes: number;
  failureThreshold: number;
  enabled: boolean;
  status: string;
  authHeaderHint: string | null;
  lastStatusCode: number | null;
  lastLatencyMs: number | null;
  lastErrorCode: string | null;
  consecutiveFailures: number;
  lastRunAt: Date | null;
  nextRunAt: Date;
  createdAt: Date;
  updatedAt: Date;
  workspace?: { name: string } | null;
}) {
  return {
    id: m.id,
    workspaceId: m.workspaceId,
    workspaceName: m.workspace?.name ?? null,
    name: m.name,
    targetUrl: m.targetUrl,
    healthUrl: m.healthUrl,
    direction: m.direction,
    intervalMinutes: m.intervalMinutes,
    timeoutMs: m.timeoutMs,
    expectedStatus: m.expectedStatus,
    latencyThresholdMs: m.latencyThresholdMs,
    cooldownMinutes: m.cooldownMinutes,
    failureThreshold: m.failureThreshold,
    enabled: m.enabled,
    status: m.status,
    hasAuthHeader: Boolean(m.authHeaderHint),
    authHeaderHint: m.authHeaderHint,
    lastStatusCode: m.lastStatusCode,
    lastLatencyMs: m.lastLatencyMs,
    lastErrorCode: m.lastErrorCode,
    consecutiveFailures: m.consecutiveFailures,
    lastRunAt: m.lastRunAt,
    nextRunAt: m.nextRunAt,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

export async function createMonitor(tx: Tx, userId: string, raw: z.infer<typeof createMonitorSchema>) {
  assertMonitorsEnabled();
  await lockCustomer(tx, userId);
  const access = await entitlement(tx, userId);
  if (access.state === "suspended") throw new Denied("Account suspended.", 403, "suspended");

  const workspace = await tx.workspace.findFirst({
    where: { id: raw.workspaceId, userId },
    select: { id: true, name: true },
  });
  if (!workspace) throw new Denied("Workspace not found.", 403, "workspace_not_found");

  const target = validateHttpsTargetUrl(raw.targetUrl);
  if (!target) throw new Denied("Target URL must be a public HTTPS URL on port 443.", 409, "invalid_url");
  if (raw.healthUrl) {
    if (!validateHttpsTargetUrl(raw.healthUrl)) {
      throw new Denied("Health URL must be a public HTTPS URL on port 443.", 409, "invalid_url");
    }
  }

  const activeCount = await tx.monitor.count({ where: { userId, enabled: true } });
  await enforceMonitorLimit(tx, userId, "maxMonitors", activeCount + 1);
  await enforceMonitorLimit(tx, userId, "minIntervalMinutes", raw.intervalMinutes);

  const id = crypto.randomUUID();
  let encryptedAuthHeader: string | null = null;
  let authHeaderHint: string | null = null;
  if (raw.authHeader) {
    const validated = validateAuthHeaderValue(raw.authHeader);
    encryptedAuthHeader = encryptSecret(validated.value, `monitor:${userId}:${id}:auth`);
    authHeaderHint = validated.hint;
  }

  const created = await tx.monitor.create({
    data: {
      id,
      userId,
      workspaceId: workspace.id,
      name: raw.name,
      targetUrl: target.toString(),
      healthUrl: raw.healthUrl ? new URL(raw.healthUrl).toString() : null,
      direction: raw.direction,
      intervalMinutes: raw.intervalMinutes,
      timeoutMs: raw.timeoutMs,
      expectedStatus: [...new Set(raw.expectedStatus)].sort((a, b) => a - b),
      latencyThresholdMs: raw.latencyThresholdMs,
      cooldownMinutes: raw.cooldownMinutes,
      failureThreshold: raw.failureThreshold,
      encryptedAuthHeader,
      authHeaderHint,
      enabled: true,
      status: "healthy",
      nextRunAt: new Date(),
    },
    include: { workspace: { select: { name: true } } },
  });
  return serializeMonitor(created);
}

export async function updateMonitor(
  tx: Tx,
  userId: string,
  monitorId: string,
  patch: z.infer<typeof updateMonitorSchema>,
) {
  // Always allow pausing (enabled: false) as an emergency stop even when monitoring is disabled.
  const isPauseOnly = Object.keys(patch).length === 1 && patch.enabled === false;
  if (!isPauseOnly) assertMonitorsEnabled();
  await lockCustomer(tx, userId);
  const existing = await tx.monitor.findFirst({ where: { id: monitorId, userId } });
  if (!existing) return null;

  if (patch.targetUrl !== undefined && !validateHttpsTargetUrl(patch.targetUrl)) {
    throw new Denied("Target URL must be a public HTTPS URL on port 443.", 409, "invalid_url");
  }
  if (patch.healthUrl && !validateHttpsTargetUrl(patch.healthUrl)) {
    throw new Denied("Health URL must be a public HTTPS URL on port 443.", 409, "invalid_url");
  }
  if (patch.intervalMinutes !== undefined) {
    await enforceMonitorLimit(tx, userId, "minIntervalMinutes", patch.intervalMinutes);
  }
  if (patch.enabled === true && !existing.enabled) {
    const activeCount = await tx.monitor.count({ where: { userId, enabled: true } });
    await enforceMonitorLimit(tx, userId, "maxMonitors", activeCount + 1);
  }

  let encryptedAuthHeader = existing.encryptedAuthHeader;
  let authHeaderHint = existing.authHeaderHint;
  if (patch.authHeader === null) {
    encryptedAuthHeader = null;
    authHeaderHint = null;
  } else if (typeof patch.authHeader === "string") {
    const validated = validateAuthHeaderValue(patch.authHeader);
    encryptedAuthHeader = encryptSecret(validated.value, `monitor:${userId}:${existing.id}:auth`);
    authHeaderHint = validated.hint;
  }

  const targetChanged = patch.targetUrl !== undefined && new URL(patch.targetUrl).toString() !== existing.targetUrl;
  const nextEnabled = patch.enabled ?? existing.enabled;
  const updated = await tx.monitor.update({
    where: { id: existing.id },
    data: {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.targetUrl !== undefined ? { targetUrl: new URL(patch.targetUrl).toString() } : {}),
      ...(targetChanged
        ? { etag: null, lastModified: null, lastContractHash: null, lastBaselineSnapshotId: null, lastBreakingCount: 0 }
        : {}),
      ...(patch.healthUrl !== undefined ? { healthUrl: patch.healthUrl ? new URL(patch.healthUrl).toString() : null } : {}),
      ...(patch.direction !== undefined ? { direction: patch.direction } : {}),
      ...(patch.intervalMinutes !== undefined ? { intervalMinutes: patch.intervalMinutes } : {}),
      ...(patch.timeoutMs !== undefined ? { timeoutMs: patch.timeoutMs } : {}),
      ...(patch.expectedStatus !== undefined
        ? { expectedStatus: [...new Set(patch.expectedStatus)].sort((a, b) => a - b) }
        : {}),
      ...(patch.latencyThresholdMs !== undefined ? { latencyThresholdMs: patch.latencyThresholdMs } : {}),
      ...(patch.cooldownMinutes !== undefined ? { cooldownMinutes: patch.cooldownMinutes } : {}),
      ...(patch.failureThreshold !== undefined ? { failureThreshold: patch.failureThreshold } : {}),
      enabled: nextEnabled,
      status: nextEnabled ? (existing.status === "paused" ? "healthy" : existing.status) : "paused",
      ...(patch.enabled === true && !existing.enabled ? { nextRunAt: new Date() } : {}),
      encryptedAuthHeader,
      authHeaderHint,
    },
    include: { workspace: { select: { name: true } } },
  });
  return serializeMonitor(updated);
}

export async function createAlertChannel(tx: Tx, userId: string, raw: z.infer<typeof createChannelSchema>) {
  assertMonitorsEnabled();
  await lockCustomer(tx, userId);
  const url = validateChannelUrlForKind(raw.kind, raw.url);
  const existingCount = await tx.alertChannel.count({ where: { userId } });
  await enforceMonitorLimit(tx, userId, "maxChannels", existingCount + 1);

  const id = crypto.randomUUID();
  const encryptedUrl = encryptSecret(url.toString(), `channel:${userId}:${id}:url`);
  const signingSecret = raw.kind === "webhook" ? generateWebhookSigningSecret() : null;
  const encryptedSecret = signingSecret
    ? encryptSecret(signingSecret, `channel:${userId}:${id}:secret`)
    : null;

  const created = await tx.alertChannel.create({
    data: {
      id,
      userId,
      kind: raw.kind,
      name: raw.name,
      encryptedUrl,
      urlHint: sanitizeTargetHint(url.toString()),
      encryptedSecret,
      events: [...new Set(raw.events)],
      enabled: true,
    },
    select: { id: true, kind: true, name: true, urlHint: true, events: true, enabled: true, createdAt: true },
  });

  // Signing secret is returned ONCE on creation and never exposed again.
  return { ...created, signingSecret };
}

export async function reserveMonthlyCheck(tx: Tx, userId: string, now = new Date()) {
  const { changeCounter, periodFor } = await import("@/lib/saas/ledger");
  const { notify } = await import("@/lib/saas/notifications");
  // Serialize both manual and scheduled admissions. Charge an attempt before
  // outbound I/O, including timeouts and fenced results, exactly once.
  await lockCustomer(tx, userId);
  const { limits, suspended } = await effectiveMonitorLimits(tx, userId, now);
  if (suspended) return false;
  const period = await periodFor(tx, await entitlement(tx, userId, now));
  const counter = await tx.usageCounter.findUnique({
    where: { periodId_resource: { periodId: period.id, resource: "monitorChecks" } },
  });
  if (Number(counter?.used ?? 0) >= limits.monthlyChecks) return false;
  const used = await changeCounter(tx, period.id, "monitorChecks", 1);
  if (limits.monthlyChecks > 0 && used * 100 >= 80 * limits.monthlyChecks) {
    const level = used >= limits.monthlyChecks ? 100 : used * 10 >= limits.monthlyChecks * 9 ? 90 : 80;
    await notify(tx, userId, [
      {
        key: `limit:monitorChecks:${period.start.toISOString()}:${level}`,
        kind: "Usage",
        message: `Monthly monitor checks reached ${level}% of your allowance (${used.toLocaleString("en-US")} of ${limits.monthlyChecks.toLocaleString("en-US")}).`,
      },
    ]);
  }
  return true;
}
