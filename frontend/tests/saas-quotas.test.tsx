import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { thresholds } from "@/lib/saas/notifications";
import { checkLimit, type Access } from "@/lib/saas/ledger";
import { Denied, problem, type Resource } from "@/lib/saas/policy";
import { Quotas } from "@/components/billing/dashboard";
import { UsageMetric } from "@/components/billing/workbench-usage";

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

afterEach(() => vi.unstubAllEnvs());

const METERED_RESOURCES: readonly Resource[] = [
  "comparisons",
  "daily",
  "ci",
  "apiRequests",
  "workspaces",
  "snapshots",
  "bytes",
  "tokens",
  "reviews",
];

function fakeAccess(limits: Partial<Access["limits"]>): Access {
  const now = new Date("2026-12-19T12:00:00Z");
  return {
    userId: "u-test",
    now,
    state: "active",
    plan: { id: "free", name: "Free" } as Access["plan"],
    subscription: { planId: "free", cycle: "monthly" } as Access["subscription"],
    features: { cloud: true, ci: true, promotion: true, reviews: true },
    limits: {
      comparisons: 100,
      daily: 10,
      apiRequests: 100,
      documentBytes: 1024,
      workspaces: 10,
      snapshots: 10,
      tokens: 10,
      ci: 100,
      reviews: 10,
      bytes: 1000,
      rpm: 30,
      burst: 12,
      ...limits,
    },
  };
}

describe("quota threshold notifications and deduplication", () => {
  it.each(METERED_RESOURCES)("emits exact 80/90/100 boundaries for %s with deterministic dedupe keys", (resource) => {
    const windowKey = "2026-12-01T00:00:00.000Z";
    expect(thresholds(resource, 79, 100, windowKey)).toEqual([]);
    expect(thresholds(resource, 80, 100, windowKey)).toMatchObject([
      { key: `limit:${resource}:${windowKey}:80`, kind: "Usage" },
    ]);
    expect(thresholds(resource, 89, 100, windowKey)).toMatchObject([
      { key: `limit:${resource}:${windowKey}:80`, kind: "Usage" },
    ]);
    expect(thresholds(resource, 90, 100, windowKey)).toMatchObject([
      { key: `limit:${resource}:${windowKey}:90`, kind: "Usage" },
    ]);
    expect(thresholds(resource, 99, 100, windowKey)).toMatchObject([
      { key: `limit:${resource}:${windowKey}:90`, kind: "Usage" },
    ]);
    expect(thresholds(resource, 100, 100, windowKey)).toMatchObject([
      { key: `limit:${resource}:${windowKey}:100`, kind: "Usage" },
    ]);
    expect(thresholds(resource, 105, 100, windowKey)).toMatchObject([
      { key: `limit:${resource}:${windowKey}:100`, kind: "Usage" },
    ]);
    expect(thresholds(resource, 500, "unlimited", windowKey)).toEqual([]);
    expect(thresholds(resource, 1, 0, windowKey)).toEqual([]);
  });
});

describe("quota enforcement semantics and headers", () => {
  it("records would_reject in observe mode and skips checks when off", async () => {
    const created: unknown[] = [];
    const tx = {
      usageEvent: { create: vi.fn(async (arg) => created.push(arg)) },
    } as never;

    vi.stubEnv("DRIFTMAP_QUOTAS", "observe");
    await checkLimit(tx, fakeAccess({ documentBytes: 100 }), "documentBytes", 250);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      data: { outcome: "would_reject", resource: "documentBytes", quantity: 0 },
    });

    vi.stubEnv("DRIFTMAP_QUOTAS", "off");
    await checkLimit(tx, fakeAccess({ comparisons: 1 }), "comparisons", 10);
    expect(created).toHaveLength(1);
  });

  it("returns HTTP 413 for documentBytes and HTTP 429 for other resources in enforce mode", async () => {
    vi.stubEnv("DRIFTMAP_QUOTAS", "enforce");
    const tx = { usageEvent: { create: vi.fn() } } as never;
    const reset = new Date("2026-12-19T12:01:00Z");

    await expect(checkLimit(tx, fakeAccess({ documentBytes: 100 }), "documentBytes", 101)).rejects.toMatchObject({
      status: 413,
      code: "documentBytes",
      limit: 100,
    });

    await expect(checkLimit(tx, fakeAccess({ comparisons: 10 }), "comparisons", 11, reset)).rejects.toMatchObject({
      status: 429,
      code: "comparisons",
      retry: 60,
      limit: 10,
    });
  });

  it("emits Retry-After and RateLimit-* headers on Denied and fails closed with 503", async () => {
    const deniedResp = problem(new Denied("Too many requests.", 429, "rate", 17, 30));
    expect(deniedResp.status).toBe(429);
    expect(deniedResp.headers.get("Retry-After")).toBe("17");
    expect(deniedResp.headers.get("RateLimit-Reset")).toBe("17");
    expect(deniedResp.headers.get("RateLimit-Limit")).toBe("30");
    expect(deniedResp.headers.get("RateLimit-Remaining")).toBe("0");
    expect(await deniedResp.json()).toEqual({ error: "Too many requests.", code: "rate" });

    const unavailable = problem(new Error("db down"));
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toMatchObject({ code: "unavailable" });

    const tooLarge = problem(new Denied("Maximum document bytes limit reached.", 413, "documentBytes", undefined, 100));
    expect(tooLarge.status).toBe(413);
    expect(await tooLarge.json()).toEqual({ error: "Maximum document bytes limit reached.", code: "documentBytes" });
  });

  it("handles HTTP 413 and 429 cleanly across the CLI hosted loader and JS SDK", async () => {
    const { loadHostedBaseline } = await import("@/bin/driftmap");
    const { Workspace, DriftError } = await import("@/lib/developer/sdk");
    const url = "https://driftmap.in/api/v1/workspaces/6f9619ff-8b86-4d3a-a5a5-6d2a7e5b6c10/baseline";

    const cli413 = await loadHostedBaseline(url, async () => new Response(JSON.stringify({ error: "Too large", code: "documentBytes" }), { status: 413 }), "tok");
    expect(cli413).toEqual({ error: expect.stringContaining("413") });

    const cli429 = await loadHostedBaseline(url, async () => new Response(JSON.stringify({ error: "Limit", code: "limit" }), { status: 429 }), "tok");
    expect(cli429).toEqual({ error: expect.stringContaining("429") });

    const ws = new Workspace("6f9619ff-8b86-4d3a-a5a5-6d2a7e5b6c10", {
      fetch: async () => new Response(JSON.stringify({ error: "Document too large", code: "documentBytes" }), { status: 413, headers: { "content-type": "application/json" } }),
    });
    await expect(ws.promote("tok", JSON.stringify({ id: 1 }))).rejects.toMatchObject({
      name: DriftError.name,
      status: 413,
      serverCode: "documentBytes",
    });
  });
});

describe("billing and workbench quota UX", () => {
  it("renders contextual upgrade prompts and 80/90/100% warning levels", () => {
    const access = fakeAccess({});
    const html = renderToStaticMarkup(
      <Quotas
        data={{
          entitlements: { limits: access.limits, features: access.features, observing: false },
          usage: {
            period: { start: access.now, end: new Date("2027-01-01T00:00:00Z") },
            day: { start: access.now, end: new Date("2026-12-20T00:00:00Z") },
            used: {
              comparisons: 80,
              daily: 0,
              apiRequests: 0,
              documentBytes: 0,
              workspaces: 10,
              snapshots: 9,
              tokens: 0,
              ci: 0,
              reviews: 0,
              bytes: 100,
              rpm: 0,
              burst: 0,
            },
            remaining: {
              comparisons: 20,
              daily: 10,
              apiRequests: 100,
              documentBytes: 1024,
              workspaces: 0,
              snapshots: 1,
              tokens: 10,
              ci: 100,
              reviews: 10,
              bytes: 900,
              rpm: 30,
              burst: 12,
            },
            grants: [],
            workspaces: [],
            api: 0,
          } as never,
        }}
      />,
    );
    expect(html).toContain('data-quota-level="warning"');
    expect(html).toContain('data-quota-level="critical"');
    expect(html).toContain('data-quota-level="limit"');
    expect(html).toContain("Upgrade →");
    expect(html).toContain("Oversized documents return HTTP 413.");

    const meterBar = renderToStaticMarkup(
      <UsageMetric
        label="Workspaces"
        resource="workspaces"
        data={{
          plan: "Free",
          status: "active",
          limits: access.limits,
          used: { comparisons: 0, daily: 0, workspaces: 10, bytes: 0 },
          remaining: { comparisons: 100, daily: 10, workspaces: 0, bytes: 1000 },
          monthlyReset: "2027-01-01T00:00:00.000Z",
          dailyReset: "2026-12-20T00:00:00.000Z",
          recording: true,
          quotas: "enforce",
        }}
      />,
    );
    expect(meterBar).toContain('data-level="limit"');
    expect(meterBar).toContain("Limit reached");
  });
});
