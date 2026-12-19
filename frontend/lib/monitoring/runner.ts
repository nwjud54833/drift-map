import { createHash } from "node:crypto";
import type { Monitor, MonitorRunOutcome, MonitorStatus } from "@/generated/prisma/client";
import { compareContracts } from "@/lib/contract/compare";
import { OpenApiParseError, parseOpenApiText } from "@/lib/contract/openapi";
import type { StoredContract } from "@/lib/contract/types";
import { decryptSecret } from "@/lib/outbound/crypto";
import { safeFetch, SafeFetchError } from "@/lib/outbound/safe-fetch";
import { lockCustomer, type Tx } from "@/lib/saas/ledger";
import { quotaMode } from "@/lib/saas/rollout";
import { recordMonitorUsage } from "./config";
import { enqueueAlerts } from "./deliveries";
import { processIncidentTransition } from "./incidents";
import { effectiveMonitorLimits, monitorRuntimeConfig, monitorsEnabled } from "./limits";

export interface ClaimedMonitor {
  monitor: Monitor;
  slotAt: Date;
  leaseOwner: string;
  leaseVersion: bigint;
  manual: boolean;
}

export interface ExecutionOutcome {
  monitorId: string;
  outcome: MonitorRunOutcome;
  httpStatus: number | null;
  latencyMs: number;
  responseBytes: number | null;
  contractHash: string | null;
  baselineSnapshotId: string | null;
  breaking: number;
  warning: number;
  safe: number;
  info: number;
  errorCode: string | null;
  etag: string | null;
  lastModified: string | null;
  nextStatus: MonitorStatus;
  incidentKind: "healthy" | "breaking_drift" | "downtime" | "latency" | "unexpected_status";
  incidentSummary: string;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Performs outbound fetch + contract comparison WITHOUT holding any DB locks.
 * Never logs headers, tokens, or response bodies.
 */
export async function executeMonitorProbe(
  monitor: Monitor,
  baselineContract: StoredContract | null,
  deps: { fetchFn?: typeof safeFetch; deadlineMs?: number; baselineSnapshotId?: string | null; bypassEnvGate?: boolean } = {},
): Promise<ExecutionOutcome> {
  const baselineSnapshotId = deps.baselineSnapshotId ?? null;
  if (!deps.bypassEnvGate && !monitorsEnabled()) {
    return {
      monitorId: monitor.id,
      outcome: "error",
      httpStatus: null,
      latencyMs: 0,
      responseBytes: null,
      contractHash: null,
      baselineSnapshotId,
      breaking: 0,
      warning: 0,
      safe: 0,
      info: 0,
      errorCode: "monitoring_disabled",
      etag: monitor.etag,
      lastModified: monitor.lastModified,
      nextStatus: monitor.status,
      incidentKind: "healthy",
      incidentSummary: "API monitoring is disabled.",
    };
  }
  const fetchFn = deps.fetchFn ?? safeFetch;
  const cfg = monitorRuntimeConfig();
  // Invalidate cached ETag/Last-Modified/hash whenever the workspace baseline snapshot changes.
  const baselineChanged =
    baselineSnapshotId !== monitor.lastBaselineSnapshotId &&
    (baselineSnapshotId !== null || monitor.lastBaselineSnapshotId !== null);
  const baseHeaders: Record<string, string> = {
    accept: "application/json, application/yaml, text/yaml;q=0.9, */*;q=0.1",
    "user-agent": "DriftMap-Monitor/1.0",
  };

  if (monitor.encryptedAuthHeader) {
    try {
      const value = decryptSecret(monitor.encryptedAuthHeader, `monitor:${monitor.userId}:${monitor.id}:auth`);
      baseHeaders.authorization = value;
    } catch {
      return {
        monitorId: monitor.id,
        outcome: "error",
        httpStatus: null,
        latencyMs: 0,
        responseBytes: null,
        contractHash: null,
        baselineSnapshotId,
        breaking: 0,
        warning: 0,
        safe: 0,
        info: 0,
        errorCode: "decrypt_error",
        etag: monitor.etag,
        lastModified: monitor.lastModified,
        nextStatus: "degraded",
        incidentKind: "downtime",
        incidentSummary: `${monitor.name} could not decrypt its configured authentication header.`,
      };
    }
  }

  // Optional health probe runs before fetching the full OpenAPI document.
  if (monitor.healthUrl) {
    const sameOrigin = (() => {
      try {
        return new URL(monitor.healthUrl).origin === new URL(monitor.targetUrl).origin;
      } catch {
        return false;
      }
    })();
    try {
      const hRes = await fetchFn(monitor.healthUrl, {
        method: "GET",
        headers: sameOrigin ? baseHeaders : { "user-agent": "DriftMap-Monitor/1.0" },
        maxRedirects: 2,
        maxBytes: 64 * 1024,
        requestTimeoutMs: Math.min(monitor.timeoutMs, 5_000),
        deadlineMs: 6_000,
      });
      if (!monitor.expectedStatus.includes(hRes.status)) {
        return {
          monitorId: monitor.id,
          outcome: "http_error",
          httpStatus: hRes.status,
          latencyMs: hRes.latencyMs,
          responseBytes: hRes.bytes,
          contractHash: null,
          baselineSnapshotId,
          breaking: 0,
          warning: 0,
          safe: 0,
          info: 0,
          errorCode: `health_http_${hRes.status}`,
          etag: monitor.etag,
          lastModified: monitor.lastModified,
          nextStatus: hRes.status >= 500 ? "failing" : "degraded",
          incidentKind: hRes.status >= 500 ? "downtime" : "unexpected_status",
          incidentSummary: `${monitor.name} health probe returned HTTP ${hRes.status}.`,
        };
      }
    } catch (err) {
      const code = err instanceof SafeFetchError ? err.code : "network_error";
      return {
        monitorId: monitor.id,
        outcome: code === "timeout" ? "timeout" : code === "ssrf_blocked" ? "ssrf_blocked" : "error",
        httpStatus: null,
        latencyMs: 0,
        responseBytes: null,
        contractHash: null,
        baselineSnapshotId,
        breaking: 0,
        warning: 0,
        safe: 0,
        info: 0,
        errorCode: `health_${code}`,
        etag: monitor.etag,
        lastModified: monitor.lastModified,
        nextStatus: "failing",
        incidentKind: "downtime",
        incidentSummary: `${monitor.name} health probe failed (${code.replace("_", " ")}).`,
      };
    }
  }

  // Optional conditional request headers avoid re-downloading unchanged specs (only when baseline is unchanged).
  const requestHeaders = { ...baseHeaders };
  if (!baselineChanged) {
    if (monitor.etag) requestHeaders["if-none-match"] = monitor.etag;
    if (monitor.lastModified) requestHeaders["if-modified-since"] = monitor.lastModified;
  }

  let res;
  try {
    res = await fetchFn(monitor.targetUrl, {
      method: "GET",
      headers: requestHeaders,
      maxRedirects: 3,
      maxBytes: cfg.maxResponseBytes,
      requestTimeoutMs: Math.min(monitor.timeoutMs, cfg.maxProbeTimeoutMs),
      deadlineMs: deps.deadlineMs ?? Math.min(monitor.timeoutMs + 1_500, cfg.maxProbeTimeoutMs + 1_500),
    });
  } catch (err) {
    const code = err instanceof SafeFetchError ? err.code : "network_error";
    const outcome: MonitorRunOutcome =
      code === "timeout" ? "timeout" : code === "ssrf_blocked" ? "ssrf_blocked" : "error";
    return {
      monitorId: monitor.id,
      outcome,
      httpStatus: null,
      latencyMs: 0,
      responseBytes: null,
      contractHash: null,
      baselineSnapshotId,
      breaking: 0,
      warning: 0,
      safe: 0,
      info: 0,
      errorCode: code,
      etag: monitor.etag,
      lastModified: monitor.lastModified,
      nextStatus: "failing",
      incidentKind: "downtime",
      incidentSummary: `${monitor.name} failed to respond (${code.replace("_", " ")}).`,
    };
  }

  if (res.status === 304 && !baselineChanged) {
    const slow = res.latencyMs > monitor.latencyThresholdMs;
    // Do not falsely resolve an open breaking_drift incident on HTTP 304!
    const stillBreaking = monitor.lastBreakingCount > 0;
    return {
      monitorId: monitor.id,
      outcome: stillBreaking ? "not_modified" : slow ? "latency_alert" : "not_modified",
      httpStatus: 304,
      latencyMs: res.latencyMs,
      responseBytes: 0,
      contractHash: monitor.lastContractHash,
      baselineSnapshotId,
      breaking: monitor.lastBreakingCount,
      warning: 0,
      safe: 0,
      info: 0,
      errorCode: slow ? "latency_threshold" : null,
      etag: res.headers.etag ?? monitor.etag,
      lastModified: res.headers["last-modified"] ?? monitor.lastModified,
      nextStatus: stillBreaking ? "failing" : slow ? "degraded" : "healthy",
      incidentKind: stillBreaking ? "breaking_drift" : slow ? "latency" : "healthy",
      incidentSummary: stillBreaking
        ? `${monitor.name} unchanged (HTTP 304); ${monitor.lastBreakingCount} breaking change${monitor.lastBreakingCount === 1 ? "" : "s"} still active.`
        : slow
          ? `${monitor.name} responded in ${res.latencyMs}ms (threshold ${monitor.latencyThresholdMs}ms).`
          : `${monitor.name} unchanged (HTTP 304, ${res.latencyMs}ms).`,
    };
  }

  if (!monitor.expectedStatus.includes(res.status)) {
    return {
      monitorId: monitor.id,
      outcome: "http_error",
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      responseBytes: res.bytes,
      contractHash: null,
      baselineSnapshotId,
      breaking: monitor.lastBreakingCount,
      warning: 0,
      safe: 0,
      info: 0,
      errorCode: `http_${res.status}`,
      etag: monitor.etag,
      lastModified: monitor.lastModified,
      nextStatus: res.status >= 500 ? "failing" : "degraded",
      incidentKind: res.status >= 500 ? "downtime" : "unexpected_status",
      incidentSummary: `${monitor.name} returned unexpected HTTP ${res.status} (expected ${monitor.expectedStatus.join(", ")}).`,
    };
  }

  const hash = sha256(res.body);
  const nextEtag = res.headers.etag ?? monitor.etag;
  const nextLastMod = res.headers["last-modified"] ?? monitor.lastModified;

  // Latency check takes precedence over unchanged hash skip; skip cache whenever baseline changed.
  const slow = res.latencyMs > monitor.latencyThresholdMs;
  if (!baselineChanged && monitor.lastContractHash && monitor.lastContractHash === hash) {
    const stillBreaking = monitor.lastBreakingCount > 0;
    return {
      monitorId: monitor.id,
      outcome: stillBreaking ? "unchanged" : slow ? "latency_alert" : "unchanged",
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      responseBytes: res.bytes,
      contractHash: hash,
      baselineSnapshotId,
      breaking: monitor.lastBreakingCount,
      warning: 0,
      safe: 0,
      info: 0,
      errorCode: slow ? "latency_threshold" : null,
      etag: nextEtag,
      lastModified: nextLastMod,
      nextStatus: stillBreaking ? "failing" : slow ? "degraded" : "healthy",
      incidentKind: stillBreaking ? "breaking_drift" : slow ? "latency" : "healthy",
      incidentSummary: stillBreaking
        ? `${monitor.name} contract unchanged; ${monitor.lastBreakingCount} breaking change${monitor.lastBreakingCount === 1 ? "" : "s"} still active.`
        : slow
          ? `${monitor.name} responded in ${res.latencyMs}ms (threshold ${monitor.latencyThresholdMs}ms).`
          : `${monitor.name} healthy (HTTP ${res.status}, ${res.latencyMs}ms).`,
    };
  }

  let candidate;
  try {
    candidate = parseOpenApiText(res.body);
  } catch (err) {
    const isParse = err instanceof OpenApiParseError;
    return {
      monitorId: monitor.id,
      outcome: "parse_error",
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      responseBytes: res.bytes,
      contractHash: hash,
      baselineSnapshotId,
      breaking: 0,
      warning: 0,
      safe: 0,
      info: 0,
      errorCode: isParse ? "openapi_invalid" : "parse_error",
      etag: nextEtag,
      lastModified: nextLastMod,
      nextStatus: "degraded",
      incidentKind: "unexpected_status",
      incidentSummary: `${monitor.name} returned an invalid OpenAPI contract.`,
    };
  }

  if (!baselineContract) {
    return {
      monitorId: monitor.id,
      outcome: slow ? "latency_alert" : "ok",
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      responseBytes: res.bytes,
      contractHash: hash,
      baselineSnapshotId,
      breaking: 0,
      warning: 0,
      safe: 0,
      info: 0,
      errorCode: slow ? "latency_threshold" : null,
      etag: nextEtag,
      lastModified: nextLastMod,
      nextStatus: slow ? "degraded" : "healthy",
      incidentKind: slow ? "latency" : "healthy",
      incidentSummary: `${monitor.name} contract fetched (no workspace baseline assigned yet).`,
    };
  }

  const changes = compareContracts(baselineContract, candidate, monitor.direction);
  let breaking = 0;
  let warning = 0;
  let safe = 0;
  let info = 0;
  for (const ch of changes) {
    if (ch.severity === "breaking") breaking += 1;
    else if (ch.severity === "warning") warning += 1;
    else if (ch.severity === "safe") safe += 1;
    else info += 1;
  }

  if (breaking > 0) {
    return {
      monitorId: monitor.id,
      outcome: "drift",
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      responseBytes: res.bytes,
      contractHash: hash,
      baselineSnapshotId,
      breaking,
      warning,
      safe,
      info,
      errorCode: null,
      etag: nextEtag,
      lastModified: nextLastMod,
      nextStatus: "failing",
      incidentKind: "breaking_drift",
      incidentSummary: `${monitor.name} detected ${breaking} breaking change${breaking === 1 ? "" : "s"} (${warning} warning, ${safe} safe).`,
    };
  }

  if (slow) {
    return {
      monitorId: monitor.id,
      outcome: "latency_alert",
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      responseBytes: res.bytes,
      contractHash: hash,
      baselineSnapshotId,
      breaking,
      warning,
      safe,
      info,
      errorCode: "latency_threshold",
      etag: nextEtag,
      lastModified: nextLastMod,
      nextStatus: "degraded",
      incidentKind: "latency",
      incidentSummary: `${monitor.name} responded in ${res.latencyMs}ms (threshold ${monitor.latencyThresholdMs}ms).`,
    };
  }

  return {
    monitorId: monitor.id,
    outcome: changes.length > 0 ? "drift" : "ok",
    httpStatus: res.status,
    latencyMs: res.latencyMs,
    responseBytes: res.bytes,
    contractHash: hash,
    baselineSnapshotId,
    breaking,
    warning,
    safe,
    info,
    errorCode: null,
    etag: nextEtag,
    lastModified: nextLastMod,
    nextStatus: warning > 0 ? "degraded" : "healthy",
    incidentKind: "healthy",
    incidentSummary: `${monitor.name} healthy (${warning} warning, ${safe} safe, ${info} info).`,
  };
}

/**
 * Commits a finished probe result using strict lease fencing (`leaseOwner` + `leaseVersion`).
 * If another worker reclaimed the monitor after the lease expired, the late write is discarded
 * and recorded as `outcome: "stale"` without altering Monitor state or opening incidents.
 */
export async function commitMonitorResult(
  tx: Tx,
  claimed: ClaimedMonitor,
  result: ExecutionOutcome,
  now = new Date(),
): Promise<{ fenced: boolean; queuedAlerts: number }> {
  const { monitor, leaseOwner, leaseVersion, slotAt, manual } = claimed;

  // Consistent lock ordering: Subscription -> Monitor -> UsagePeriod/Counter -> Incident -> AlertDelivery.
  await lockCustomer(tx, monitor.userId);

  // Exponential backoff on failures capped at the monitor's scheduled interval.
  const isFailure =
    result.incidentKind === "downtime" ||
    result.incidentKind === "unexpected_status" ||
    result.incidentKind === "latency";
  const nextFailures = isFailure ? monitor.consecutiveFailures + 1 : 0;
  const backoffMin = isFailure ? Math.min(monitor.intervalMinutes, Math.pow(2, Math.min(nextFailures - 1, 4))) : monitor.intervalMinutes;
  const nextRunAt = new Date(now.getTime() + backoffMin * 60_000);

  // Lease fencing check: ONLY the worker holding the active leaseVersion may mutate Monitor.
  const fencedUpdate = await tx.monitor.updateMany({
    where: { id: monitor.id, leaseOwner, leaseVersion },
    data: {
      leaseOwner: null,
      leaseUntil: null,
      status: monitor.enabled ? result.nextStatus : "paused",
      etag: result.etag,
      lastModified: result.lastModified,
      lastContractHash: result.contractHash ?? monitor.lastContractHash,
      lastBaselineSnapshotId: result.baselineSnapshotId,
      lastBreakingCount: result.breaking,
      consecutiveFailures: nextFailures,
      lastStatusCode: result.httpStatus,
      lastLatencyMs: result.latencyMs,
      lastErrorCode: result.errorCode,
      lastRunAt: now,
      nextRunAt: manual ? monitor.nextRunAt : nextRunAt,
    },
  });

  if (fencedUpdate.count === 0) {
    await tx.monitorRun.upsert({
      where: { monitorId_slotAt: { monitorId: monitor.id, slotAt } },
      create: {
        monitorId: monitor.id,
        slotAt,
        leaseVersion,
        finishedAt: now,
        outcome: "stale",
        errorCode: "lease_fenced",
        manual,
      },
      update: {},
    });
    return { fenced: true, queuedAlerts: 0 };
  }

  await tx.monitorRun.upsert({
    where: { monitorId_slotAt: { monitorId: monitor.id, slotAt } },
    create: {
      monitorId: monitor.id,
      slotAt,
      leaseVersion,
      finishedAt: now,
      outcome: result.outcome,
      httpStatus: result.httpStatus,
      latencyMs: result.latencyMs,
      responseBytes: result.responseBytes,
      contractHash: result.contractHash,
      breaking: result.breaking,
      warning: result.warning,
      safe: result.safe,
      info: result.info,
      errorCode: result.errorCode,
      manual,
    },
    update: {
      finishedAt: now,
      outcome: result.outcome,
      httpStatus: result.httpStatus,
      latencyMs: result.latencyMs,
      responseBytes: result.responseBytes,
      contractHash: result.contractHash,
      breaking: result.breaking,
      warning: result.warning,
      safe: result.safe,
      info: result.info,
      errorCode: result.errorCode,
    },
  });

  // Charge dedicated `monitorChecks` counter (never `apiRequests`).
  const { used, max } = await recordMonitorUsage(tx, monitor.userId, now);
  if (quotaMode() === "observe" && used > max) {
    await tx.usageEvent.create({
      data: { userId: monitor.userId, operation: "observe", resource: "monitorChecks", outcome: "would_reject", quantity: 0 },
    });
  }

  const transition = await processIncidentTransition(tx, {
    monitor,
    kind: result.incidentKind,
    severity:
      result.incidentKind === "breaking_drift" || result.incidentKind === "downtime"
        ? "breaking"
        : result.incidentKind === "healthy"
          ? "safe"
          : "warning",
    summary: result.incidentSummary,
    contractHash: result.contractHash,
    breaking: result.breaking,
    warning: result.warning,
    httpStatus: result.httpStatus,
    latencyMs: result.latencyMs,
    now,
  });

  const queuedAlerts = await enqueueAlerts(tx, monitor.userId, transition.alerts, now);
  return { fenced: false, queuedAlerts };
}

export async function canRunMonthlyCheck(tx: Tx, userId: string, now = new Date()): Promise<boolean> {
  // Dedicated monitorChecks ceiling ALWAYS applies (even when DRIFTMAP_QUOTAS is "observe")
  // to protect shared scheduler capacity from runaway polling.
  const { limits, suspended } = await effectiveMonitorLimits(tx, userId, now);
  if (suspended) return false;
  if (quotaMode() === "off") return true;
  // Read-only lookup avoids creating UsagePeriod rows concurrently without holding lockCustomer.
  const period = await tx.usagePeriod.findFirst({
    where: { userId, end: { gt: now } },
    orderBy: { start: "desc" },
    select: { id: true },
  });
  if (!period) return limits.monthlyChecks > 0;
  const counter = await tx.usageCounter.findUnique({
    where: { periodId_resource: { periodId: period.id, resource: "monitorChecks" } },
  });
  return Number(counter?.used ?? 0) < limits.monthlyChecks;
}
