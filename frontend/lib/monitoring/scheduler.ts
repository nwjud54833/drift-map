import type { StoredContract } from "@/lib/contract/types";
import type { safeFetch } from "@/lib/outbound/safe-fetch";
import type { Tx } from "@/lib/saas/ledger";
import { processDueDeliveries } from "./deliveries";
import { effectiveMonitorLimits, monitorRuntimeConfig } from "./limits";
import { reserveMonthlyCheck } from "./config";
import { commitMonitorResult, executeMonitorProbe, type ClaimedMonitor } from "./runner";

export interface BacklogMetrics {
  paused: boolean;
  dueCount: number;
  oldestDueAgeSec: number;
  leasedCount: number;
}

export interface TickSummary {
  skipped: boolean;
  reason?: string;
  backlog: BacklogMetrics;
  claimed: number;
  processed: number;
  fenced: number;
  quotaSkipped: number;
  releasedUnstarted: number;
  deliveries: { claimed: number; sent: number; retried: number; failed: number };
  prunedRuns: number;
  prunedDeliveries: number;
  durationMs: number;
}

/** Floor timestamp to 5-minute scheduler slot for idempotent (monitorId, slotAt) uniqueness. */
export function slotForTime(date: Date, intervalMinutes = 5): Date {
  const ms = intervalMinutes * 60_000;
  return new Date(Math.floor(date.getTime() / ms) * ms);
}

export async function getQueueBacklog(tx: Tx, now = new Date()): Promise<BacklogMetrics> {
  const state = await tx.monitorSystemState.findUnique({ where: { id: "default" } });
  const envPaused = process.env.DRIFTMAP_MONITOR_SCHEDULER_PAUSED === "true";
  const rows = await tx.$queryRaw<Array<{ due: number; oldest_sec: number; leased: number }>>`
    SELECT
      count(*) FILTER (WHERE enabled = true AND "nextRunAt" <= ${now} AND ("leaseUntil" IS NULL OR "leaseUntil" < ${now}))::int AS due,
      coalesce(max(EXTRACT(EPOCH FROM (${now} - "nextRunAt"))) FILTER (WHERE enabled = true AND "nextRunAt" <= ${now}), 0)::int AS oldest_sec,
      count(*) FILTER (WHERE "leaseUntil" IS NOT NULL AND "leaseUntil" >= ${now})::int AS leased
    FROM "Monitor"`;
  const r = rows[0] ?? { due: 0, oldest_sec: 0, leased: 0 };
  return {
    paused: Boolean(state?.paused || envPaused),
    dueCount: r.due,
    oldestDueAgeSec: Math.max(0, r.oldest_sec),
    leasedCount: r.leased,
  };
}

/**
 * Claims due monitors fairly across tenants (`ROW_NUMBER() OVER (PARTITION BY "userId")`)
 * so one tenant with 50 monitors never starves other tenants. Increments `leaseVersion`
 * monotonically for lease fencing.
 */
export async function claimDueMonitors(
  tx: Tx,
  options: {
    limit: number;
    perTenantLimit: number;
    leaseSeconds: number;
    leaseOwner: string;
    now?: Date;
  },
): Promise<ClaimedMonitor[]> {
  const now = options.now ?? new Date();
  const leaseUntil = new Date(now.getTime() + options.leaseSeconds * 1000);
  const slotAt = slotForTime(now, 5);

  const claimedRows = await tx.$queryRaw<Array<{ id: string; leaseVersion: bigint }>>`
    WITH ranked AS (
      SELECT id,
        ROW_NUMBER() OVER (PARTITION BY "userId" ORDER BY "nextRunAt" ASC, id ASC) AS tenant_rank,
        "nextRunAt"
      FROM "Monitor"
      WHERE enabled = true
        AND "nextRunAt" <= ${now}
        AND ("leaseUntil" IS NULL OR "leaseUntil" < ${now})
    ),
    selected AS (
      SELECT r.id
      FROM ranked r
      WHERE r.tenant_rank <= ${options.perTenantLimit}
      ORDER BY r.tenant_rank ASC, r."nextRunAt" ASC
      LIMIT ${options.limit}
    ),
    locked AS (
      SELECT m.id
      FROM "Monitor" m
      JOIN selected s ON s.id = m.id
      WHERE m.enabled = true
        AND (m."leaseUntil" IS NULL OR m."leaseUntil" < ${now})
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "Monitor" m
    SET "leaseOwner" = ${options.leaseOwner},
        "leaseUntil" = ${leaseUntil},
        "leaseVersion" = m."leaseVersion" + 1
    FROM locked
    WHERE m.id = locked.id
    RETURNING m.id, m."leaseVersion" AS "leaseVersion"`;

  if (!claimedRows.length) return [];
  const monitors = await tx.monitor.findMany({
    where: { id: { in: claimedRows.map((r) => r.id) } },
  });
  const versionMap = new Map(claimedRows.map((r) => [r.id, BigInt(r.leaseVersion)]));
  return monitors.map((monitor) => ({
    monitor,
    slotAt,
    leaseOwner: options.leaseOwner,
    leaseVersion: versionMap.get(monitor.id) ?? monitor.leaseVersion,
    manual: false,
  }));
}

/**
 * Plan-aware bounded retention pruning. Each tenant's MonitorRun / AlertDelivery / resolved Incident
 * history is preserved for THEIR entitled retention window (14d Free, 30d Pro, 90d Team, or custom override).
 */
export async function pruneMonitorHistory(
  tx: Tx,
  now = new Date(),
  batchLimit = 500,
  deadlineAt = Infinity,
): Promise<{ prunedRuns: number; prunedDeliveries: number }> {
  const owners = await tx.monitor.findMany({
    select: { userId: true },
    distinct: ["userId"],
  });
  let prunedRuns = 0;
  let prunedDeliveries = 0;

  for (const { userId } of owners) {
    if (Date.now() + 500 >= deadlineAt) break;
    const { limits } = await effectiveMonitorLimits(tx, userId, now);
    const cutoff = new Date(now.getTime() - limits.retentionDays * 86_400_000);

    const runRes = await tx.$executeRaw`
      DELETE FROM "MonitorRun"
      WHERE id IN (
        SELECT mr.id FROM "MonitorRun" mr
        JOIN "Monitor" m ON m.id = mr."monitorId"
        WHERE m."userId" = ${userId} AND mr."startedAt" < ${cutoff}
        LIMIT ${batchLimit}
      )`;
    prunedRuns += Number(runRes);

    const delRes = await tx.$executeRaw`
      DELETE FROM "AlertDelivery"
      WHERE id IN (
        SELECT ad.id FROM "AlertDelivery" ad
        JOIN "AlertChannel" ac ON ac.id = ad."channelId"
        WHERE ac."userId" = ${userId} AND ad."createdAt" < ${cutoff}
        LIMIT ${batchLimit}
      )`;
    prunedDeliveries += Number(delRes);
  }
  return { prunedRuns, prunedDeliveries };
}

/** Bounded-concurrency async pool respecting a shared hard wall-clock deadline; returns unstarted items. */
async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  deadlineAt: number,
  worker: (item: T) => Promise<void>,
): Promise<T[]> {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      if (Date.now() >= deadlineAt) break;
      const current = items[index++];
      await worker(current);
    }
  });
  await Promise.all(runners);
  return items.slice(index);
}

/**
 * Single scheduler tick invoked by Supabase pg_cron + pg_net (or isolated CI test harness).
 * Respects emergency pause, hard global/per-tenant caps, concurrency limits, and total deadline.
 */
export async function runSchedulerTick(
  transact: <T>(fn: (tx: Tx) => Promise<T>, deadlineAt?: number) => Promise<T>,
  options: { now?: Date; fetchFn?: typeof safeFetch; bypassEnvGate?: boolean } = {},
): Promise<TickSummary> {
  const startedAt = Date.now();
  const now = options.now ?? new Date();
  const cfg = monitorRuntimeConfig();
  const deadlineAt = startedAt + cfg.tickDeadlineMs - 250;
  const inTx = <T>(fn: (tx: Tx) => Promise<T>) => transact(fn, deadlineAt);

  if (!options.bypassEnvGate && !cfg.enabled) {
    const backlog = { paused: true, dueCount: 0, oldestDueAgeSec: 0, leasedCount: 0 };
    return {
      skipped: true,
      reason: "monitors_disabled",
      backlog,
      claimed: 0,
      processed: 0,
      fenced: 0,
      quotaSkipped: 0,
      releasedUnstarted: 0,
      deliveries: { claimed: 0, sent: 0, retried: 0, failed: 0 },
      prunedRuns: 0,
      prunedDeliveries: 0,
      durationMs: Date.now() - startedAt,
    };
  }

  const backlog = await inTx((tx) => getQueueBacklog(tx, now));
  if (backlog.paused) {
    return {
      skipped: true,
      reason: "scheduler_paused",
      backlog,
      claimed: 0,
      processed: 0,
      fenced: 0,
      quotaSkipped: 0,
      releasedUnstarted: 0,
      deliveries: { claimed: 0, sent: 0, retried: 0, failed: 0 },
      prunedRuns: 0,
      prunedDeliveries: 0,
      durationMs: Date.now() - startedAt,
    };
  }

  const leaseOwner = `tick_${crypto.randomUUID().slice(0, 12)}`;
  const claimed = await inTx((tx) =>
    claimDueMonitors(tx, {
      limit: cfg.maxMonitorsPerTick,
      perTenantLimit: cfg.maxPerTenantPerTick,
      leaseSeconds: Math.max(cfg.leaseSeconds, Math.ceil(cfg.tickDeadlineMs / 1000) + 5),
      leaseOwner,
      now,
    }),
  );

  let processed = 0;
  let fenced = 0;
  let quotaSkipped = 0;

  const deferred: ClaimedMonitor[] = [];
  const unstarted = await runWithConcurrency(claimed, cfg.concurrency, deadlineAt - 3_000, async (item) => {
    const baseline = await inTx(async (tx) => {
      const ws = await tx.workspace.findUnique({
        where: { id: item.monitor.workspaceId },
        select: { baselineSnapshotId: true, baselineSnapshot: { select: { contract: true } } },
      });
      if (Date.now() >= deadlineAt - 2_000) return "deferred";
      if (!(await reserveMonthlyCheck(tx, item.monitor.userId, now))) return null;
      return {
        snapshotId: ws?.baselineSnapshotId ?? null,
        contract: (ws?.baselineSnapshot?.contract as StoredContract | null) ?? null,
      };
    });
    if (baseline === "deferred") {
      deferred.push(item);
      return;
    }
    if (!baseline) {
      quotaSkipped += 1;
      await inTx((tx) =>
        tx.monitor.updateMany({
          where: { id: item.monitor.id, leaseOwner: item.leaseOwner, leaseVersion: item.leaseVersion },
          data: {
            leaseOwner: null,
            leaseUntil: null,
            lastErrorCode: "quota_exceeded",
            nextRunAt: new Date(now.getTime() + item.monitor.intervalMinutes * 60_000),
          },
        }),
      );
      return;
    }

    const outcome = await executeMonitorProbe(item.monitor, baseline.contract, {
      fetchFn: options.fetchFn,
      baselineSnapshotId: baseline.snapshotId,
      bypassEnvGate: options.bypassEnvGate,
      deadlineMs: Math.min(cfg.maxProbeTimeoutMs + 1_500, deadlineAt - Date.now() - 2_000),
    });
    const committed = await inTx((tx) => commitMonitorResult(tx, item, outcome, now));
    if (committed.fenced) fenced += 1;
    else processed += 1;
  });

  // Explicitly release leases for monitors that were claimed but never started before the tick deadline.
  let releasedUnstarted = 0;
  unstarted.push(...deferred);
  if (unstarted.length && Date.now() + 300 < deadlineAt) {
    const res = await inTx((tx) => tx.monitor.updateMany({
      where: { leaseOwner, OR: unstarted.map(({ monitor, leaseVersion }) => ({ id: monitor.id, leaseVersion })) },
      data: { leaseOwner: null, leaseUntil: null },
    }));
    releasedUnstarted = res.count;
  }

  const deliveries =
    Date.now() < deadlineAt - 2_000
      ? await processDueDeliveries(inTx, cfg.maxDeliveriesPerTick, now, options.fetchFn, {
          bypassEnvGate: options.bypassEnvGate,
          deadlineAt: deadlineAt - 750,
        })
      : { claimed: 0, sent: 0, retried: 0, failed: 0 };

  const pruned =
    Date.now() < deadlineAt - 1_500
      ? await inTx((tx) => pruneMonitorHistory(tx, now, 250, deadlineAt - 750))
      : { prunedRuns: 0, prunedDeliveries: 0 };

  const durationMs = Date.now() - startedAt;
  if (Date.now() + 150 < deadlineAt) await inTx((tx) =>
    tx.monitorSystemState.upsert({
      where: { id: "default" },
      create: {
        id: "default",
        paused: false,
        lastTickAt: now,
        lastTickClaimed: claimed.length,
        lastTickProcessed: processed,
        lastTickDurationMs: durationMs,
        lastDueCount: backlog.dueCount,
        lastOldestDueSec: backlog.oldestDueAgeSec,
      },
      update: {
        lastTickAt: now,
        lastTickClaimed: claimed.length,
        lastTickProcessed: processed,
        lastTickDurationMs: durationMs,
        lastDueCount: backlog.dueCount,
        lastOldestDueSec: backlog.oldestDueAgeSec,
      },
    }),
  );

  return {
    skipped: false,
    backlog,
    claimed: claimed.length,
    processed,
    fenced,
    quotaSkipped,
    releasedUnstarted,
    deliveries,
    prunedRuns: pruned.prunedRuns,
    prunedDeliveries: pruned.prunedDeliveries,
    durationMs: Date.now() - startedAt,
  };
}
