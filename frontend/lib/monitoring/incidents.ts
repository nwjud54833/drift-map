import { createHash } from "node:crypto";
import type { ChangeSeverity, IncidentKind, Monitor } from "@/generated/prisma/client";
import type { Tx } from "@/lib/saas/ledger";
import { notify } from "@/lib/saas/notifications";

export interface AlertRequest {
  incidentId: string;
  event: IncidentKind | "recovery";
  severity: ChangeSeverity;
  summary: string;
  monitorId: string;
  monitorName: string;
  bucketKey: string;
  details?: Record<string, string | number | boolean | null>;
}

export function incidentFingerprint(monitorId: string, kind: IncidentKind, key = "active"): string {
  return createHash("sha256").update(`${monitorId}:${kind}:${key}`).digest("hex").slice(0, 32);
}

export interface EvaluateOutcomeInput {
  monitor: Pick<
    Monitor,
    "id" | "userId" | "name" | "cooldownMinutes" | "failureThreshold" | "consecutiveFailures"
  >;
  kind: "healthy" | IncidentKind;
  severity: ChangeSeverity;
  summary: string;
  contractHash?: string | null;
  breaking?: number;
  warning?: number;
  httpStatus?: number | null;
  latencyMs?: number | null;
  now?: Date;
}

/**
 * Pure incident state machine evaluator (transactional, lease-fenced caller).
 * Returns AlertRequest entries that should be delivered in-app and queued to channels.
 */
export async function processIncidentTransition(
  tx: Tx,
  input: EvaluateOutcomeInput,
): Promise<{ alerts: AlertRequest[]; openedId: string | null; resolvedCount: number }> {
  const now = input.now ?? new Date();
  const { monitor } = input;
  const alerts: AlertRequest[] = [];
  let openedId: string | null = null;
  let resolvedCount = 0;

  if (input.kind === "healthy") {
    const activeIncidents = await tx.incident.findMany({
      where: { monitorId: monitor.id, state: { in: ["open", "acknowledged"] } },
      select: { id: true, kind: true, severity: true, openedAt: true },
    });
    for (const inc of activeIncidents) {
      await tx.incident.update({
        where: { id: inc.id },
        data: { state: "resolved", resolvedAt: now, lastSeenAt: now },
      });
      resolvedCount += 1;
      const summary = `${monitor.name} recovered (${inc.kind.replace("_", " ")} resolved).`;
      await notify(tx, monitor.userId, [
        {
          key: `monitor:recovery:${inc.id}`,
          kind: "Monitor",
          message: summary.slice(0, 600),
        },
      ]);
      alerts.push({
        incidentId: inc.id,
        event: "recovery",
        severity: "safe",
        summary,
        monitorId: monitor.id,
        monitorName: monitor.name,
        bucketKey: `recovery:${inc.id}`,
        details: {
          resolvedKind: inc.kind,
          httpStatus: input.httpStatus ?? null,
          latencyMs: input.latencyMs ?? null,
        },
      });
    }
    return { alerts, openedId, resolvedCount };
  }

  // Non-breaking/transient conditions require hitting failureThreshold before alerting.
  const isFailureKind = input.kind === "downtime" || input.kind === "unexpected_status" || input.kind === "latency";
  const nextFailures = isFailureKind ? input.monitor.consecutiveFailures + 1 : 0;
  if (isFailureKind && nextFailures < monitor.failureThreshold) {
    return { alerts, openedId, resolvedCount };
  }

  // Dedupe fingerprint: drift includes contractHash so new breaking changes re-alert;
  // downtime/latency/status share one active condition per monitor+kind.
  const fp = incidentFingerprint(
    monitor.id,
    input.kind,
    input.kind === "breaking_drift" ? input.contractHash ?? "drift" : "active",
  );

  // If a drift incident changed hash, resolve prior drift incidents? Only keep matching fingerprint active.
  const existing = await tx.incident.findFirst({
    where: { monitorId: monitor.id, fingerprint: fp, state: { in: ["open", "acknowledged"] } },
  });

  const cooldownMs = monitor.cooldownMinutes * 60_000;
  if (existing) {
    const canRealert =
      existing.state === "open" &&
      (!existing.lastAlertedAt || now.getTime() - existing.lastAlertedAt.getTime() >= cooldownMs);
    await tx.incident.update({
      where: { id: existing.id },
      data: {
        lastSeenAt: now,
        summary: input.summary.slice(0, 500),
        severity: input.severity,
        ...(canRealert ? { lastAlertedAt: now } : {}),
      },
    });
    if (canRealert) {
      const bucket = Math.floor(now.getTime() / cooldownMs);
      alerts.push({
        incidentId: existing.id,
        event: input.kind,
        severity: input.severity,
        summary: input.summary,
        monitorId: monitor.id,
        monitorName: monitor.name,
        bucketKey: `repeat:${bucket}`,
        details: {
          breaking: input.breaking ?? 0,
          warning: input.warning ?? 0,
          httpStatus: input.httpStatus ?? null,
          latencyMs: input.latencyMs ?? null,
        },
      });
    }
    return { alerts, openedId: existing.id, resolvedCount };
  }

  const created = await tx.incident.create({
    data: {
      userId: monitor.userId,
      monitorId: monitor.id,
      kind: input.kind,
      severity: input.severity,
      state: "open",
      fingerprint: fp,
      summary: input.summary.slice(0, 500),
      openedAt: now,
      lastSeenAt: now,
      lastAlertedAt: now,
    },
  });
  openedId = created.id;

  await notify(tx, monitor.userId, [
    {
      key: `monitor:incident:${created.id}`,
      kind: "Monitor",
      message: input.summary.slice(0, 600),
    },
  ]);

  alerts.push({
    incidentId: created.id,
    event: input.kind,
    severity: input.severity,
    summary: input.summary,
    monitorId: monitor.id,
    monitorName: monitor.name,
    bucketKey: "opened",
    details: {
      breaking: input.breaking ?? 0,
      warning: input.warning ?? 0,
      httpStatus: input.httpStatus ?? null,
      latencyMs: input.latencyMs ?? null,
    },
  });

  return { alerts, openedId, resolvedCount };
}
