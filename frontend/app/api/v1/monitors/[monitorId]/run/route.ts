import type { StoredContract } from "@/lib/contract/types";
import { assertMonitorsEnabled, monitorRuntimeConfig } from "@/lib/monitoring/limits";
import { reserveMonthlyCheck } from "@/lib/monitoring/config";
import { commitMonitorResult, executeMonitorProbe } from "@/lib/monitoring/runner";
import { processDueDeliveries } from "@/lib/monitoring/deliveries";
import { admit, bucket, inTransaction } from "@/lib/saas/ledger";
import { Denied, problem } from "@/lib/saas/policy";
import { apiError, isUuid, requireAuthenticatedMutation } from "@/lib/server/api";

type Context = { params: Promise<{ monitorId: string }> };

export const maxDuration = 30;

export async function POST(request: Request, context: Context) {
  const { monitorId } = await context.params;
  if (!isUuid(monitorId)) return apiError("Invalid monitor ID.", 400);
  const auth = await requireAuthenticatedMutation(request);
  if (!auth.ok) return auth.response;
  const cfg = monitorRuntimeConfig();

  try {
    const deadlineAt = Date.now() + 27_000;
    assertMonitorsEnabled();
    await admit(auth.userId, "compare");
    const now = new Date();
    const leaseOwner = `manual_${crypto.randomUUID().slice(0, 12)}`;
    const leaseUntil = new Date(now.getTime() + cfg.leaseSeconds * 1000);

    // Claim monitor with lease fencing + enforce 30s manual check cooldown (even in observe mode).
    const notFound = new Error("Monitor not found.");
    const claimed = await inTransaction(async (tx) => {
      await bucket(tx, `monitor-manual:${monitorId}`, cfg.manualCheckCooldownSeconds, 1, now);
      const allowed = await reserveMonthlyCheck(tx, auth.userId, now);
      if (!allowed) throw new Denied("Monthly monitor check allowance reached.", 429, "monitorChecks");
      const rows = await tx.$queryRaw<Array<{ id: string; leaseVersion: bigint }>>`
        UPDATE "Monitor"
        SET "leaseOwner" = ${leaseOwner},
            "leaseUntil" = ${leaseUntil},
            "leaseVersion" = "leaseVersion" + 1
        WHERE id = ${monitorId}::uuid
          AND "userId" = ${auth.userId}
          AND ("leaseUntil" IS NULL OR "leaseUntil" < ${now})
        RETURNING id, "leaseVersion" AS "leaseVersion"`;
      if (!rows.length) {
        const exists = await tx.monitor.findFirst({ where: { id: monitorId, userId: auth.userId }, select: { id: true } });
        if (!exists) throw notFound;
        throw new Denied("A check is already running for this monitor.", 409, "monitor_busy");
      }
      const monitor = await tx.monitor.findUniqueOrThrow({ where: { id: monitorId } });
      const ws = await tx.workspace.findUnique({
        where: { id: monitor.workspaceId },
        select: { baselineSnapshotId: true, baselineSnapshot: { select: { contract: true } } },
      });
      return {
        monitor,
        leaseVersion: BigInt(rows[0].leaseVersion),
        baselineSnapshotId: ws?.baselineSnapshotId ?? null,
        baseline: (ws?.baselineSnapshot?.contract as StoredContract | null) ?? null,
      };
    }).catch((error) => {
      if (error === notFound) return null;
      throw error;
    });

    if (!claimed) return apiError("Monitor not found.", 404);
    const outcome = await executeMonitorProbe(claimed.monitor, claimed.baseline, {
      baselineSnapshotId: claimed.baselineSnapshotId,
      deadlineMs: Math.min(12_000, deadlineAt - Date.now() - 2_000),
    });
    const committed = await inTransaction((tx) =>
      commitMonitorResult(
        tx,
        {
          monitor: claimed.monitor,
          slotAt: now,
          leaseOwner,
          leaseVersion: claimed.leaseVersion,
          manual: true,
        },
        outcome,
        now,
      ),
    );

    if (committed.queuedAlerts > 0) {
      await processDueDeliveries(inTransaction, Math.min(5, cfg.maxDeliveriesPerTick), now, undefined, { deadlineAt });
    }

    return Response.json(
      {
        outcome: outcome.outcome,
        httpStatus: outcome.httpStatus,
        latencyMs: outcome.latencyMs,
        breaking: outcome.breaking,
        warning: outcome.warning,
        safe: outcome.safe,
        info: outcome.info,
        errorCode: outcome.errorCode,
        fenced: committed.fenced,
        queuedAlerts: committed.queuedAlerts,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return problem(e);
  }
}
