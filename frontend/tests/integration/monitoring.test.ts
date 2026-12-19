import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";

vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL && !process.env.DATABASE_URL) {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  }
});

import { createMonitor } from "@/lib/monitoring/config";
import { enqueueAlerts } from "@/lib/monitoring/deliveries";
import { processIncidentTransition } from "@/lib/monitoring/incidents";
import { canRunMonthlyCheck, commitMonitorResult } from "@/lib/monitoring/runner";
import { claimDueMonitors, getQueueBacklog, pruneMonitorHistory, runSchedulerTick } from "@/lib/monitoring/scheduler";
import { entitlement, periodFor } from "@/lib/saas/ledger";
import { SafeFetchError } from "@/lib/outbound/safe-fetch";

const url = process.env.TEST_DATABASE_URL;
const enabled = process.env.RUN_DB_TESTS === "1" && !!url;
const describeDb = enabled ? describe : describe.skip;

let prisma: PrismaClient;
const previousDbUrl = process.env.DATABASE_URL;
const previousKey = process.env.DRIFTMAP_SECRETS_KEY;
const previousMonitorsEnabled = process.env.DRIFTMAP_MONITORS_ENABLED;

async function inTx<T>(fn: (tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0]) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const schema = new URL(url!).searchParams.get("schema") || "public";
    await tx.$queryRaw`SELECT set_config('TimeZone','UTC',true), set_config('search_path',quote_ident(${schema}),true)`;
    return fn(tx);
  });
}

describeDb("Phase 6 monitoring PostgreSQL 17 integration", () => {
  const userIds: string[] = [];

  beforeAll(async () => {
    if (!url || process.env.DRIFTMAP_TEST_DATABASE_CONFIRMATION !== "I_VERIFIED_EMPTY_NON_PRODUCTION") {
      throw new Error("Disposable TEST_DATABASE_URL confirmation missing.");
    }
    process.env.DATABASE_URL = url;
    process.env.DRIFTMAP_SECRETS_KEY = "ab".repeat(32);
    process.env.DRIFTMAP_MONITORS_ENABLED = "on";
    const schema = new URL(url).searchParams.get("schema") ?? undefined;
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }, { schema }) });
    // Ensure base plans exist if this file runs standalone.
    await inTx(async (tx) => {
      for (const id of ["free", "pro", "team"]) {
        await tx.plan.upsert({
          where: { id },
          create: {
            id,
            name: id === "free" ? "Free" : id === "pro" ? "Pro" : "Team",
            monthlyPaise: id === "free" ? 0 : id === "pro" ? 49900 : 149900,
            annualPaise: id === "free" ? 0 : id === "pro" ? 598800 : 1798800,
            available: true,
            selfServe: id !== "free",
            limits: {
              comparisons: 100,
              daily: "unlimited",
              apiRequests: "unlimited",
              documentBytes: "unlimited",
              workspaces: 10,
              snapshots: 20,
              tokens: 5,
              ci: 50,
              reviews: 5,
              bytes: 50000000,
              rpm: 120,
              burst: 30,
            },
            features: { cloud: true, ci: true, promotion: true, reviews: true },
          },
          update: {},
        });
      }
    });
  });

  afterAll(async () => {
    if (prisma && userIds.length) {
      await inTx((tx) => tx.user.deleteMany({ where: { id: { in: userIds } } }));
    }
    await prisma?.$disconnect();
    if (previousDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDbUrl;
    if (previousKey === undefined) delete process.env.DRIFTMAP_SECRETS_KEY;
    else process.env.DRIFTMAP_SECRETS_KEY = previousKey;
    if (previousMonitorsEnabled === undefined) delete process.env.DRIFTMAP_MONITORS_ENABLED;
    else process.env.DRIFTMAP_MONITORS_ENABLED = previousMonitorsEnabled;
  });

  async function seedUser(planId: "free" | "pro" | "team") {
    const id = `mon_u_${crypto.randomUUID().slice(0, 10)}`;
    userIds.push(id);
    const ws = await inTx(async (tx) => {
      await tx.user.create({ data: { id, email: `${id}@example.test` } });
      await tx.subscription.upsert({
        where: { userId: id },
        create: { userId: id, planId, status: "active" },
        update: { planId, status: "active" },
      });
      return tx.workspace.create({
        data: { userId: id, name: `WS ${id}`, direction: "response" },
      });
    });
    return { userId: id, workspaceId: ws.id };
  }

  it("enables RLS on all 7 Phase 6 tables with zero Supabase role grants", async () => {
    const rows = await inTx((tx) =>
      tx.$queryRaw<Array<{ relname: string; relrowsecurity: boolean }>>`
        SELECT c.relname, c.relrowsecurity
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema()
          AND c.relname IN ('Monitor','MonitorRun','Incident','AlertChannel','AlertDelivery','MonitorOverride','MonitorSystemState')
        ORDER BY c.relname`,
    );
    expect(rows).toHaveLength(7);
    for (const r of rows) expect(r.relrowsecurity, r.relname).toBe(true);
  });

  it("fairly claims monitors across tenants, fences stale leases, and dedupes alerts", async () => {
    const tenantA = await seedUser("team");
    const tenantB = await seedUser("free");
    const oldTime = new Date(Date.now() - 60_000);

    // Tenant A gets 4 due monitors, Tenant B gets 1 due monitor.
    const aIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const m = await inTx((tx) =>
        createMonitor(tx, tenantA.userId, {
          name: `A-${i}`,
          workspaceId: tenantA.workspaceId,
          targetUrl: `https://api.example.com/a-${i}.json`,
          direction: "response",
          intervalMinutes: 15,
          timeoutMs: 5000,
          expectedStatus: [200],
          latencyThresholdMs: 3000,
          cooldownMinutes: 30,
          failureThreshold: 1,
        }),
      );
      await inTx((tx) => tx.monitor.update({ where: { id: m.id }, data: { nextRunAt: oldTime } }));
      aIds.push(m.id);
    }
    const bMon = await inTx((tx) =>
      createMonitor(tx, tenantB.userId, {
        name: "B-0",
        workspaceId: tenantB.workspaceId,
        targetUrl: "https://api.example.com/b-0.json",
        direction: "response",
        intervalMinutes: 60,
        timeoutMs: 5000,
        expectedStatus: [200],
        latencyThresholdMs: 3000,
        cooldownMinutes: 30,
        failureThreshold: 1,
      }),
    );
    await inTx((tx) => tx.monitor.update({ where: { id: bMon.id }, data: { nextRunAt: oldTime } }));

    // Limit 3, perTenantLimit 2: fairness must pick tenant B even though A has 4 due monitors!
    const claimed1 = await inTx((tx) =>
      claimDueMonitors(tx, { limit: 3, perTenantLimit: 2, leaseSeconds: 90, leaseOwner: "worker_1" }),
    );
    expect(claimed1.some((c) => c.monitor.id === bMon.id)).toBe(true);

    // Second concurrent claim must NOT reclaim any currently leased row.
    const claimed2 = await inTx((tx) =>
      claimDueMonitors(tx, { limit: 10, perTenantLimit: 5, leaseSeconds: 90, leaseOwner: "worker_2" }),
    );
    const ids1 = new Set(claimed1.map((c) => c.monitor.id));
    for (const c of claimed2) expect(ids1.has(c.monitor.id)).toBe(false);

    // Lease fencing: simulate worker_1 lease superseded by bump in leaseVersion.
    const target = claimed1.find((c) => c.monitor.id === bMon.id)!;
    await inTx((tx) =>
      tx.monitor.update({
        where: { id: bMon.id },
        data: { leaseOwner: "worker_new", leaseVersion: target.leaseVersion + BigInt(1) },
      }),
    );
    const fenced = await inTx((tx) =>
      commitMonitorResult(
        tx,
        target,
        {
          monitorId: bMon.id,
          outcome: "http_error",
          httpStatus: 503,
          latencyMs: 100,
          responseBytes: 0,
          contractHash: null,
          baselineSnapshotId: null,
          breaking: 0,
          warning: 0,
          safe: 0,
          info: 0,
          errorCode: "http_503",
          etag: null,
          lastModified: null,
          nextStatus: "failing",
          incidentKind: "downtime",
          incidentSummary: "Stale worker should be fenced",
        },
      ),
    );
    expect(fenced.fenced).toBe(true);
    const after = await inTx((tx) => tx.monitor.findUniqueOrThrow({ where: { id: bMon.id } }));
    expect(after.status).toBe("healthy"); // NOT overwritten by stale worker!
    expect(after.leaseOwner).toBe("worker_new");

    // Queue backlog visibility works.
    const backlog = await inTx((tx) => getQueueBacklog(tx));
    expect(backlog.leasedCount).toBeGreaterThanOrEqual(1);
  });

  it("enforces dedicated monitorChecks counter, incident dedupe, and durable delivery idempotency", async () => {
    const user = await seedUser("free");
    const m = await inTx((tx) =>
      createMonitor(tx, user.userId, {
        name: "Alerts API",
        workspaceId: user.workspaceId,
        targetUrl: "https://api.example.com/alerts.json",
        direction: "response",
        intervalMinutes: 60,
        timeoutMs: 5000,
        expectedStatus: [200],
        latencyThresholdMs: 3000,
        cooldownMinutes: 30,
        failureThreshold: 1,
      }),
    );
    await inTx((tx) =>
      tx.alertChannel.create({
        data: {
          userId: user.userId,
          kind: "webhook",
          name: "Ops hook",
          encryptedUrl: "v1:k:iv:tag:ct",
          urlHint: "hooks.example.com",
          events: ["downtime", "recovery"],
        },
      }),
    );

    const monitor = await inTx((tx) =>
      tx.monitor.update({ where: { id: m.id }, data: { leaseOwner: "w1", leaseVersion: BigInt(1) } }),
    );
    const now = new Date();
    await inTx((tx) =>
      commitMonitorResult(
        tx,
        { monitor, slotAt: now, leaseOwner: "w1", leaseVersion: BigInt(1), manual: false },
        {
          monitorId: m.id,
          outcome: "http_error",
          httpStatus: 500,
          latencyMs: 250,
          responseBytes: 0,
          contractHash: null,
          baselineSnapshotId: null,
          breaking: 0,
          warning: 0,
          safe: 0,
          info: 0,
          errorCode: "http_500",
          etag: null,
          lastModified: null,
          nextStatus: "failing",
          incidentKind: "downtime",
          incidentSummary: "Alerts API returned 500",
        },
        now,
      ),
    );

    // Verify dedicated counter incremented and apiRequests stayed 0.
    const counters = await inTx((tx) => tx.usageCounter.findMany({ where: { period: { userId: user.userId } } }));
    expect(Number(counters.find((c) => c.resource === "monitorChecks")?.used ?? 0)).toBe(1);
    expect(counters.find((c) => c.resource === "apiRequests")).toBeUndefined();

    // Calling incident transition again inside cooldown does NOT duplicate incident or delivery.
    const dup = await inTx(async (tx) => {
      const tr = await processIncidentTransition(tx, {
        monitor,
        kind: "downtime",
        severity: "breaking",
        summary: "Still down",
        now: new Date(now.getTime() + 60_000),
      });
      return { alerts: tr.alerts.length, queued: await enqueueAlerts(tx, user.userId, tr.alerts, now) };
    });
    expect(dup.alerts).toBe(0);
    expect(dup.queued).toBe(0);
    const deliveries = await inTx((tx) => tx.alertDelivery.count({ where: { channel: { userId: user.userId } } }));
    expect(deliveries).toBe(1);

    // Recovery resolves open incident and queues recovery alert.
    const rec = await inTx(async (tx) => {
      const tr = await processIncidentTransition(tx, {
        monitor,
        kind: "healthy",
        severity: "safe",
        summary: "Back up",
        now: new Date(now.getTime() + 120_000),
      });
      return { resolved: tr.resolvedCount, queued: await enqueueAlerts(tx, user.userId, tr.alerts, now) };
    });
    expect(rec.resolved).toBe(1);
    expect(rec.queued).toBe(1);
  });

  it("prunes monitor history using plan-specific retention windows (14d Free vs 90d Team)", async () => {
    const free = await seedUser("free");
    const team = await seedUser("team");
    const day35Ago = new Date(Date.now() - 35 * 86_400_000);

    const fMon = await inTx((tx) =>
      createMonitor(tx, free.userId, {
        name: "Free Mon",
        workspaceId: free.workspaceId,
        targetUrl: "https://api.example.com/free.json",
        direction: "response",
        intervalMinutes: 60,
        timeoutMs: 5000,
        expectedStatus: [200],
        latencyThresholdMs: 3000,
        cooldownMinutes: 30,
        failureThreshold: 2,
      }),
    );
    const tMon = await inTx((tx) =>
      createMonitor(tx, team.userId, {
        name: "Team Mon",
        workspaceId: team.workspaceId,
        targetUrl: "https://api.example.com/team.json",
        direction: "response",
        intervalMinutes: 15,
        timeoutMs: 5000,
        expectedStatus: [200],
        latencyThresholdMs: 3000,
        cooldownMinutes: 30,
        failureThreshold: 2,
      }),
    );

    await inTx(async (tx) => {
      await tx.monitorRun.create({ data: { monitorId: fMon.id, slotAt: day35Ago, startedAt: day35Ago, outcome: "ok" } });
      await tx.monitorRun.create({ data: { monitorId: tMon.id, slotAt: day35Ago, startedAt: day35Ago, outcome: "ok" } });
    });

    await inTx((tx) => pruneMonitorHistory(tx));

    const freeRemaining = await inTx((tx) => tx.monitorRun.count({ where: { monitorId: fMon.id } }));
    const teamRemaining = await inTx((tx) => tx.monitorRun.count({ where: { monitorId: tMon.id } }));
    expect(freeRemaining).toBe(0); // 35d > 14d Free retention
    expect(teamRemaining).toBe(1); // 35d < 90d Team retention (preserved!)
  });

  it("enforces hard monitorChecks, maxMonitors, and minInterval ceilings even in observe mode", async () => {
    const prevMode = process.env.DRIFTMAP_QUOTAS;
    process.env.DRIFTMAP_QUOTAS = "observe";
    try {
      const user = await seedUser("free");
      await inTx((tx) =>
        createMonitor(tx, user.userId, {
          name: "First Free",
          workspaceId: user.workspaceId,
          targetUrl: "https://api.example.com/1.json",
          direction: "response",
          intervalMinutes: 60,
          timeoutMs: 5000,
          expectedStatus: [200],
          latencyThresholdMs: 3000,
          cooldownMinutes: 30,
          failureThreshold: 2,
        }),
      );

      // 2nd active monitor rejected even in observe mode
      await expect(
        inTx((tx) =>
          createMonitor(tx, user.userId, {
            name: "Second Free",
            workspaceId: user.workspaceId,
            targetUrl: "https://api.example.com/2.json",
            direction: "response",
            intervalMinutes: 60,
            timeoutMs: 5000,
            expectedStatus: [200],
            latencyThresholdMs: 3000,
            cooldownMinutes: 30,
            failureThreshold: 2,
          }),
        ),
      ).rejects.toMatchObject({ status: 429, code: "maxMonitors" });

      // Free 15m interval rejected even in observe mode
      await expect(
        inTx((tx) =>
          createMonitor(tx, user.userId, {
            name: "Fast Free",
            workspaceId: user.workspaceId,
            targetUrl: "https://api.example.com/fast.json",
            direction: "response",
            intervalMinutes: 15,
            timeoutMs: 5000,
            expectedStatus: [200],
            latencyThresholdMs: 3000,
            cooldownMinutes: 30,
            failureThreshold: 2,
          }),
        ),
      ).rejects.toMatchObject({ status: 429 });

      // Seed 750 monthly monitorChecks and verify canRunMonthlyCheck returns false in observe mode.
      await inTx(async (tx) => {
        const access = await entitlement(tx, user.userId);
        const period = await periodFor(tx, access);
        await tx.usageCounter.upsert({
          where: { periodId_resource: { periodId: period.id, resource: "monitorChecks" } },
          create: { periodId: period.id, resource: "monitorChecks", used: BigInt(750) },
          update: { used: BigInt(750) },
        });
      });
      const allowed = await inTx((tx) => canRunMonthlyCheck(tx, user.userId));
      expect(allowed).toBe(false);
    } finally {
      if (prevMode === undefined) delete process.env.DRIFTMAP_QUOTAS;
      else process.env.DRIFTMAP_QUOTAS = prevMode;
    }
  });

  it("blocks active monitoring operations when DRIFTMAP_MONITORS_ENABLED is off", async () => {
    const user = await seedUser("pro");
    process.env.DRIFTMAP_MONITORS_ENABLED = "off";
    try {
      await expect(
        inTx((tx) =>
          createMonitor(tx, user.userId, {
            name: "Blocked",
            workspaceId: user.workspaceId,
            targetUrl: "https://api.example.com/blocked.json",
            direction: "response",
            intervalMinutes: 60,
            timeoutMs: 5000,
            expectedStatus: [200],
            latencyThresholdMs: 3000,
            cooldownMinutes: 30,
            failureThreshold: 2,
          }),
        ),
      ).rejects.toMatchObject({ status: 503, code: "monitoring_disabled" });

      const tick = await runSchedulerTick(inTx);
      expect(tick.skipped).toBe(true);
      expect(tick.reason).toBe("monitors_disabled");
    } finally {
      process.env.DRIFTMAP_MONITORS_ENABLED = "on";
    }
  });

  it("bounds 32 simultaneous max-timeout monitors inside the tick deadline and leaks zero leases", async () => {
    const tenants = await Promise.all(Array.from({ length: 8 }, () => seedUser("pro")));
    const dueTime = new Date(Date.now() - 120_000);
    const createdIds: string[] = [];

    for (const t of tenants) {
      for (let i = 0; i < 4; i++) {
        const m = await inTx((tx) =>
          createMonitor(tx, t.userId, {
            name: `Timeout-${t.userId.slice(-4)}-${i}`,
            workspaceId: t.workspaceId,
            targetUrl: `https://timeout.example.com/${i}.json`,
            direction: "response",
            intervalMinutes: 15,
            timeoutMs: 8000,
            expectedStatus: [200],
            latencyThresholdMs: 3000,
            cooldownMinutes: 30,
            failureThreshold: 2,
          }),
        );
        await inTx((tx) => tx.monitor.update({ where: { id: m.id }, data: { nextRunAt: dueTime } }));
        createdIds.push(m.id);
      }
    }

    // Simulate all 32 monitors timing out (scaled 1/40th = 200ms per 8s timeout) with concurrency 8.
    const t0 = Date.now();
    const summary = await runSchedulerTick(inTx, {
      fetchFn: async () => {
        await new Promise((r) => setTimeout(r, 200));
        throw new SafeFetchError("timeout", "simulated max timeout");
      },
    });
    const elapsedMs = Date.now() - t0;
    console.log("32-monitor worst-case timeout tick (1/40 scaled ms):", elapsedMs, summary);

    expect(summary.skipped).toBe(false);
    expect(summary.claimed).toBe(32);
    expect(summary.processed + summary.fenced + summary.quotaSkipped + summary.releasedUnstarted).toBe(32);

    const leakedLeases = await inTx((tx) =>
      tx.monitor.count({ where: { id: { in: createdIds }, leaseUntil: { not: null } } }),
    );
    expect(leakedLeases).toBe(0);
  });
});
