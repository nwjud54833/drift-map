import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { BillingProvider } from "@/lib/saas/billing";
import { resolveTestDatabaseUrl } from "./safe-test-target.mjs";

const session = vi.hoisted(() => ({ id: "" }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: session.id, email: "admin@example.test" } }) }));
const url = new URL(resolveTestDatabaseUrl());
if (url.hostname !== "127.0.0.1" || url.pathname !== "/driftmap_test" || process.env.RUN_DB_TESTS !== "1")
  throw Error("SaaS tests require the disposable loopback driftmap_test database.");
process.env.DATABASE_URL = url.href;
const { prisma: db } = await import("@/lib/db/prisma");
const { metered } = await import("@/lib/saas/meter");
const { inTransaction, entitlement, lockCustomer, periodFor, changeCounter, storage } = await import(
  "@/lib/saas/ledger"
);
const { administer, adminCommand, administration } = await import("@/lib/saas/admin");
const { catalog } = await import("@/lib/saas/catalog");
const { receiveEvent } = await import("@/lib/saas/billing");
const workspaces = await import("@/app/api/v1/workspaces/route");
const token = await import("@/app/api/v1/workspaces/[workspaceId]/baseline/token/route");
const baseline = await import("@/app/api/v1/workspaces/[workspaceId]/baseline/route");
const billing = await import("@/app/api/v1/billing/[section]/route");
const admin = await import("@/app/api/v1/admin/commerce/route");
const diff = await import("@/app/api/v1/diffs/route");
const ids: string[] = [];
async function customer() {
  const u = await db.user.create({ data: { id: randomUUID() } });
  ids.push(u.id);
  return u.id;
}
let owner = "",
  userId = "";
beforeAll(async () => {
  owner = await customer();
  await db.adminRole.create({ data: { userId: owner, role: "owner" } });
});
beforeEach(async () => {
  vi.stubEnv("DRIFTMAP_QUOTAS", "enforce");
  vi.stubEnv("DRIFTMAP_USAGE_RECORDING", "on");
  vi.stubEnv("DRIFTMAP_MANUAL_SUBSCRIPTIONS", "on");
  vi.stubEnv("DRIFTMAP_BILLING_DASHBOARD", "on");
  vi.stubEnv("AUTH_SECRET", randomUUID());
  vi.stubEnv("DRIFTMAP_ADMIN_EMAILS", "admin@example.test");
  session.id = userId = await customer();
});
afterAll(async () => {
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
  vi.unstubAllEnvs();
});
const urlFor = (route: string) => "http://localhost/api/v1/" + route;
function post(data: unknown, headers: Record<string, string> = {}) {
  return new Request(urlFor("test"), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(data),
  });
}
function adminAction(input: Record<string, unknown>) {
  return inTransaction((tx) =>
    administer(tx, owner, adminCommand.parse({ userId, confirm: true, reason: "isolated test", ...input })),
  );
}
function override(limits: Record<string, number | "unlimited">, features = {}) {
  return adminAction({ action: "override", limits, features });
}
function assign(planId: string) {
  return adminAction({ action: "assign", planId, cycle: "annual", status: "active", complimentary: false });
}
function run(key?: string) {
  return metered(userId, "compare", { key, feature: "cloud" }, async () => Response.json({ ok: true }));
}
async function used() {
  const x = await db.usageCounter.findFirst({ where: { resource: "comparisons", period: { userId } } });
  return Number(x?.used ?? 0);
}
async function workspace() {
  const w = await db.workspace.create({ data: { userId, direction: "response", name: "Synthetic" } });
  const snapshots = await Promise.all(
    ["before", "after"].map((versionLabel) =>
      db.contractSnapshot.create({ data: { workspaceId: w.id, versionLabel, contract: { nodes: [] } } }),
    ),
  );
  await db.workspace.update({
    where: { id: w.id },
    data: { baselineSnapshotId: snapshots[0].id, candidateSnapshotId: snapshots[1].id },
  });
  return { params: Promise.resolve({ workspaceId: w.id }) };
}
it.each([
  ["free", 100, 50, 50000000],
  ["pro", 10000, 5000, 2000000000],
  ["team", 50000, 25000, 10000000000],
] as const)("enforces %s defaults", async (planId, limit, ci, bytes) => {
  if (planId !== "free") await assign(planId);
  await inTransaction(async (tx) => {
    await lockCustomer(tx, userId);
    const a = await entitlement(tx, userId);
    expect(a.limits).toMatchObject({ comparisons: limit, ci, bytes });
    const p = await periodFor(tx, a);
    await changeCounter(tx, p.id, "comparisons", limit - 1);
  });
  expect((await run()).status).toBe(200);
  expect((await run()).status).toBe(429);
  expect(await used()).toBe(limit);
});
it("serializes twenty callers against five remaining slots", async () => {
  await override({ comparisons: 5, rpm: 200, burst: 100 });
  const start = performance.now();
  const results = await Promise.all(Array.from({ length: 20 }, () => run()));
  console.info("20 simultaneous reservations (ms)", Math.round(performance.now() - start));
  expect(results.filter((x) => x.ok)).toHaveLength(5);
  expect(results.filter((x) => x.status === 429)).toHaveLength(15);
  expect(await used()).toBe(5);
});
it("rolls back failures and rejects concurrent duplicate requests", async () => {
  const failure = await metered(userId, "compare", {}, async () => Response.json({}, { status: 422 }));
  expect(failure.status).toBe(422);
  expect(await used()).toBe(0);
  const r = await Promise.all([run("same"), run("same")]);
  expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
  expect(await used()).toBe(1);
});
it("keeps monthly usage through upgrades, downgrades and expired trials", async () => {
  await run();
  await assign("pro");
  await run();
  await assign("free");
  await db.subscription.update({
    where: { userId },
    data: { planId: "team", status: "trialing", endsAt: new Date(0) },
  });
  expect((await inTransaction((tx) => entitlement(tx, userId))).plan.id).toBe("free");
  expect(await used()).toBe(2);
});
it("honors cancellation through the assigned period without clearing usage", async () => {
  await assign("pro");
  expect((await run()).status).toBe(200);
  const result = await billing.POST(post({ confirm: true }), {
    params: Promise.resolve({ section: "cancel" }),
  });
  expect(result.status).toBe(200);
  const plan = () => inTransaction((tx) => entitlement(tx, userId));
  expect((await plan()).plan.id).toBe("pro");
  await db.subscription.update({ where: { userId }, data: { endsAt: new Date(Date.now() - 2000) } });
  expect(await plan()).toMatchObject({ state: "canceled", plan: { id: "free" } });
  expect(await used()).toBe(1);
});
it("records overages during observation and enforces the same counter afterward", async () => {
  await override({ comparisons: 0 });
  vi.stubEnv("DRIFTMAP_QUOTAS", "observe");
  expect((await run()).status).toBe(200);
  expect(
    await db.usageEvent.count({ where: { userId, outcome: "would_reject", resource: "comparisons" } }),
  ).toBe(1);
  vi.stubEnv("DRIFTMAP_QUOTAS", "enforce");
  expect((await run()).status).toBe(429);
  expect(await used()).toBe(1);
});
it("creates a new counter after a UTC boundary and retains the old one", async () => {
  await inTransaction(async (tx) => {
    await lockCustomer(tx, userId);
    for (const now of [new Date("2026-01-31T23:59Z"), new Date("2026-02-01T00:00Z")]) {
      const period = await periodFor(tx, await entitlement(tx, userId, now));
      expect(await changeCounter(tx, period.id, "comparisons", 1)).toBe(1);
    }
  });
  expect(await db.usagePeriod.count({ where: { userId } })).toBe(2);
});
it("enforces simultaneous workspace creation, preserves downgraded reads", async () => {
  const res = await Promise.all(Array.from({ length: 5 }, () => workspaces.POST(post({ name: "New" }))));
  expect(res.filter((r) => r.status === 201)).toHaveLength(3);
  await override({ workspaces: 1 });
  const rows = await (await workspaces.GET(new Request("http://localhost/api/v1/workspaces"))).json();
  expect(rows.workspaces).toHaveLength(3);
  expect((await workspaces.POST(post({ name: "Extra" }))).status).toBe(429);
});
it("rejects a compound diff atomically on snapshot or byte exhaustion", async () => {
  const data = {
    direction: "event",
    baseline: { label: "old", payloads: [{ id: 1 }] },
    candidate: { label: "new", payloads: [{ key: 2 }] },
  };
  await override({ snapshots: 1 });
  expect((await diff.POST(post(data))).status).toBe(429);
  await override({ bytes: 1 });
  expect((await diff.POST(post(data))).status).toBe(429);
  expect(await db.workspace.count({ where: { userId } })).toBe(0);
  expect(await used()).toBe(0);
  expect(await inTransaction((tx) => storage(tx, userId))).toBe(0);
  await override({});
  expect((await diff.POST(post(data))).status).toBe(201);
  expect(await inTransaction((tx) => storage(tx, userId))).toBeGreaterThan(200);
  await db.workspace.deleteMany({ where: { userId } });
  expect(await inTransaction((tx) => storage(tx, userId))).toBe(0);
});
it("binds scoped credentials to one grant and enforces CI quota before promotion", async () => {
  await override({ ci: 1 });
  const ctx = await workspace();
  const [read, promote, badge] = await Promise.all(
    ["read", "promote", "badge"].map((scope) => token.POST(post({ scope }), ctx)),
  );
  expect([read.status, promote.status, badge.status]).toEqual([200, 200, 200]);
  const bearer = { authorization: "Bearer " + (await read.json()).token };
  expect((await baseline.GET(new Request(urlFor("baseline"), { headers: bearer }), ctx)).status).toBe(200);
  const before = await db.contractSnapshot.count();
  expect(
    (
      await baseline.POST(
        post({ document: '{"id":1}' }, { authorization: "Bearer " + (await promote.json()).token }),
        ctx,
      )
    ).status,
  ).toBe(429);
  expect(await db.contractSnapshot.count()).toBe(before);
  expect((await token.POST(post({ scope: "read" }), await workspace())).status).toBe(429);
  const grants = await db.accessGrant.findMany({ where: { userId } });
  expect(grants).toHaveLength(1);
  expect(
    (await billing.POST(post({ grantId: grants[0].id }), { params: Promise.resolve({ section: "revoke" }) }))
      .status,
  ).toBe(200);
  expect((await baseline.GET(new Request(urlFor("baseline"), { headers: bearer }), ctx)).status).toBe(401);
});
it("independently limits review links and prevents cross-account revocation", async () => {
  await override({ reviews: 1 });
  expect((await token.POST(post({ scope: "review" }), await workspace())).status).toBe(200);
  expect((await token.POST(post({ scope: "review" }), await workspace())).status).toBe(429);
  const grant = await db.accessGrant.findFirstOrThrow({ where: { userId } });
  session.id = await customer();
  expect(
    (await billing.POST(post({ grantId: grant.id }), { params: Promise.resolve({ section: "revoke" }) }))
      .status,
  ).toBe(404);
});
it("releases a shared link when its snapshot is deleted", async () => {
  const snapshot = await import("@/app/api/v1/snapshots/[snapshotId]/route");
  const ctx = await workspace();
  expect((await token.POST(post({ scope: "review" }), ctx)).status).toBe(200);
  const grant = await db.accessGrant.findFirstOrThrow({ where: { userId } });
  const result = await snapshot.DELETE(new Request(urlFor("snapshot"), { method: "DELETE" }), {
    params: Promise.resolve({ snapshotId: grant.binding.split(":")[1] }),
  });
  expect(result.status).toBe(204);
  expect((await db.accessGrant.findUniqueOrThrow({ where: { id: grant.id } })).revokedAt).not.toBeNull();
});
it("limits the catalog and queues a plan request without elevating the caller", async () => {
  const p = await db.plan.findUniqueOrThrow({ where: { id: "pro" } });
  const id = "custom" + randomUUID();
  if (!p.limits || !p.features) throw new Error("Seed plan has no policy");
  await db.plan.create({ data: { ...p, limits: p.limits, features: p.features, id, selfServe: false } });
  try {
    const read = () =>
      billing
        .GET(new Request(urlFor("summary")), { params: Promise.resolve({ section: "summary" }) })
        .then((r) => r.json());
    const requestPlan = (plan: string) =>
      billing.POST(post({ plan, cycle: "annual" }), { params: Promise.resolve({ section: "request" }) });
    expect((await read()).plans.map((x: { id: string }) => x.id)).not.toContain(id);
    expect((await requestPlan(id)).status).toBe(403);
    expect((await requestPlan("team")).status).toBe(202);
    expect(await read()).toMatchObject({
      subscription: { id: "free" },
      pending: { plan: "team", cycle: "annual" },
    });
    const requests = await inTransaction((tx) => administration(tx, owner, new URLSearchParams()));
    expect(requests.requests.some((r) => r.userId === userId && r.plan === "team")).toBe(true);
    await assign("team");
    expect((await read()).pending).toBeNull();
  } finally {
    await db.plan.delete({ where: { id } });
  }
});
it("publishes only available public plans and reflects owner pricing and limits", async () => {
  const p = await db.plan.findUniqueOrThrow({ where: { id: "team" } });
  const id = "catalog-" + randomUUID();
  const configure = (available: boolean, selfServe: boolean) =>
    inTransaction((tx) =>
      administer(
        tx,
        owner,
        adminCommand.parse({
          action: "plan",
          id,
          name: "Catalog test",
          currency: "USD",
          monthlyPaise: 1234,
          annualPaise: 11234,
          available,
          selfServe,
          features: p.features,
          limits: { ...(p.limits as object), workspaces: 42 },
          confirm: true,
          reason: "Catalog regression",
        }),
      ),
    );
  try {
    await configure(true, true);
    expect((await catalog(db)).find((x) => x.id === id)).toMatchObject({
      currency: "USD",
      monthlyPaise: 1234,
      annualPaise: 11234,
      limits: { workspaces: 42 },
    });
    await configure(true, false);
    expect((await catalog(db)).some((x) => x.id === id)).toBe(false);
    await configure(false, true);
    expect((await catalog(db)).some((x) => x.id === id)).toBe(false);
  } finally {
    await db.plan.deleteMany({ where: { id } });
  }
});

it("accepts a quote request without changing the subscription or granting access", async () => {
  expect((await catalog(db)).map((p) => p.id)).toEqual(
    expect.arrayContaining(["free", "pro", "team", "enterprise"]),
  );
  const section = { params: Promise.resolve({ section: "request" }) };
  expect((await billing.POST(post({ plan: "enterprise", cycle: "annual" }), section)).status).toBe(202);
  expect(
    (await billing.POST(post({ plan: "enterprise", currency: "USD", cycle: "annual" }), section)).status,
  ).toBe(400);
  expect((await db.subscription.findUniqueOrThrow({ where: { userId } })).planId).toBe("free");
});

it("reports only the caller's usage, remaining allowance and resets without credentials", async () => {
  await override({ comparisons: 6, workspaces: 8 });
  await run();
  await run();
  const meter = async () =>
    (
      await billing.GET(new Request(urlFor("meter")), {
        params: Promise.resolve({ section: "meter" }),
      })
    ).json();
  const data = await meter();
  expect(data).toMatchObject({
    plan: "Free",
    used: { comparisons: 2 },
    remaining: { comparisons: 4, workspaces: 8 },
  });
  expect(Date.parse(data.dailyReset)).toBeGreaterThan(Date.now());
  expect(Date.parse(data.monthlyReset)).toBeGreaterThan(Date.now());
  expect(data).not.toHaveProperty("grants");
  expect(data).not.toHaveProperty("history");
  session.id = await customer();
  expect((await meter()).used.comparisons).toBe(0);
});

it("applies an administrative adjustment once even on concurrent retries", async () => {
  session.id = owner;
  const key = randomUUID();
  const postAdjustment = () =>
    admin.POST(
      post(
        { action: "adjust", userId, confirm: true, reason: "Correction", resource: "comparisons", delta: 2 },
        { "Idempotency-Key": key },
      ),
    );
  const responses = await Promise.all([postAdjustment(), postAdjustment()]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await used()).toBe(2);
});
it("serializes a change of plan with a reservation at the free boundary", async () => {
  await inTransaction(async (tx) => {
    await lockCustomer(tx, userId);
    const p = await periodFor(tx, await entitlement(tx, userId));
    await changeCounter(tx, p.id, "comparisons", 100);
  });
  const [attempt] = await Promise.all([run(), assign("pro")]);
  expect([200, 429]).toContain(attempt.status);
  expect(await used()).toBe(attempt.ok ? 101 : 100);
  expect((await run()).status).toBe(200);
  expect(await used()).toBe(attempt.ok ? 102 : 101);
});
it("blocks forged plan changes and unprivileged actions even for allowlisted sessions", async () => {
  expect(
    (
      await admin.POST(
        post({ action: "suspend", userId: owner, suspended: true, confirm: true, reason: "forged" }),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await billing.POST(post({ plan: "team", status: "active" }), {
        params: Promise.resolve({ section: "checkout" }),
      })
    ).status,
  ).toBe(400);
  await db.adminRole.create({ data: { userId, role: "analyst" } });
  expect(
    (
      await admin.POST(
        post({ action: "suspend", userId: owner, suspended: true, confirm: true, reason: "forged" }),
      )
    ).status,
  ).toBe(403);
  expect((await db.subscription.findUniqueOrThrow({ where: { userId } })).planId).toBe("free");
});
it("denies disabled features and suspended access even in observe mode", async () => {
  vi.stubEnv("DRIFTMAP_QUOTAS", "observe");
  await override({ comparisons: 0 });
  expect((await run()).status).toBe(200);
  expect(await db.usageEvent.count({ where: { userId, outcome: "would_reject" } })).toBe(1);
  await override({}, { cloud: false });
  expect((await run()).status).toBe(403);
  await adminAction({ action: "suspend", suspended: true });
  expect((await workspaces.GET(new Request("http://localhost/api/v1/workspaces"))).status).toBe(403);
  await adminAction({ action: "suspend", suspended: false });
  expect((await workspaces.GET(new Request("http://localhost/api/v1/workspaces"))).status).toBe(200);
});
it("rejects negative adjustments and logs changes", async () => {
  await run();
  await expect(adminAction({ action: "adjust", resource: "comparisons", delta: -2 })).rejects.toMatchObject({
    status: 409,
  });
  await adminAction({ action: "adjust", resource: "comparisons", delta: -1 });
  expect(await used()).toBe(0);
  expect(await db.adminAudit.count({ where: { target: userId, action: "adjust" } })).toBe(1);
  const view = await inTransaction((tx) => administration(tx, owner, new URLSearchParams({ user: userId })));
  expect(view.customer?.usage.used.comparisons).toBe(0);
});
it("rates by user, includes retry metadata and does not consume a comparison", async () => {
  await override({ rpm: 1 });
  // Keep both hits in one fixed minute, ahead of PostgreSQL's real-time bucket cleanup.
  const boundary = (Math.floor(Date.now() / 60_000) + 3) * 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(boundary - 500);
    expect((await run()).status).toBe(200);
    const response = await run();
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(response.headers.get("Retry-After")).toBe("1");
    expect(await used()).toBe(1);
    expect((await metered(owner, "compare", {}, async () => Response.json({}))).status).toBe(200);
    vi.setSystemTime(boundary);
    expect((await run()).status).toBe(200);
  } finally {
    vi.useRealTimers();
  }
});
it("checks all owner identity factors and serializes first-owner setup", async () => {
  const { initializeOwner } = await import("@/lib/saas/bootstrap");
  const email = "operator@example.test",
    subject = randomUUID();
  await db.user.update({
    where: { id: userId },
    data: { email, accounts: { create: { provider: "github", providerAccountId: subject, type: "oauth" } } },
  });
  await db.adminRole.delete({ where: { userId: owner } });
  try {
    const init = (sub = subject, staff = [email]) =>
      inTransaction((tx) => initializeOwner(tx, userId, "github", sub, staff));
    await expect(init(randomUUID())).rejects.toThrow("Identity check");
    await expect(init(subject, [])).rejects.toThrow("Identity check");
    const results = await Promise.allSettled([init(), init()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.adminAudit.count({ where: { target: userId, action: "owner.initialize" } })).toBe(1);
  } finally {
    await db.adminRole.deleteMany({ where: { userId } });
    await db.adminRole.create({ data: { userId: owner, role: "owner" } });
  }
});
it("limits daily comparisons atomically and ignores yesterday's events", async () => {
  await override({ daily: 2, comparisons: "unlimited", burst: 50 });
  await db.usageEvent.create({
    data: {
      userId,
      createdAt: new Date(Date.now() - 86400000),
      operation: "compare",
      outcome: "ok",
      resource: "comparisons",
    },
  });
  const r = await Promise.all(Array.from({ length: 6 }, () => run()));
  expect(r.filter((v) => v.ok)).toHaveLength(2);
  expect(r.filter((v) => v.status === 429)).toHaveLength(4);
  expect(await used()).toBe(2);
});
it("rejects oversized documents without consuming API or comparison allowances", async () => {
  const payload = {
    direction: "response",
    baseline: { label: "v1", payloads: [{ name: "₹" }] },
    candidate: { label: "v2", payloads: [{}] },
  };
  await override({ documentBytes: 12, apiRequests: 1 });
  expect((await diff.POST(post(payload))).status).toBe(413);
  expect(await used()).toBe(0);
  expect(await db.usageCounter.count({ where: { period: { userId } } })).toBe(0);
  await override({ documentBytes: "unlimited", apiRequests: 1 });
  expect((await diff.POST(post(payload))).status).toBe(201);
  expect((await run()).status).toBe(429);
  expect((await workspaces.GET(new Request(urlFor("workspaces")))).status).toBe(200);
  expect(await used()).toBe(1);
});
it("observes commercial rate, daily and API overages without rejecting", async () => {
  vi.stubEnv("DRIFTMAP_QUOTAS", undefined);
  await override({ rpm: 1, burst: 1, daily: 0, apiRequests: 0 });
  for (let i = 0; i < 3; i++) expect((await run()).status).toBe(200);
  const rows = await db.usageEvent.findMany({ where: { userId, outcome: "would_reject" } });
  expect(rows.map((r) => r.resource)).toEqual(
    expect.arrayContaining(["daily", "apiRequests", "burst", "rpm"]),
  );
  expect(await used()).toBe(3);
});
it("retains deduplication, suspension and role checks with metering paused", async () => {
  vi.stubEnv("DRIFTMAP_USAGE_RECORDING", "off");
  await override({ comparisons: 0 });
  expect((await run("job")).status).toBe(200);
  expect((await run("job")).status).toBe(409);
  expect(await used()).toBe(0);
  await adminAction({ action: "suspend", suspended: true });
  expect((await run()).status).toBe(403);
});
it("keeps manual control independent of Stripe and the customer dashboard", async () => {
  vi.stubEnv("DRIFTMAP_BILLING", "off");
  vi.stubEnv("DRIFTMAP_BILLING_DASHBOARD", "off");
  expect(
    (await billing.GET(new Request(urlFor("summary")), { params: Promise.resolve({ section: "summary" }) }))
      .status,
  ).toBe(404);
  await assign("pro");
  vi.stubEnv("DRIFTMAP_MANUAL_SUBSCRIPTIONS", "off");
  await expect(assign("team")).rejects.toMatchObject({ status: 403 });
  expect((await db.subscription.findUniqueOrThrow({ where: { userId } })).planId).toBe("pro");
});
it("extends a trial to the exact date and records both decisions", async () => {
  await adminAction({
    action: "assign",
    planId: "team",
    status: "trialing",
    days: 7,
    complimentary: false,
    cycle: "monthly",
  });
  const end = new Date(Date.now() + 14 * 86400000);
  await adminAction({ action: "expiry", endsAt: end.toISOString() });
  await expect(adminAction({ action: "expiry", endsAt: new Date(0).toISOString() })).rejects.toMatchObject({
    status: 409,
  });
  const plan = await inTransaction((tx) => entitlement(tx, userId, end));
  expect(plan.plan.id).toBe("free");
  expect(plan.subscription.endsAt).toEqual(end);
  expect(await db.subscriptionHistory.count({ where: { userId, action: "expiry" } })).toBe(1);
  expect(await db.adminAudit.count({ where: { target: userId, action: "expiry" } })).toBe(1);
});
it("allows an owner to revoke the correct grant only and blocks suspended staff", async () => {
  const ctx = await workspace();
  const result = await token.POST(post({ scope: "read" }), ctx);
  const headers = { authorization: "Bearer " + (await result.json()).token };
  const grant = await db.accessGrant.findFirstOrThrow({ where: { userId } });
  await expect(
    adminAction({ action: "revoke", grantId: grant.id, userId: await customer() }),
  ).rejects.toMatchObject({ status: 409 });
  await adminAction({ action: "revoke", grantId: grant.id });
  expect((await baseline.GET(new Request(urlFor("baseline"), { headers }), ctx)).status).toBe(401);
  await db.adminRole.create({ data: { userId, role: "billing" } });
  await adminAction({ action: "suspend", suspended: true });
  expect((await admin.GET(new Request(urlFor("admin/commerce")))).status).toBe(403);
});
it("creates a custom owner-defined term and inherits plan rules after overrides expire", async () => {
  const planId = "enterprise-" + randomUUID();
  const p = await db.plan.findUniqueOrThrow({ where: { id: "team" } });
  await inTransaction((tx) =>
    administer(
      tx,
      owner,
      adminCommand.parse({
        action: "plan",
        confirm: true,
        reason: "Enterprise test",
        id: planId,
        name: "Enterprise",
        features: p.features,
        limits: p.limits,
        monthlyPaise: 0,
        annualPaise: 0,
        available: true,
        selfServe: false,
        durationDays: 45,
      }),
    ),
  );
  try {
    await assign(planId);
    const s = await db.subscription.findUniqueOrThrow({ where: { userId } });
    expect(+s.endsAt! - +s.startedAt).toBe(45 * 86400000);
    await override({ daily: 5 }, { ci: false });
    expect((await inTransaction((tx) => entitlement(tx, userId))).features.ci).toBe(false);
    await db.customerOverride.update({ where: { userId }, data: { expiresAt: new Date(0) } });
    expect((await inTransaction((tx) => entitlement(tx, userId))).limits.daily).toBe("unlimited");
  } finally {
    await assign("free");
    await db.plan.delete({ where: { id: planId } });
  }
});
it("rejects forged checkout pricing and provider identifiers before checkout", async () => {
  const ctx = { params: Promise.resolve({ section: "checkout" }) };
  for (const patch of [{ paise: 1 }, { product: "untrusted" }, { customer: "other" }, { status: "active" }]) {
    expect((await billing.POST(post({ plan: "team", cycle: "annual", ...patch }), ctx)).status).toBe(400);
  }
  expect(await db.checkout.count({ where: { userId } })).toBe(0);
});
it("processes one verified test order once and resists stale webhook state", async () => {
  // Different PostgreSQL connections can report times a millisecond apart in reverse order.
  // This fixture represents a new checkout, after the customer's initial subscription.
  const subscriptionStart = await db.subscription.findUniqueOrThrow({ where: { userId } });
  const order = await inTransaction((tx) =>
    tx.checkout.create({
      data: {
        userId,
        planId: "pro",
        cycle: "monthly",
        paise: 49900,
        createdAt: new Date(subscriptionStart.updatedAt.getTime() + 1000),
        sessionRef: "cs_test_example",
        expiresAt: new Date(Date.now() + 300000),
      },
    }),
  );
  let state = "active",
    end = 1900000000,
    price = 49900;
  const provider: BillingProvider = {
    async checkout() {
      throw Error();
    },
    async cancel() {
      throw Error();
    },
    async session(id) {
      return { id, customer: "cus_1", subscription: "sub_1", status: "complete" };
    },
    async subscription() {
      return {
        livemode: false,
        id: "sub_1",
        customer: "cus_1",
        status: state,
        cancel_at_period_end: false,
        metadata: { order: order.id },
        items: {
          data: [
            {
              current_period_start: 1700000000,
              current_period_end: end,
              quantity: 1,
              price: {
                currency: "inr",
                unit_amount: price,
                recurring: { interval: "month", interval_count: 1 },
              },
            },
          ],
        },
      };
    },
  };
  const event = {
    id: "evt_1",
    livemode: false,
    type: "checkout.session.completed",
    created: 1700000000,
    data: { object: { id: "cs_test_example", customer: "cus_1" } },
  };
  await expect(receiveEvent({ ...event, livemode: true }, provider)).rejects.toThrow();
  price = 1;
  await expect(receiveEvent(event, provider)).rejects.toThrow();
  price = 49900;
  state = "past_due";
  await expect(receiveEvent(event, provider)).rejects.toThrow();
  expect((await db.subscription.findUniqueOrThrow({ where: { userId } })).planId).toBe("free");
  state = "active";
  expect((await Promise.all([receiveEvent(event, provider), receiveEvent(event, provider)])).sort()).toEqual([
    "duplicate",
    "recorded",
  ]);
  await receiveEvent(
    {
      ...event,
      id: "evt_2",
      created: 1600000000,
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_1", customer: "cus_1" } },
    },
    provider,
  );
  expect((await db.subscription.findUniqueOrThrow({ where: { userId } })).status).toBe("active");
  expect(await db.subscriptionHistory.count({ where: { userId } })).toBe(1);
  const messages = await db.notification.findMany({ where: { userId, kind: "Subscription" } });
  expect(messages).toHaveLength(1);
  expect(messages[0].message).toContain("No live payment was collected");
  for (const next of ["past_due", "active", "canceled"]) {
    state = next;
    if (next === "active") end += 30 * 86400;
    await receiveEvent(
      {
        ...event,
        id: "evt_" + next,
        type: "customer.subscription.updated",
        data: { object: { id: "sub_1", customer: "cus_1" } },
      },
      provider,
    );
    // Match the UTC transaction used by every billing operation, and independently
    // check the stored instant with PostgreSQL rather than a driver timezone conversion.
    const subscription = await inTransaction((tx) =>
      tx.subscription.findUniqueOrThrow({ where: { userId } }),
    );
    const [stored] = await inTransaction(
      (tx) =>
        tx.$queryRaw<
          { seconds: number }[]
        >`SELECT extract(epoch FROM "endsAt")::integer as seconds FROM "Subscription" WHERE "userId"=${userId}`,
    );
    expect(stored.seconds).toBe(end);
    expect(subscription.status).toBe(next);
    expect(subscription.endsAt?.getTime()).toBe(end * 1000);
  }
  expect((await inTransaction((tx) => entitlement(tx, userId))).plan.id).toBe("free");
});

const insights = await import("@/app/api/v1/admin/analytics/route");
const notifications = await import("@/app/api/v1/notifications/route");
const notifyRequest = (args: unknown) => notifications.POST(post(args));
async function stats(days = 30) {
  return insights.GET(new Request(urlFor("admin/analytics?days=" + days)));
}
it("gates analytics on ownership and calculates distinct accounts, UTC windows and rates", async () => {
  expect((await stats()).status).toBe(403);
  session.id = owner;
  expect((await stats(366)).status).toBe(409);
  const now = new Date();
  const baseline = await (await stats(7)).json();
  const start = new Date(+now - 86400000);
  const prior = new Date(+now - 8 * 86400000);
  const events = [start, start, prior].map((createdAt) => ({
    userId,
    operation: "compare",
    outcome: "ok",
    resource: "comparisons",
    createdAt,
  }));
  await inTransaction(tx => tx.usageEvent.createMany({
    data: [
      ...events,
      { userId, operation: "compare", resource: "rate", outcome: "rate", createdAt: start, quantity: 0 },
    ],
  }));
  await inTransaction(tx => tx.subscriptionHistory.create({
    data: { userId, action: "request_plan", details: { plan: "team", cycle: "annual" }, createdAt: start },
  }));
  await assign("team");
  const reply = await stats(7);
  expect(reply.status).toBe(200);
  const result = await reply.json();
  expect(result.audience.active).toBe(baseline.audience.active + 1);
  expect(result.audience.prior).toBe(baseline.audience.prior + 1);
  expect(result.series).toHaveLength(14);
  expect(result.series[12].comparisons).toBe(baseline.series[12].comparisons + 2);
  expect(result.series[12].rate).toBe(baseline.series[12].rate + 1);
  expect(result.rates.find((x: { current: boolean }) => x.current).converted).toBeGreaterThan(0);
  expect(JSON.stringify(result)).not.toContain(userId);
});
it("derives projections by currency and excludes gifts and trials", async () => {
  const { analytics } = await import("@/lib/saas/analytics");
  const before = await inTransaction((tx) => analytics(tx, owner, 365));
  const plan = await db.plan.findUniqueOrThrow({ where: { id: "pro" } });
  const testPlan = "synthetic" + randomUUID().slice(0, 8);
  await db.plan.create({
    data: {
      ...plan,
      id: testPlan,
      currency: "CAD",
      annualPaise: 120000,
      features: plan.features!,
      limits: plan.limits!,
    },
  });
  try {
    await assign(testPlan);
    const after = await inTransaction((tx) => analytics(tx, owner, 365));
    expect(after.quotes.some((row) => row.currency === "CAD" && row.value >= 120000)).toBe(true);
    expect(after.projected.CAD.monthly).toBe((before.projected.CAD?.monthly ?? 0) + 10000);
    await adminAction({
      action: "assign",
      planId: testPlan,
      status: "trialing",
      days: 4,
      cycle: "monthly",
      complimentary: false,
    });
    const trial = await inTransaction((tx) => analytics(tx, owner, 365));
    expect(trial.projected.CAD).toEqual(before.projected.CAD);
    await adminAction({
      action: "assign",
      planId: testPlan,
      status: "active",
      cycle: "monthly",
      complimentary: true,
    });
    const gift = await inTransaction((tx) => analytics(tx, owner, 365));
    expect(gift.projected.CAD).toEqual(before.projected.CAD);
    expect(gift.complimentary).toBe(before.complimentary + 1);
    await db.plan.update({ where: { id: testPlan }, data: { durationDays: 14 } });
    await assign(testPlan);
    await db.plan.update({ where: { id: testPlan }, data: { durationDays: null } });
    const fixed = await inTransaction((tx) => analytics(tx, owner, 365));
    expect(fixed.projected.CAD).toEqual(before.projected.CAD);
    expect(fixed.quotes).toEqual(gift.quotes);
  } finally {
    await assign("free");
    await db.plan.delete({ where: { id: testPlan } });
  }
});
it("deduplicates thresholds, expiry reminders and isolates reads between accounts", async () => {
  await adminAction({
    action: "assign",
    planId: "pro",
    status: "trialing",
    days: 3,
    cycle: "monthly",
    complimentary: false,
  });
  await override({ comparisons: 10 });
  for (let i = 0; i < 10; i++) expect((await run()).ok).toBe(true);
  await Promise.all([notifyRequest({ action: "sync" }), notifyRequest({ action: "sync" })]);
  const a = await (await notifyRequest({ action: "sync" })).json();
  expect(a.items.filter((n: { key: string }) => n.key.startsWith("limit:comparisons:"))).toHaveLength(3);
  expect(a.items.filter((n: { kind: string }) => n.kind === "Trial")).toHaveLength(1);
  session.id = await customer();
  expect((await notifyRequest({ action: "sync", userId })).status).toBe(400);
  expect((await (await notifyRequest({ action: "read", key: a.items[0].key })).json()).unread).toBe(0);
  expect((await (await notifyRequest({ action: "all" })).json()).unread).toBe(0);
  session.id = userId;
  expect((await (await notifyRequest({ action: "sync" })).json()).unread).toBe(a.unread);
  expect((await (await notifyRequest({ action: "read", key: a.items[0].key })).json()).unread).toBe(
    a.unread - 1,
  );
  expect((await (await notifyRequest({ action: "all" })).json()).unread).toBe(0);
});

it("keeps notes private and binds rejection to the latest request", async () => {
  await adminAction({ action: "note", note: "Confidential operator only" });
  const req = await db.subscriptionHistory.create({
    data: { userId, action: "request_plan", details: { plan: "team", cycle: "monthly" } },
  });
  await expect(adminAction({ action: "reject", requestId: "stale" })).rejects.toMatchObject({
    code: "stale_request",
  });
  await adminAction({ action: "reject", requestId: req.id });
  const res = await billing.GET(new Request(urlFor("billing/summary")), {
    params: Promise.resolve({ section: "summary" }),
  });
  const customerReport = await res.json();
  expect(customerReport.pending).toBeNull();
  expect(JSON.stringify(customerReport)).not.toMatch(/Confidential operator only|isolated test/);
  const messages = await (await notifyRequest({ action: "sync" })).text();
  expect(messages).toContain("declined");
  expect(messages).not.toMatch(/Confidential operator only|isolated test/);
  const record = await inTransaction((tx) =>
    administration(tx, owner, new URLSearchParams({ user: userId })),
  );
  expect(record.auditLog.some((row) => row.note === "Confidential operator only")).toBe(true);
});
it("records announcements once per account and protects owner actions", async () => {
  const cmd = adminCommand.parse({
    action: "announce",
    message: "Service update",
    confirm: true,
    reason: "testing audience",
  });
  await expect(inTransaction((tx) => administer(tx, userId, cmd))).rejects.toMatchObject({ code: "role" });
  await inTransaction((tx) => administer(tx, owner, cmd));
  expect(await db.notification.count({ where: { userId, kind: "Announcement" } })).toBe(1);
  expect(await db.notification.count({ where: { userId: owner, kind: "Announcement" } })).toBe(1);
  expect(adminCommand.safeParse({ ...cmd, confirm: false }).success).toBe(false);
});
it("isolates calendar series and storage totals", async () => {
  await workspace();
  await run();
  const activity = async () =>
    (
      await billing.GET(new Request(urlFor("billing/activity")), {
        params: Promise.resolve({ section: "activity" }),
      })
    ).json();
  const data = await activity();
  expect(data.daily[0].comparisons).toBe(1);
  expect(data.monthly[0].comparisons).toBe(1);
  expect(data.storage.length).toBeGreaterThan(0);
  session.id = await customer();
  const other = await activity();
  expect(other.storage).toEqual([]);
  expect(other.daily.every((d: { comparisons: number }) => !d.comparisons)).toBe(true);
});

it("approves an exact pending term once and rejects replay after approval", async () => {
  const request = await db.subscriptionHistory.create({
    data: { userId, action: "request_plan", details: { plan: "pro", cycle: "monthly" } },
  });
  const approval = {
    action: "assign",
    requestId: request.id,
    planId: "pro",
    cycle: "monthly",
    status: "active",
    complimentary: false,
  };
  await expect(adminAction({ ...approval, cycle: "annual" })).rejects.toMatchObject({ code: "plan" });
  await adminAction(approval);
  await expect(adminAction(approval)).rejects.toMatchObject({ code: "stale_request" });
  expect(await db.notification.count({ where: { userId, message: { contains: "approved" } } })).toBe(1);
  expect((await db.subscription.findUniqueOrThrow({ where: { userId } })).planId).toBe("pro");
});
it("filters a masked profile and pages the audit trail without skipping older notes", async () => {
  const read = (v: Record<string, string>) =>
    inTransaction((tx) =>
      administration(
        tx,
        owner,
        new URLSearchParams({ user: userId, q: userId, state: "active", sort: "activity", ...v }),
      ),
    );
  await db.adminAudit.createMany({
    data: Array.from({ length: 30 }, (_, i) => ({
      actorId: owner,
      action: "note",
      target: userId,
      details: { note: "Entry " + i },
    })),
  });
  const a = await read({});
  const b = await read({ audit: "1", before: a.auditCursor! });
  expect(a.users.map((row) => row.id)).toEqual([userId]);
  expect([...a.auditLog, ...b.auditLog].filter((x) => x.action === "note")).toHaveLength(30);
  expect(new Set([...a.auditLog, ...b.auditLog].map((x) => x.id)).size).toBe(30);
  expect((await read({ state: "expired" })).users).toHaveLength(0);
});
it("records new registration dates and keeps unknown pre-migration dates out of the counts", async () => {
  const { analytics } = await import("@/lib/saas/analytics");
  const summary = () => inTransaction((tx) => analytics(tx, owner, 30));
  const a = await summary();
  await db.user.update({ where: { id: userId }, data: { registeredAt: null } });
  const b = await summary();
  expect(b.base.undated).toBe(a.base.undated + 1);
  expect(b.series.at(-1)!.signups).toBe(a.series.at(-1)!.signups - 1);
  expect(b.base.customers).toBe(a.base.customers);
});

it("requires a confirmed, same-origin owner announcement and delivers a concurrent retry once", async () => {
  const message = "Release " + randomUUID();
  const command = { action: "announce", message, confirm: true, reason: "Release verification" };
  const headers = { "Idempotency-Key": randomUUID() };
  const send = () => admin.POST(post(command, headers));
  await db.adminRole.create({ data: { userId, role: "billing" } });
  expect((await send()).status).toBe(403);
  session.id = owner;
  expect((await admin.POST(post(command))).status).toBe(400);
  expect((await admin.POST(post(command, { ...headers, origin: "https://other.example" }))).status).toBe(403);
  expect((await admin.POST(post({ ...command, reason: "  " }, headers))).status).toBe(400);
  expect(await db.notification.count({ where: { message } })).toBe(0);
  expect((await Promise.all([send(), send()])).map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await db.notification.count({ where: { userId, message } })).toBe(1);
});

it("isolates identical announcement keys and rejects cross-origin notification actions", async () => {
  const other = await customer();
  const key = "announce:" + randomUUID();
  await db.notification.createMany({
    data: [userId, other].map((id) => ({ userId: id, key, message: "Maintenance", kind: "Announcement" })),
  });
  expect((await notifications.POST(post({ action: "all" }, { origin: "https://other.example" }))).status).toBe(403);
  expect((await notifyRequest({ action: "read", key, userId: other })).status).toBe(400);
  expect(await db.notification.count({ where: { key, readAt: null } })).toBe(2);
  expect((await notifyRequest({ action: "read", key })).status).toBe(200);
  expect((await notifyRequest({ action: "all" })).status).toBe(200);
  expect(await db.notification.findMany({ where: { key, readAt: null }, select: { userId: true } }))
    .toEqual([{ userId: other }]);
});

it("counts leap-day midnight exactly once across UTC windows and ignores future events", async () => {
  const { analytics, customerSeries } = await import("@/lib/saas/analytics");
  const now = new Date("2024-03-06T00:00:00.000Z");
  const times = ["2024-02-28T23:59:59.999Z", "2024-02-29T00:00:00.000Z",
    "2024-03-01T00:00:00.000Z", now.toISOString(), "2024-03-06T00:00:00.001Z"];
  await inTransaction(async tx => {
    await tx.usageEvent.createMany({
      data: times.map(t => ({ userId, createdAt: new Date(t), operation: "compare", resource: "comparisons", outcome: "ok" })),
    });
    await tx.user.update({ where: { id: userId }, data: { registeredAt: new Date(times[1]) } });
    const stored = await tx.$queryRaw<{ ms: bigint }[]>`
      SELECT (extract(epoch FROM "createdAt") * 1000)::bigint ms
      FROM "UsageEvent" WHERE "userId"=${userId} ORDER BY "createdAt"`;
    expect(stored.map(r => Number(r.ms))).toEqual(times.map(t => Date.parse(t)));
  });
  const report = await inTransaction(tx => analytics(tx, owner, 7, now));
  expect(report.series[6]).toMatchObject({ day: "2024-02-28", comparisons: 1 });
  expect(report.series[7]).toMatchObject({ day: "2024-02-29", signups: 1, comparisons: 1 });
  expect(report.series[13]).toMatchObject({ day: "2024-03-06", comparisons: 1 });
  expect(report.audience).toMatchObject({ active: 1, prior: 1, daily: 1, weekly: 1, monthly: 1 });
  const series = await inTransaction(tx => customerSeries(tx, userId, now));
  expect(series.monthly.map(m => [m.month, m.comparisons])).toEqual([["2024-03", 2], ["2024-02", 2]]);
});

it("uses the same expiry instant as the entitlement engine for trials, cancellation and grace", async () => {
  const { analytics } = await import("@/lib/saas/analytics");
  const now = new Date("2033-01-01T00:00:00Z");
  const summarize = () => inTransaction(tx => analytics(tx, owner, 7, now));
  const count = (result: Awaited<ReturnType<typeof summarize>>, state: string) =>
    result.distribution.filter(r => r.state === state).reduce((sum, row) => sum + row.accounts, 0);
  const initial = await summarize();
  for (const [status, cancelAtEnd, expected] of [
    ["trialing", false, "expired"], ["active", true, "canceled"], ["past_due", false, "expired"],
  ] as const) {
    await inTransaction(tx => tx.subscription.update({
      where: { userId }, data: { status, cancelAtEnd, planId: "team", endsAt: now, graceUntil: now },
    }));
    const current = await summarize();
    expect(count(current, expected)).toBe(count(initial, expected) + 1);
    const access = await inTransaction(tx => entitlement(tx, userId, now));
    expect(access.state).toBe(expected);
    expect(access.plan.id).toBe("free");
  }
});

it("emits inline transactional threshold notifications for all resource writes and admin adjust without sync", async () => {
  await override({ workspaces: 1, snapshots: 2, tokens: 1, reviews: 1, ci: 10, bytes: 1000000 });
  const createdRes = await diff.POST(
    post({
      direction: "response",
      workspaceName: "Inline notice workspace",
      baseline: { label: "v1", payloads: [{ id: 1, currency: "USD" }] },
      candidate: { label: "v2", payloads: [{ id: 1 }] },
    }),
  );
  expect(createdRes.status).toBe(201);
  const createdBody = await createdRes.json();
  const wsId: string = createdBody.workspaceId;

  // Trigger inline bytes notification by tightening limit just above current logical storage
  const usedBytes = await inTransaction((tx) => storage(tx, userId));
  await override({ workspaces: 1, snapshots: 2, tokens: 1, reviews: 1, ci: 10, bytes: usedBytes + 600 });
  const wsPatch = await workspaces.POST(post({ name: "Overbytes", direction: "response" }));
  expect(wsPatch.status).toBe(429);
  await override({ workspaces: 2, snapshots: 2, tokens: 1, reviews: 1, ci: 10, bytes: usedBytes + 500 });
  const ws2Res = await workspaces.POST(post({ name: "Second", direction: "response" }));
  expect(ws2Res.status).toBe(201);

  // Trigger inline CI token and review link notifications (1/1 each)
  const ciRes = await token.POST(post({ scope: "read" }), { params: Promise.resolve({ workspaceId: wsId }) });
  expect(ciRes.status).toBe(200);
  const reviewRes = await token.POST(post({ scope: "review" }), { params: Promise.resolve({ workspaceId: wsId }) });
  expect(reviewRes.status).toBe(200);

  // Trigger inline admin adjust notification (8/10 = 80%)
  await adminAction({ action: "adjust", resource: "ci", delta: 8 });

  // Rejected third workspace must roll back without duplicating or adding phantom notices
  expect((await workspaces.POST(post({ name: "Blocked", direction: "response" }))).status).toBe(429);

  // Inspect DB directly — NO notifications { action: "sync" } called!
  const keys = (await db.notification.findMany({ where: { userId }, select: { key: true } })).map((n) => n.key);
  expect(keys.some((k) => /^limit:workspaces:.*:100$/.test(k))).toBe(true);
  expect(keys.some((k) => /^limit:snapshots:.*:100$/.test(k))).toBe(true);
  expect(keys.some((k) => /^limit:bytes:.*:(80|90|100)$/.test(k))).toBe(true);
  expect(keys.some((k) => /^limit:tokens:.*:100$/.test(k))).toBe(true);
  expect(keys.some((k) => /^limit:reviews:.*:100$/.test(k))).toBe(true);
  expect(keys.some((k) => /^limit:ci:.*:80$/.test(k))).toBe(true);
});

it("isolates private report issuance and rejects revoked links",async()=>{
 const reports=await import("@/app/api/v1/reports/route")
 const ctx=await workspace()
 const {workspaceId}=await ctx.params
 const w=await db.workspace.findUniqueOrThrow({where:{id:workspaceId}})
 const body={workspaceId,first:w.baselineSnapshotId,second:w.candidateSnapshotId,days:1}
 const issued=await reports.POST(post(body))
 expect(issued.status).toBe(200)
 const {token}=await issued.json()
 const expired=await (await reports.POST(post(body))).json()
 await db.accessGrant.update({where:{id:expired.token.split(".")[0]},data:{expiresAt:new Date(0)}})
 expect((await reports.GET(new Request(urlFor("reports"),{headers:{authorization:"Bearer "+expired.token}}))).status).toBe(404)
 const read=()=>reports.GET(new Request(urlFor("reports"),{headers:{authorization:"Bearer "+token}}))
 expect((await read()).status).toBe(200)
 session.id=await customer()
 expect((await reports.POST(post(body))).status).toBe(404)
 await db.accessGrant.update({where:{id:token.split(".")[0]},data:{revokedAt:new Date()}})
 expect((await read()).status).toBe(404)
})

it("serializes invitation acceptance and checks roles, removal and two-party transfer",async()=>{
 const team=await import("@/app/api/v1/team/route")
 const {workspaceId:id}=await (await workspace()).params
 const other=await customer(), outsider=await customer()
 const call=(command:object)=>team.POST(post({id,command}))
 const read=()=>call({action:"read",page:0})
 const invite=await call({action:"invite",role:"viewer",target:other})
 expect(invite.status).toBe(200)
 const accept={action:"accept",token:(await invite.json()).token,confirm:true}
 session.id=outsider
 expect((await read()).status).toBe(404)
 expect((await call(accept)).status).toBe(404)
 session.id=other
 const both=await Promise.all([call(accept),call(accept)])
 expect(both.map(r=>r.status).sort()).toEqual([200,404])
 const {baseline,candidate}=await (await read()).json()
 expect((await call({action:"approve",baseline,candidate})).status).toBe(404)
 expect((await call({action:"role",role:"admin",target:other})).status).toBe(404)
 session.id=userId
 expect((await call({action:"role",target:other,role:"editor"})).status).toBe(200)
 session.id=other
 expect((await call({action:"comment",pointer:"/a",body:"Check",baseline,candidate})).status).toBe(200)
 expect((await call({action:"approve",baseline,candidate})).status).toBe(200)
 expect((await call({action:"approve",baseline:randomUUID(),candidate})).status).toBe(409)
 session.id=userId
 const stale=await (await call({action:"transfer",target:other,confirm:true})).json()
 expect((await call({action:"remove",target:other})).status).toBe(200)
 session.id=other
 expect((await read()).status).toBe(404)
 expect((await call({...accept,token:stale.token})).status).toBe(404)
})
it("transfers only to a confirmed member and removes the previous owner's access",async()=>{
 const team=await import("@/app/api/v1/team/route")
 const {workspaceId:id}=await (await workspace()).params
 const other=await customer()
 const call=(command:object)=>team.POST(post({id,command}))
 const read=()=>call({action:"read",page:0})
 const accept={action:"accept",confirm:true}
 const another=await (await call({action:"invite",role:"admin",target:other})).json()
 session.id=other
 expect((await call({...accept,token:another.token})).status).toBe(200)
 session.id=userId
 const transfer=await (await call({action:"transfer",target:other,confirm:true})).json()
 session.id=other
 expect((await call({...accept,token:transfer.token})).status).toBe(200)
 expect((await(await read()).json()).mine).toBe("owner")
 session.id=userId
 expect((await read()).status).toBe(404)
})

it("rejects an expired invitation without granting review access", async () => {
  const team = await import("@/app/api/v1/team/route");
  const {workspaceId: id} = await (await workspace()).params;
  const target = await customer();
  const invite = await team.POST(post({id,command:{action:"invite",role:"editor",target}}));
  expect(invite.status).toBe(200);
  await db.reviewInvite.updateMany({where:{workspaceId:id},data:{expiresAt:new Date(0)}});
  session.id = target;
  const token = (await invite.json()).token;
  expect((await team.POST(post({id,command:{action:"accept",token,confirm:true}}))).status).toBe(404);
  expect(await db.reviewMember.count({where:{workspaceId:id}})).toBe(0);
});
