import { entitlement, periodFor, type Tx } from "@/lib/saas/ledger";
import { quotaMode } from "@/lib/saas/rollout";
import { serializeMonitor } from "./config";
import { effectiveMonitorLimits, monitorRuntimeConfig } from "./limits";
import { getQueueBacklog } from "./scheduler";

function percentile(sorted: number[], pct: number): number | null {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return sorted[idx];
}

export async function loadMonitoringOverview(tx: Tx, userId: string, now = new Date()) {
  const { planId, limits } = await effectiveMonitorLimits(tx, userId, now);
  const access = await entitlement(tx, userId, now);
  const period = await periodFor(tx, access);
  const counter = await tx.usageCounter.findUnique({
    where: { periodId_resource: { periodId: period.id, resource: "monitorChecks" } },
  });
  const usedChecks = Number(counter?.used ?? 0);

  const monitors = await tx.monitor.findMany({
    where: { userId },
    orderBy: [{ enabled: "desc" }, { status: "asc" }, { createdAt: "desc" }],
    include: { workspace: { select: { name: true } } },
  });

  const workspaces = await tx.workspace.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, direction: true, baselineSnapshotId: true },
  });

  const since24h = new Date(now.getTime() - 24 * 3_600_000);
  const monitorIds = monitors.map((m) => m.id);
  const recentRuns = monitorIds.length
    ? await tx.monitorRun.findMany({
        where: { monitorId: { in: monitorIds }, startedAt: { gte: since24h } },
        select: { monitorId: true, outcome: true, latencyMs: true, startedAt: true },
        orderBy: { startedAt: "asc" },
        take: 1000,
      })
    : [];

  const okOutcomes = new Set(["ok", "not_modified", "unchanged"]);
  const totalRuns = recentRuns.length;
  const healthyRuns = recentRuns.filter((r) => okOutcomes.has(r.outcome) || r.outcome === "drift").length;
  const availability24h = totalRuns > 0 ? Math.round((healthyRuns / totalRuns) * 1000) / 10 : null;
  const latencies = recentRuns
    .map((r) => r.latencyMs)
    .filter((n): n is number => typeof n === "number" && n >= 0)
    .sort((a, b) => a - b);

  // Per-monitor compact latency sparkline (up to last 12 runs)
  const sparkByMonitor = new Map<string, number[]>();
  for (const r of recentRuns) {
    if (typeof r.latencyMs !== "number") continue;
    const arr = sparkByMonitor.get(r.monitorId) ?? [];
    arr.push(r.latencyMs);
    if (arr.length > 12) arr.shift();
    sparkByMonitor.set(r.monitorId, arr);
  }

  const incidents = await tx.incident.findMany({
    where: { userId },
    orderBy: [{ state: "asc" }, { openedAt: "desc" }],
    include: { monitor: { select: { name: true } } },
    take: 30,
  });

  const channels = await tx.alertChannel.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { id: true, kind: true, name: true, urlHint: true, events: true, enabled: true, createdAt: true },
  });

  const deliveries = channels.length
    ? await tx.alertDelivery.findMany({
        where: { channelId: { in: channels.map((c) => c.id) } },
        orderBy: { createdAt: "desc" },
        include: { channel: { select: { name: true, kind: true } } },
        take: 30,
      })
    : [];

  const counts = {
    total: monitors.length,
    active: monitors.filter((m) => m.enabled).length,
    healthy: monitors.filter((m) => m.enabled && m.status === "healthy").length,
    degraded: monitors.filter((m) => m.enabled && m.status === "degraded").length,
    failing: monitors.filter((m) => m.enabled && m.status === "failing").length,
    paused: monitors.filter((m) => !m.enabled).length,
    openIncidents: incidents.filter((i) => i.state === "open").length,
  };

  const runtime = monitorRuntimeConfig();
  return {
    planId,
    quotaMode: quotaMode(),
    monitorsEnabled: runtime.enabled,
    limits,
    usage: {
      activeMonitors: counts.active,
      channels: channels.length,
      monthlyChecks: usedChecks,
      periodEnd: period.end.toISOString(),
    },
    counts,
    metrics: {
      availability24h,
      p50LatencyMs: percentile(latencies, 50),
      p95LatencyMs: percentile(latencies, 95),
      runs24h: totalRuns,
    },
    monitors: monitors.map((m) => ({
      ...serializeMonitor(m),
      latencySeries: sparkByMonitor.get(m.id) ?? [],
    })),
    workspaces,
    incidents: incidents.map((i) => ({
      id: i.id,
      monitorId: i.monitorId,
      monitorName: i.monitor.name,
      kind: i.kind,
      severity: i.severity,
      state: i.state,
      summary: i.summary,
      openedAt: i.openedAt.toISOString(),
      lastSeenAt: i.lastSeenAt.toISOString(),
      acknowledgedAt: i.acknowledgedAt?.toISOString() ?? null,
      resolvedAt: i.resolvedAt?.toISOString() ?? null,
    })),
    channels: channels.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
    deliveries: deliveries.map((d) => ({
      id: d.id,
      event: d.event,
      state: d.state,
      attempts: d.attempts,
      httpStatus: d.httpStatus,
      latencyMs: d.latencyMs,
      errorCode: d.errorCode,
      channelName: d.channel.name,
      channelKind: d.channel.kind,
      createdAt: d.createdAt.toISOString(),
      sentAt: d.sentAt?.toISOString() ?? null,
    })),
  };
}

export async function loadMonitorDetail(tx: Tx, userId: string, monitorId: string, now = new Date()) {
  const monitor = await tx.monitor.findFirst({
    where: { id: monitorId, userId },
    include: { workspace: { select: { name: true } } },
  });
  if (!monitor) return null;

  const runs = await tx.monitorRun.findMany({
    where: { monitorId: monitor.id },
    orderBy: { startedAt: "desc" },
    take: 50,
  });

  const incidents = await tx.incident.findMany({
    where: { monitorId: monitor.id, userId },
    orderBy: { openedAt: "desc" },
    take: 25,
  });

  const okSet = new Set(["ok", "not_modified", "unchanged", "drift"]);
  const validRuns = runs.filter((r) => r.outcome !== "stale");
  const okCount = validRuns.filter((r) => okSet.has(r.outcome)).length;
  const latencies = validRuns
    .map((r) => r.latencyMs)
    .filter((n): n is number => typeof n === "number")
    .sort((a, b) => a - b);

  return {
    monitor: {
      ...serializeMonitor(monitor),
      lastRunAt: monitor.lastRunAt?.toISOString() ?? null,
      nextRunAt: monitor.nextRunAt.toISOString(),
      createdAt: monitor.createdAt.toISOString(),
      updatedAt: monitor.updatedAt.toISOString(),
    },
    metrics: {
      availability: validRuns.length ? Math.round((okCount / validRuns.length) * 1000) / 10 : null,
      p50LatencyMs: percentile(latencies, 50),
      p95LatencyMs: percentile(latencies, 95),
      totalRuns: validRuns.length,
    },
    runs: runs.map((r) => ({
      id: r.id,
      outcome: r.outcome,
      httpStatus: r.httpStatus,
      latencyMs: r.latencyMs,
      responseBytes: r.responseBytes,
      breaking: r.breaking,
      warning: r.warning,
      safe: r.safe,
      info: r.info,
      errorCode: r.errorCode,
      manual: r.manual,
      startedAt: r.startedAt.toISOString(),
    })),
    incidents: incidents.map((i) => ({
      id: i.id,
      kind: i.kind,
      severity: i.severity,
      state: i.state,
      summary: i.summary,
      openedAt: i.openedAt.toISOString(),
      acknowledgedAt: i.acknowledgedAt?.toISOString() ?? null,
      resolvedAt: i.resolvedAt?.toISOString() ?? null,
    })),
    asOf: now.toISOString(),
  };
}

export async function loadOwnerMonitorAnalytics(tx: Tx, now = new Date()) {
  const backlog = await getQueueBacklog(tx, now);
  const state = await tx.monitorSystemState.findUnique({ where: { id: "default" } });
  const [counts] = await tx.$queryRaw<
    Array<{ total: number; enabled: number; failing: number; open_incidents: number; runs_24h: number; failed_deliveries_24h: number }>
  >`
    SELECT
      (SELECT count(*)::int FROM "Monitor") AS total,
      (SELECT count(*)::int FROM "Monitor" WHERE enabled = true) AS enabled,
      (SELECT count(*)::int FROM "Monitor" WHERE enabled = true AND status = 'failing') AS failing,
      (SELECT count(*)::int FROM "Incident" WHERE state = 'open') AS open_incidents,
      (SELECT count(*)::int FROM "MonitorRun" WHERE "startedAt" >= ${new Date(now.getTime() - 86_400_000)}) AS runs_24h,
      (SELECT count(*)::int FROM "AlertDelivery" WHERE state = 'failed' AND "createdAt" >= ${new Date(now.getTime() - 86_400_000)}) AS failed_deliveries_24h`;
  return {
    backlog,
    state: state
      ? {
          paused: state.paused,
          reason: state.reason,
          lastTickAt: state.lastTickAt?.toISOString() ?? null,
          lastTickClaimed: state.lastTickClaimed,
          lastTickProcessed: state.lastTickProcessed,
          lastTickDurationMs: state.lastTickDurationMs,
        }
      : null,
    counts: counts ?? {
      total: 0,
      enabled: 0,
      failing: 0,
      open_incidents: 0,
      runs_24h: 0,
      failed_deliveries_24h: 0,
    },
  };
}
