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
  const result = await billing.POST(post({ confirm: true }), { params: Promise.resolve({ section: "cancel" }) });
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
  expect(await db.usageEvent.count({ where: { userId, outcome: "would_reject", resource: "comparisons" } })).toBe(
    1,
  );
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
    (await billing.POST(post({ grantId: grant.id }), { params: Promise.resolve({ section: "revoke" }) })).status,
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
    inTransaction(tx => administer(tx, owner, adminCommand.parse({
      action: "plan", id, name: "Catalog test", currency: "USD", monthlyPaise: 1234, annualPaise: 11234,
      available, selfServe, features: p.features, limits: { ...p.limits as object, workspaces: 42 },
      confirm: true, reason: "Catalog regression",
    })));
  try {
    await configure(true, true);
    expect((await catalog(db)).find(x => x.id === id)).toMatchObject({
      currency: "USD", monthlyPaise: 1234, annualPaise: 11234, limits: { workspaces: 42 },
    });
    await configure(true, false);
    expect((await catalog(db)).some(x => x.id === id)).toBe(false);
    await configure(false, true);
    expect((await catalog(db)).some(x => x.id === id)).toBe(false);
  } finally {
    await db.plan.deleteMany({ where: { id } });
  }
});

it("accepts a quote request without changing the subscription or granting access", async () => {
  expect((await catalog(db)).map(p => p.id)).toEqual(expect.arrayContaining(["free","pro","team","enterprise"]));
  const section = { params: Promise.resolve({ section: "request" }) };
  expect((await billing.POST(post({ plan: "enterprise", cycle: "annual" }), section)).status).toBe(202);
  expect((await billing.POST(post({ plan: "enterprise", currency: "USD", cycle: "annual" }), section)).status).toBe(400);
  expect((await db.subscription.findUniqueOrThrow({ where: { userId } })).planId).toBe("free");
});

it("reports only the caller's usage, remaining allowance and resets without credentials", async () => {
  await override({ comparisons: 6, workspaces: 8 });
  await run();
  await run();
  const meter = async () => (await billing.GET(new Request(urlFor("meter")), {
    params: Promise.resolve({ section: "meter" }),
  })).json();
  const data = await meter();
  expect(data).toMatchObject({ plan: "Free", used: { comparisons: 2 }, remaining: { comparisons: 4, workspaces: 8 } });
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
  await run();
  const response = await run();
  expect(response.status).toBe(429);
  expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(await used()).toBe(1);
  expect((await metered(owner, "compare", {}, async () => Response.json({}))).status).toBe(200);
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
  expect((await diff.POST(post(payload))).status).toBe(429);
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
  expect(rows.map((r) => r.resource)).toEqual(expect.arrayContaining(["daily", "apiRequests", "burst", "rpm"]));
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
              price: { currency: "inr", unit_amount: price, recurring: { interval: "month", interval_count: 1 } },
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
    const subscription = await inTransaction(tx=>tx.subscription.findUniqueOrThrow({where:{userId}}));
    const [stored] = await inTransaction(tx=>tx.$queryRaw<{seconds:number}[]>`SELECT extract(epoch FROM "endsAt")::integer as seconds FROM "Subscription" WHERE "userId"=${userId}`);
    expect(stored.seconds).toBe(end);
    expect(subscription.status).toBe(next);
    expect(subscription.endsAt?.getTime()).toBe(end * 1000);
  }
  expect((await inTransaction((tx) => entitlement(tx, userId))).plan.id).toBe("free");
});
