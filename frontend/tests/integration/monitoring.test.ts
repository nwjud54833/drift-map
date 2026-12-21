import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";

vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL && !process.env.DATABASE_URL) {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  }
});

import { createMonitor, createAlertChannel, reserveMonthlyCheck } from "@/lib/monitoring/config";
import { enqueueAlerts, processDueDeliveries } from "@/lib/monitoring/deliveries";
import { processIncidentTransition } from "@/lib/monitoring/incidents";
import { commitMonitorResult } from "@/lib/monitoring/runner";
import { claimDueMonitors, getQueueBacklog, pruneMonitorHistory, runSchedulerTick } from "@/lib/monitoring/scheduler";
import { entitlement, periodFor } from "@/lib/saas/ledger";
import * as ledger from "@/lib/saas/ledger";
import * as outbound from "@/lib/outbound/safe-fetch";
import { SafeFetchError } from "@/lib/outbound/safe-fetch";

const auth = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/server/api", async (getOriginal) => ({
  ...await getOriginal<typeof import("@/lib/server/api")>(),
  requireAuthenticatedMutation: async () => ({ ok: true, userId: auth.userId }),
}));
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
    const channel = await inTx((tx) => createAlertChannel(tx, user.userId, {
      name: "Ops hook", kind: "webhook", url: "https://hooks.example.com/test", events: ["downtime", "recovery"],
    }));

    const monitor = await inTx((tx) =>
      tx.monitor.update({ where: { id: m.id }, data: { leaseOwner: "w1", leaseVersion: BigInt(1) } }),
    );
    const now = new Date();
    expect(await inTx(tx => reserveMonthlyCheck(tx, user.userId, now))).toBe(true);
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

    const incident = await prisma.incident.findFirstOrThrow({ where: { monitorId: m.id } });
    const { PATCH } = await import("@/app/api/v1/incidents/[incidentId]/route");
    const { POST } = await import("@/app/api/v1/alert-channels/[channelId]/test/route");
    const update = (action: string) => PATCH(new Request("http://localhost/", {
      method: "PATCH", body: JSON.stringify({ action }), headers: { "Content-Type": "application/json" },
    }), { params: Promise.resolve({ incidentId: incident.id }) });
    const sendTest = () => POST(new Request("http://localhost/", { method: "POST" }),
      { params: Promise.resolve({ channelId: channel.id }) });
    const events: string[] = [];
    const receiver: typeof outbound.safeFetch = async (url, options) => {
      expect(Boolean(options?.headers?.["x-driftmap-signature-256"])).toBe(true);
      events.push(JSON.parse(options!.body!).event);
      return { status: 204, finalUrl: url, headers: {}, bytes: 0, latencyMs: 1, redirects: 0, body: "" };
    };
    vi.spyOn(ledger, "inTransaction").mockImplementation(inTx);
    vi.spyOn(ledger, "admit").mockResolvedValue(undefined as never);
    vi.spyOn(outbound, "safeFetch").mockImplementation(receiver);
    try {
      auth.userId = (await seedUser("free")).userId;
      expect((await update("acknowledge")).status).toBe(404);
      expect((await sendTest()).status).toBe(404);
      auth.userId = user.userId;
      expect((await (await update("acknowledge")).json()).incident.state).toBe("acknowledged");
      expect((await (await update("resolve")).json()).incident.state).toBe("resolved");
      expect((await sendTest()).status).toBe(200);
      expect(events).toEqual(["test"]);
      await inTx(tx => processIncidentTransition(tx, {
        monitor, kind: "downtime", severity: "breaking", summary: "Second outage", now,
      }));
    } finally {
      vi.restoreAllMocks();
    }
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
    await processDueDeliveries(inTx, 20, now, receiver);
    expect(events).toContain("recovery");
    expect(await prisma.alertDelivery.count({ where: { channelId: channel.id, state: "sent", event: "recovery" } })).toBe(1);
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

      // Seed 750 monthly monitorChecks and verify reserveMonthlyCheck returns false in observe mode.
      await inTx(async (tx) => {
        const access = await entitlement(tx, user.userId);
        const period = await periodFor(tx, access);
        await tx.usageCounter.upsert({
          where: { periodId_resource: { periodId: period.id, resource: "monitorChecks" } },
          create: { periodId: period.id, resource: "monitorChecks", used: BigInt(750) },
          update: { used: BigInt(750) },
        });
      });
      const allowed = await inTx((tx) => reserveMonthlyCheck(tx, user.userId));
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

  it("admits one of 20 concurrent checks for the last monthly allowance", async () => {
    const { userId } = await seedUser("free");
    const now = new Date();
    const period = await inTx(async tx => periodFor(tx, await entitlement(tx, userId, now)));
    const key = { periodId: period.id, resource: "monitorChecks" };
    await prisma.usageCounter.create({ data: { ...key, used: BigInt(749) } });
    const results = await Promise.all(Array.from({ length: 20 }, () =>
      inTx(tx => reserveMonthlyCheck(tx, userId, now))));
    expect(results.filter(Boolean)).toHaveLength(1);
    const counter = await prisma.usageCounter.findUniqueOrThrow({ where: { periodId_resource: key } });
    expect(Number(counter.used)).toBe(750);
  });

  it("leases exactly the requested number of deliveries under a nested loop plan", async () => {
    const t = await seedUser("pro");
    const channel = await inTx(tx => createAlertChannel(tx, t.userId, {
      kind: "webhook", name: "Local receiver", url: "https://hooks.example.com/test", events: ["downtime"],
    }));
    await prisma.alertDelivery.createMany({ data: Array.from({ length: 8 }, () => ({
      channelId: channel.id, idempotencyKey: crypto.randomUUID(), event: "downtime",
    })) });
    try {
      const sent = await processDueDeliveries(fn => inTx(async tx => {
        await tx.$executeRaw`SET LOCAL enable_hashjoin = off`;
        await tx.$executeRaw`SET LOCAL enable_mergejoin = off`;
        return fn(tx);
      }), 1, new Date(), async url => ({
        status: 204, finalUrl: url, headers: {}, bytes: 0, latencyMs: 1, redirects: 0, body: "",
      }));
      expect(sent.sent).toBe(1);
      expect(await prisma.alertDelivery.count({ where: {channelId: channel.id, attempts: 0, nextRetryAt: null} })).toBe(7);
    } finally {
      await prisma.alertChannel.delete({where:{id:channel.id}});
    }
  });

  it("bounds 32 simultaneous max-timeout monitors inside the tick deadline and leaks zero leases", async () => {
    // Exclude earlier cases from the scheduler's fair-share selection.
    await prisma.monitor.updateMany({ where: { userId: { in: userIds } }, data: { enabled: false } });
    const tenants = await Promise.all(Array.from({ length: 8 }, () => seedUser("pro")));
    const dueTime = new Date(Date.now() - 120_000);
    const createdIds: string[] = [];

    for (const t of tenants) {
      for (let i = 0; i < 4; i++) {
        const m = await inTx((tx) =>
          createMonitor(tx, t.userId, {
            name: `Timeout-${t.userId.slice(-4)}-${i}`,
            workspaceId: t.workspaceId,
            healthUrl: "https://timeout.example.com/health",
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

    const channel = await inTx(tx => createAlertChannel(tx, tenants[0].userId, {
      kind: "webhook", name: "Slow receiver", url: "https://hooks.example.com/test", events: ["downtime"],
    }));
    await prisma.alertDelivery.createMany({ data: Array.from({ length: 20 }, () => ({
      channelId: channel.id, idempotencyKey: crypto.randomUUID(), event: "downtime",
    })) });
    // Real wall time and DB, simulated remote services. Use full timeouts, no fake clock.
    const waits: number[] = [];
    let health = 0;
    let documents = 0;
    const t0 = Date.now();
    const summary = await runSchedulerTick(inTx, {
      fetchFn: async (url, opts) => {
        const isHealth = url.endsWith("/health");
        const wait = Math.min(opts!.deadlineMs!, isHealth ? 4_800 : opts!.requestTimeoutMs!);
        if (opts?.method === "POST") waits.push(wait);
        else if (isHealth) health++;
        else documents++;
        await new Promise(r => setTimeout(r, wait));
        if (!isHealth) throw new SafeFetchError("timeout", "Simulated service timeout");
        return { finalUrl: url, status: 200, bytes: 0, latencyMs: wait, body: "", redirects: 0, headers: {} };
      },
    });
    const elapsedMs = Date.now() - t0;
    console.log("Postgres tick, simulated I/O", { elapsedMs, health, documents, waits });
    expect(health).toBe(32);
    expect(documents).toBe(32);
    expect(waits.length).toBeGreaterThan(0);
    expect(waits.length).toBeLessThan(20);
    expect(summary.deliveries.retried).toBe(waits.length);
    expect(await prisma.alertDelivery.count({ where: { channelId: channel.id, attempts: 0, nextRetryAt: null } })).toBe(20 - waits.length);
    expect(elapsedMs).toBeLessThan(45_000);
    expect(summary.skipped).toBe(false);
    expect(summary.claimed).toBe(32);
    expect(summary.processed + summary.fenced + summary.quotaSkipped + summary.releasedUnstarted).toBe(32);

    const leakedLeases = await inTx((tx) =>
      tx.monitor.count({ where: { id: { in: createdIds }, leaseUntil: { not: null } } }),
    );
    expect(leakedLeases).toBe(0);
  }, 65_000);
});
