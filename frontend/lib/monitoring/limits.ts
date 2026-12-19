import type { Tx } from "@/lib/saas/ledger";
import { accessState, Denied } from "@/lib/saas/policy";

/**
 * Approved Phase 6 monitoring allowances — kept separate from Plan.limits/features
 * so previous deployments and rollback candidates (strict Zod parsers) never break.
 */
export interface MonitorLimits {
  maxMonitors: number;
  minIntervalMinutes: number;
  monthlyChecks: number;
  maxChannels: number;
  retentionDays: number;
}

export const PLAN_MONITOR_LIMITS: Record<string, MonitorLimits> = {
  free: {
    maxMonitors: 1,
    minIntervalMinutes: 60,
    monthlyChecks: 750,
    maxChannels: 1,
    retentionDays: 14,
  },
  pro: {
    maxMonitors: 10,
    minIntervalMinutes: 15,
    monthlyChecks: 15_000,
    maxChannels: 5,
    retentionDays: 30,
  },
  team: {
    maxMonitors: 50,
    minIntervalMinutes: 15,
    monthlyChecks: 50_000,
    maxChannels: 20,
    retentionDays: 90,
  },
  // Enterprise defaults to Team limits until custom MonitorOverride rows are configured by owner.
  enterprise: {
    maxMonitors: 50,
    minIntervalMinutes: 15,
    monthlyChecks: 50_000,
    maxChannels: 20,
    retentionDays: 90,
  },
};

export const MONITOR_CHECK_RESOURCE = "monitorChecks";
export const MONITOR_CHANNEL_EVENTS = [
  "breaking_drift",
  "downtime",
  "latency",
  "unexpected_status",
  "recovery",
] as const;
export type MonitorEventKind = (typeof MONITOR_CHANNEL_EVENTS)[number];

/**
 * Hard operational safety guards that ALWAYS apply — even when DRIFTMAP_QUOTAS is "observe".
 * These prevent scheduler exhaustion, noisy-neighbor starvation, and Free/Pro CPU overrun.
 */
export function monitorsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DRIFTMAP_MONITORS_ENABLED === "on";
}

export function assertMonitorsEnabled(env: NodeJS.ProcessEnv = process.env): void {
  if (!monitorsEnabled(env)) {
    throw new Denied(
      "API monitoring is currently disabled in this environment.",
      503,
      "monitoring_disabled",
    );
  }
}

export function monitorRuntimeConfig(env: NodeJS.ProcessEnv = process.env) {
  const clampInt = (raw: string | undefined, fallback: number, min: number, max: number) => {
    const n = Number(raw);
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  };
  return {
    enabled: monitorsEnabled(env),
    schedulerPaused: env.DRIFTMAP_MONITOR_SCHEDULER_PAUSED === "true",
    // Default 32 monitors/tick * 8s max timeout / 8 concurrency = 32s worst-case,
    // leaving 13s headroom inside the 45s soft deadline (60s Vercel maxDuration).
    // Monthly ceiling: 32 * 12 * 24 * 30 = 276,480 checks/mo.
    maxMonitorsPerTick: clampInt(env.DRIFTMAP_MONITOR_TICK_LIMIT, 32, 1, 64),
    maxPerTenantPerTick: clampInt(env.DRIFTMAP_MONITOR_TENANT_LIMIT, 5, 1, 20),
    concurrency: clampInt(env.DRIFTMAP_MONITOR_CONCURRENCY, 8, 1, 16),
    maxProbeTimeoutMs: clampInt(env.DRIFTMAP_MONITOR_MAX_PROBE_MS, 8_000, 1_000, 10_000),
    tickDeadlineMs: clampInt(env.DRIFTMAP_MONITOR_TICK_DEADLINE_MS, 45_000, 5_000, 55_000),
    leaseSeconds: clampInt(env.DRIFTMAP_MONITOR_LEASE_SECONDS, 90, 30, 300),
    maxDeliveriesPerTick: clampInt(env.DRIFTMAP_MONITOR_DELIVERY_LIMIT, 20, 1, 50),
    manualCheckCooldownSeconds: 30,
    maxResponseBytes: 2 * 1024 * 1024,
  };
}

export async function effectiveMonitorLimits(
  tx: Tx,
  userId: string,
  now = new Date(),
): Promise<{ planId: string; suspended: boolean; limits: MonitorLimits }> {
  const sub = await tx.subscription.findUnique({ where: { userId } });
  if (!sub) throw new Denied("Account not found.", 401, "account_missing");
  const state = accessState(sub, now);
  const suspended = state === "suspended";
  const effectivePlanId = state === "expired" || state === "canceled" ? "free" : sub.planId;
  const base = PLAN_MONITOR_LIMITS[effectivePlanId] ?? PLAN_MONITOR_LIMITS.free;
  const override = await tx.monitorOverride.findUnique({ where: { userId } });
  const activeOverride = override && (!override.expiresAt || override.expiresAt > now) ? override : null;
  return {
    planId: effectivePlanId,
    suspended,
    limits: {
      maxMonitors: activeOverride?.maxMonitors ?? base.maxMonitors,
      minIntervalMinutes: activeOverride?.minIntervalMinutes ?? base.minIntervalMinutes,
      monthlyChecks: activeOverride?.monthlyChecks ?? base.monthlyChecks,
      maxChannels: activeOverride?.maxChannels ?? base.maxChannels,
      retentionDays: activeOverride?.retentionDays ?? base.retentionDays,
    },
  };
}
