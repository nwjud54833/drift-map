import { describe, expect, it, vi, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import type { Subscription } from "@/generated/prisma/client";
import { dashboardEnabled, manualEnabled, quotaMode, livePaymentsEnabled } from "@/lib/saas/rollout";
import { accessState, utcDay, limitsSchema, monthBoundary, windowFor } from "@/lib/saas/policy";
import { verifySignature, testBillingEnabled } from "@/lib/saas/billing";
import { adminCommand, permitted } from "@/lib/saas/admin";
import { loadHostedBaseline } from "@/bin/driftmap";
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

afterEach(() => vi.unstubAllEnvs());
describe("subscription policies", () => {
  it("defaults to observation and keeps hard enforcement and payments opt-in", () => {
    vi.stubEnv("DRIFTMAP_QUOTAS", undefined);
    vi.stubEnv("DRIFTMAP_USAGE_RECORDING", undefined);
    expect(quotaMode()).toBe("observe");
    vi.stubEnv("DRIFTMAP_QUOTAS", "unknown");
    expect(quotaMode()).toBe("observe");
    vi.stubEnv("DRIFTMAP_BILLING", "live");
    expect(testBillingEnabled()).toBe(false);
    expect(livePaymentsEnabled).toBe(false);
    vi.stubEnv("DRIFTMAP_QUOTAS", "enforce");
    vi.stubEnv("DRIFTMAP_USAGE_RECORDING", "off");
    expect(quotaMode()).toBe("off");
    vi.stubEnv("DRIFTMAP_BILLING_DASHBOARD", "off");
    vi.stubEnv("DRIFTMAP_MANUAL_SUBSCRIPTIONS", "off");
    expect(dashboardEnabled() || manualEnabled()).toBe(false);
  });
  it("uses midnight UTC for daily resets", () => {
    const last = utcDay(new Date("2026-12-31T23:59:59.999Z"));
    expect(last.end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(utcDay(last.end).start).toEqual(last.end);
  });
  it("only accepts an explicit unlimited sentinel, keeping zero distinct", () => {
    const partial = limitsSchema.partial();
    expect(partial.parse({ daily: 0, apiRequests: "unlimited" })).toEqual({ daily: 0, apiRequests: "unlimited" });
    for (const daily of ["", null, 0.5, "Infinity", -1, Number.MAX_SAFE_INTEGER])
      expect(partial.safeParse({ daily }).success).toBe(false);
  });
  const now = new Date("2026-12-15T11:22:33Z"),
    future = new Date(+now + 1000);
  it.each([
    ["active", null, null, "active"],
    ["active", now, null, "expired"],
    ["trialing", null, null, "expired"],
    ["trialing", future, null, "trialing"],
    ["past_due", now, future, "past_due"],
    ["past_due", now, now, "expired"],
    ["canceled", future, null, "canceled"],
    ["suspended", future, null, "suspended"],
  ] as const)("resolves %s at the exact boundary", (status, endsAt, graceUntil, state) => {
    expect(accessState({ status, endsAt, graceUntil } as Subscription, now)).toBe(state);
  });
  it("clamps leap years without losing the original anchor", () => {
    const anchor = new Date("2024-01-31T13:00Z");
    expect(monthBoundary(anchor, 1)).toEqual(new Date("2024-02-29T13:00Z"));
    expect(windowFor(new Date("2024-03-30T13:00Z"), anchor).end).toEqual(new Date("2024-03-31T13:00Z"));
  });
  it("Free rolls over on the first in UTC", () => {
    expect(windowFor(now).end).toEqual(new Date("2027-01-01T00:00:00Z"));
  });
  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN])("rejects invalid limits %s", (v) => {
    expect(limitsSchema.partial().safeParse({ bytes: v }).success).toBe(false);
  });
  it("requires confirmation, reason and no privilege mutation fields", () => {
    const input = {
      action: "adjust",
      resource: "ci",
      userId: "abc",
      delta: 1,
      reason: "manual correction",
      confirm: true,
    };
    expect(adminCommand.safeParse(input).success).toBe(true);
    for (const extra of [{ confirm: false }, { role: "owner" }, { reason: "" }, { delta: 0 }]) {
      expect(adminCommand.safeParse({ ...input, ...extra }).success).toBe(false);
    }
  });
  it("limits billing operators and analysts", () => {
    expect(permitted("billing", "plan")).toBe(false);
    expect(permitted("analyst", "adjust")).toBe(false);
    expect(permitted("billing", "reconcile")).toBe(true);
  });
});
describe("payment boundary", () => {
  it("checks the original bytes and rejects stale signatures", () => {
    const body = '{"event":"test"}',
      secret = "unit-only";
    const mac = createHmac("sha256", secret)
      .update("1800000000." + body)
      .digest("hex");
    const header = "t=1800000000,v1=" + mac;
    const now = 1800000000000;
    expect(verifySignature(body, header, secret, now)).toBe(true);
    expect(verifySignature(body + " ", header, secret, now)).toBe(false);
    expect(verifySignature(body, header, secret, now + 301000)).toBe(false);
    expect(verifySignature(body, header, secret, now - 301000)).toBe(false);
    expect(verifySignature(body, "t=1800000000,v1=bad", secret, now)).toBe(false);
  });
  it("requires a disposable loopback database even for test checkout", () => {
    vi.stubEnv("DRIFTMAP_BILLING", "stripe_test");
    vi.stubEnv("STRIPE_TEST_SECRET_KEY", "sk_test_unit");
    vi.stubEnv("STRIPE_TEST_WEBHOOK_SECRET", "whsec_unit");
    vi.stubEnv("DATABASE_URL", "postgres://example.invalid/driftmap_test?schema=driftmap_test");
    expect(testBillingEnabled()).toBe(false);
    vi.stubEnv("DATABASE_URL", "postgres://127.0.0.1/driftmap_test?schema=driftmap_test");
    expect(testBillingEnabled()).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    expect(testBillingEnabled()).toBe(false);
  });
  it("will not operate with live credentials", () => {
    vi.stubEnv("DATABASE_URL", "postgres://127.0.0.1/driftmap_test?schema=driftmap_test");
    vi.stubEnv("DRIFTMAP_BILLING", "stripe_test");
    vi.stubEnv("STRIPE_TEST_SECRET_KEY", "sk_live_invalid");
    vi.stubEnv("STRIPE_TEST_WEBHOOK_SECRET", "whsec_unit");
    expect(testBillingEnabled()).toBe(false);
  });
  it("reports exhausted hosted quota to the CLI", async () => {
    const result = await loadHostedBaseline(
      "https://driftmap.in/api/v1/workspaces/6f9619ff-8b86-4d3a-a5a5-6d2a7e5b6c10/baseline",
      async () => new Response(null, { status: 429 }),
      "sample",
    );
    expect(result).toEqual({ error: expect.stringContaining("429") });
  });
});
