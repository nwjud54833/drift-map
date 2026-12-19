import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

import type { Monitor } from "@/generated/prisma/client";
import { parseOpenApiText } from "@/lib/contract/openapi";
import { encryptSecret, loadSecretKeyring } from "@/lib/outbound/crypto";
import { SafeFetchError } from "@/lib/outbound/safe-fetch";
import { formatChannelBody, sendAlertToChannel } from "@/lib/monitoring/deliveries";
import { PLAN_MONITOR_LIMITS } from "@/lib/monitoring/limits";
import { executeMonitorProbe } from "@/lib/monitoring/runner";
import { MonitorsClient } from "@/components/monitoring/monitors-client";
import { LatencySparkline } from "@/components/monitoring/latency-sparkline";
import { POST as postMonitorRun } from "@/app/api/v1/monitors/[monitorId]/run/route";
import { POST as postChannelTest } from "@/app/api/v1/alert-channels/[channelId]/test/route";
import { POST as postMonitors } from "@/app/api/v1/monitors/route";
import { POST as postChannels } from "@/app/api/v1/alert-channels/route";
import { PATCH as patchIncident } from "@/app/api/v1/incidents/[incidentId]/route";

vi.mock("@/auth", () => ({
  auth: async () => ({ user: { id: "user_1" } }),
}));

const BASELINE_SPEC = JSON.stringify({
  openapi: "3.0.3",
  info: { title: "Orders", version: "1.0.0" },
  paths: {
    "/orders": {
      get: {
        responses: {
          "200": {
            description: "ok",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["id", "total"],
                  properties: { id: { type: "string" }, total: { type: "number" } },
                },
              },
            },
          },
        },
      },
    },
  },
});

const BREAKING_SPEC = JSON.stringify({
  openapi: "3.0.3",
  info: { title: "Orders", version: "2.0.0" },
  paths: {
    "/orders": {
      get: {
        responses: {
          "200": {
            description: "ok",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["id"],
                  properties: { id: { type: "string" } },
                },
              },
            },
          },
        },
      },
    },
  },
});

function makeMonitor(overrides: Partial<Monitor> = {}): Monitor {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    userId: "user_1",
    workspaceId: "22222222-2222-4222-8222-222222222222",
    name: "Orders API",
    targetUrl: "https://api.example.com/openapi.json",
    healthUrl: null,
    direction: "response",
    intervalMinutes: 60,
    timeoutMs: 8000,
    expectedStatus: [200],
    latencyThresholdMs: 500,
    cooldownMinutes: 30,
    failureThreshold: 2,
    enabled: true,
    status: "healthy",
    encryptedAuthHeader: null,
    authHeaderHint: null,
    etag: '"v1"',
    lastModified: null,
    lastContractHash: null,
    lastBaselineSnapshotId: null,
    lastBreakingCount: 0,
    consecutiveFailures: 0,
    lastStatusCode: 200,
    lastLatencyMs: 120,
    lastErrorCode: null,
    lastRunAt: new Date("2026-12-19T00:00:00Z"),
    nextRunAt: new Date("2026-12-19T01:00:00Z"),
    leaseOwner: null,
    leaseUntil: null,
    leaseVersion: BigInt(1),
    createdAt: new Date("2026-12-19T00:00:00Z"),
    updatedAt: new Date("2026-12-19T00:00:00Z"),
    ...overrides,
  };
}

describe("monitoring probe & comparison engine", () => {
  const baseline = parseOpenApiText(BASELINE_SPEC);

  it("handles 304 Not Modified without re-parsing contract", async () => {
    const res = await executeMonitorProbe(makeMonitor({ lastContractHash: "abc" }), baseline, {
      bypassEnvGate: true,
      fetchFn: async () => ({
        status: 304,
        finalUrl: "https://api.example.com/openapi.json",
        headers: { etag: '"v1"' },
        body: "",
        bytes: 0,
        latencyMs: 95,
        redirects: 0,
      }),
    });
    expect(res.outcome).toBe("not_modified");
    expect(res.incidentKind).toBe("healthy");
  });

  it("keeps open breaking_drift active on HTTP 304 and invalidates ETag when baseline changes", async () => {
    const stillBroken = await executeMonitorProbe(
      makeMonitor({ lastContractHash: "bad", lastBaselineSnapshotId: "base-1", lastBreakingCount: 2 }),
      baseline,
      {
        bypassEnvGate: true,
        baselineSnapshotId: "base-1",
        fetchFn: async () => ({
          status: 304,
          finalUrl: "https://api.example.com/openapi.json",
          headers: { etag: '"bad"' },
          body: "",
          bytes: 0,
          latencyMs: 90,
          redirects: 0,
        }),
      },
    );
    expect(stillBroken.incidentKind).toBe("breaking_drift");
    expect(stillBroken.breaking).toBe(2);
    expect(stillBroken.nextStatus).toBe("failing");

    let sentHeaders: Record<string, string> = {};
    const invalidated = await executeMonitorProbe(
      makeMonitor({ etag: '"old-etag"', lastContractHash: "same-hash", lastBaselineSnapshotId: "base-1" }),
      baseline,
      {
        bypassEnvGate: true,
        baselineSnapshotId: "base-2",
        fetchFn: async (_url, opts) => {
          sentHeaders = opts?.headers ?? {};
          return {
            status: 200,
            finalUrl: "https://api.example.com/openapi.json",
            headers: { etag: '"new-etag"' },
            body: BASELINE_SPEC,
            bytes: BASELINE_SPEC.length,
            latencyMs: 110,
            redirects: 0,
          };
        },
      },
    );
    expect(sentHeaders["if-none-match"]).toBeUndefined();
    expect(invalidated.outcome).toBe("ok");
    expect(invalidated.baselineSnapshotId).toBe("base-2");
  });

  it("probes optional healthUrl before fetching OpenAPI and strips auth cross-origin", async () => {
    const prevKey = process.env.DRIFTMAP_SECRETS_KEY;
    process.env.DRIFTMAP_SECRETS_KEY = "02".repeat(32);
    const ring = loadSecretKeyring(process.env);
    try {
      const seen: Array<{ url: string; auth?: string }> = [];
      const mon = makeMonitor({
        healthUrl: "https://status.other-origin.example/health",
        encryptedAuthHeader: encryptSecret("Bearer secret-token", "monitor:user_1:11111111-1111-4111-8111-111111111111:auth", ring),
      });
      await executeMonitorProbe(mon, baseline, {
        bypassEnvGate: true,
        fetchFn: async (url, opts) => {
          seen.push({ url, auth: opts?.headers?.authorization });
          return {
            status: 200,
            finalUrl: url,
            headers: {},
            body: BASELINE_SPEC,
            bytes: BASELINE_SPEC.length,
            latencyMs: 60,
            redirects: 0,
          };
        },
      });
      expect(seen).toHaveLength(2);
      expect(seen[0].url).toBe("https://status.other-origin.example/health");
      expect(seen[0].auth).toBeUndefined();
      expect(seen[1].auth).toBe("Bearer secret-token");
    } finally {
      if (prevKey === undefined) delete process.env.DRIFTMAP_SECRETS_KEY;
      else process.env.DRIFTMAP_SECRETS_KEY = prevKey;
    }
  });

  it("detects breaking contract drift via existing DriftMap engine", async () => {
    const res = await executeMonitorProbe(makeMonitor(), baseline, {
      bypassEnvGate: true,
      fetchFn: async () => ({
        status: 200,
        finalUrl: "https://api.example.com/openapi.json",
        headers: {},
        body: BREAKING_SPEC,
        bytes: BREAKING_SPEC.length,
        latencyMs: 140,
        redirects: 0,
      }),
    });
    expect(res.outcome).toBe("drift");
    expect(res.breaking).toBeGreaterThan(0);
    expect(res.incidentKind).toBe("breaking_drift");
    expect(res.nextStatus).toBe("failing");
  });

  it("flags latency threshold breaches, unexpected status codes, and SSRF blocks", async () => {
    const slow = await executeMonitorProbe(makeMonitor({ latencyThresholdMs: 100 }), baseline, {
      bypassEnvGate: true,
      fetchFn: async () => ({
        status: 304,
        finalUrl: "https://api.example.com/openapi.json",
        headers: {},
        body: "",
        bytes: 0,
        latencyMs: 250,
        redirects: 0,
      }),
    });
    expect(slow.outcome).toBe("latency_alert");
    expect(slow.incidentKind).toBe("latency");

    const badStatus = await executeMonitorProbe(makeMonitor(), baseline, {
      bypassEnvGate: true,
      fetchFn: async () => ({
        status: 503,
        finalUrl: "https://api.example.com/openapi.json",
        headers: {},
        body: "unavailable",
        bytes: 11,
        latencyMs: 80,
        redirects: 0,
      }),
    });
    expect(badStatus.outcome).toBe("http_error");
    expect(badStatus.incidentKind).toBe("downtime");

    const ssrf = await executeMonitorProbe(makeMonitor(), baseline, {
      bypassEnvGate: true,
      fetchFn: async () => {
        throw new SafeFetchError("ssrf_blocked", "blocked");
      },
    });
    expect(ssrf.outcome).toBe("ssrf_blocked");
    expect(ssrf.errorCode).toBe("ssrf_blocked");
  });

  it("enforces approved monitoring plan allowances", () => {
    expect(PLAN_MONITOR_LIMITS.free).toEqual({
      maxMonitors: 1,
      minIntervalMinutes: 60,
      monthlyChecks: 750,
      maxChannels: 1,
      retentionDays: 14,
    });
    expect(PLAN_MONITOR_LIMITS.pro).toEqual({
      maxMonitors: 10,
      minIntervalMinutes: 15,
      monthlyChecks: 15_000,
      maxChannels: 5,
      retentionDays: 30,
    });
    expect(PLAN_MONITOR_LIMITS.team).toEqual({
      maxMonitors: 50,
      minIntervalMinutes: 15,
      monthlyChecks: 50_000,
      maxChannels: 20,
      retentionDays: 90,
    });
  });
});

describe("alert channel formatting, signing & retries", () => {
  it("sanitizes mentions/control chars across Slack, Discord, and generic payloads", () => {
    const slack = JSON.parse(
      formatChannelBody("slack", "downtime", "bad\n@channel <script>", "Orders", { httpStatus: 503 }, "d1", "2026-12-19T00:00:00Z"),
    );
    expect(slack.text).not.toContain("@channel");
    expect(slack.text).not.toContain("<script>");
    const discord = JSON.parse(
      formatChannelBody("discord", "breaking_drift", "Removed field", "Orders", { breaking: 1 }, "d2", "2026-12-19T00:00:00Z"),
    );
    expect(discord.allowed_mentions).toEqual({ parse: [] });
    expect(discord.embeds[0].title).toContain("Orders");
  });

  it("retries 503 and signs generic webhooks with HMAC-SHA256 + idempotency headers", async () => {
    const prevKey = process.env.DRIFTMAP_SECRETS_KEY;
    const key = "01".repeat(32);
    process.env.DRIFTMAP_SECRETS_KEY = key;
    const ring = loadSecretKeyring(process.env);
    try {
      const channel = {
        id: "ch1",
        userId: "u1",
        kind: "webhook" as const,
        encryptedUrl: encryptSecret("https://hooks.example.com/in", "channel:u1:ch1:url", ring),
        encryptedSecret: encryptSecret("dmwh_test_secret_123456", "channel:u1:ch1:secret", ring),
      };
      const fetchMock = vi.fn(async (_url: string, opts?: { headers?: Record<string, string> }) => {
        expect(opts?.headers?.["x-driftmap-signature-256"]).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
        expect(opts?.headers?.["idempotency-key"]).toBe("idem-1");
        return { status: 503, finalUrl: "", headers: {}, body: "", bytes: 0, latencyMs: 50, redirects: 0 };
      });
      const retry = await sendAlertToChannel(
        channel,
        { id: "del-1", idempotencyKey: "idem-1", event: "downtime", attempts: 0, payload: { monitorName: "Orders", summary: "Down" } },
        { fetchFn: fetchMock as never, now: new Date("2026-12-19T00:00:00Z"), bypassEnvGate: true },
      );
      expect(retry.state).toBe("pending");
      expect(retry.nextRetryAt).not.toBeNull();

      const terminal = await sendAlertToChannel(
        channel,
        { id: "del-2", idempotencyKey: "idem-1", event: "downtime", attempts: 0, payload: { monitorName: "Orders", summary: "Down" } },
        {
          fetchFn: async () => ({ status: 400, finalUrl: "", headers: {}, body: "", bytes: 0, latencyMs: 25, redirects: 0 }),
          now: new Date("2026-12-19T00:00:00Z"),
          bypassEnvGate: true,
        },
      );
      expect(terminal.state).toBe("failed");
      expect(terminal.nextRetryAt).toBeNull();

      // Centralized disable switch must block execution & test alerts with zero outbound I/O.
      const prevEnabled = process.env.DRIFTMAP_MONITORS_ENABLED;
      process.env.DRIFTMAP_MONITORS_ENABLED = "off";
      try {
        const neverCalled = vi.fn();
        const blockedAlert = await sendAlertToChannel(
          channel,
          { id: "del-3", idempotencyKey: "idem-off", event: "test", attempts: 0, payload: { monitorName: "Orders", summary: "Test" } },
          { fetchFn: neverCalled as never },
        );
        expect(blockedAlert.errorCode).toBe("monitoring_disabled");
        expect(blockedAlert.state).toBe("failed");
        expect(neverCalled).not.toHaveBeenCalled();

        const blockedProbe = await executeMonitorProbe(makeMonitor(), parseOpenApiText(BASELINE_SPEC), {
          fetchFn: neverCalled as never,
        });
        expect(blockedProbe.errorCode).toBe("monitoring_disabled");
        expect(neverCalled).not.toHaveBeenCalled();
      } finally {
        if (prevEnabled === undefined) delete process.env.DRIFTMAP_MONITORS_ENABLED;
        else process.env.DRIFTMAP_MONITORS_ENABLED = prevEnabled;
      }
    } finally {
      if (prevKey === undefined) delete process.env.DRIFTMAP_SECRETS_KEY;
      else process.env.DRIFTMAP_SECRETS_KEY = prevKey;
    }
  });
});

describe("monitoring dashboard SSR rendering", () => {
  it("renders disabled banner, KPI cards, sparkline, and monitor rows cleanly", () => {
    const html = renderToStaticMarkup(
      <MonitorsClient
        initialData={{
          planId: "pro",
          quotaMode: "observe",
          monitorsEnabled: false,
          limits: PLAN_MONITOR_LIMITS.pro,
          usage: { activeMonitors: 1, channels: 1, monthlyChecks: 120, periodEnd: "2027-01-01T00:00:00.000Z" },
          counts: { total: 1, active: 1, healthy: 1, degraded: 0, failing: 0, paused: 0, openIncidents: 0 },
          metrics: { availability24h: 99.8, p50LatencyMs: 110, p95LatencyMs: 220, runs24h: 24 },
          monitors: [
            {
              id: "m1",
              workspaceId: "w1",
              workspaceName: "Orders WS",
              name: "Orders OpenAPI",
              targetUrl: "https://api.example.com/openapi.json",
              direction: "response",
              intervalMinutes: 15,
              timeoutMs: 8000,
              expectedStatus: [200],
              latencyThresholdMs: 500,
              enabled: true,
              status: "healthy",
              hasAuthHeader: true,
              authHeaderHint: "Bearer ••••1234",
              lastStatusCode: 200,
              lastLatencyMs: 120,
              lastErrorCode: null,
              consecutiveFailures: 0,
              lastRunAt: "2026-12-19T00:00:00.000Z",
              nextRunAt: "2026-12-19T00:15:00.000Z",
              latencySeries: [90, 110, 120, 105],
            },
          ],
          workspaces: [{ id: "w1", name: "Orders WS", direction: "response", baselineSnapshotId: "s1" }],
          incidents: [],
          channels: [{ id: "c1", kind: "slack", name: "On-call", urlHint: "hooks.slack.com/…abc", events: ["downtime"], enabled: true, createdAt: "2026-12-19T00:00:00.000Z" }],
          deliveries: [],
        }}
      />,
    );
    expect(html).toContain("API Monitors &amp; Alerts");
    expect(html).toContain("DRIFTMAP_MONITORS_ENABLED");
    expect(html).toContain("Orders OpenAPI");
    expect(html).toContain("99.8%");
    expect(html).toContain("Bearer ••••1234");
    expect(html).toContain("At-least-once webhook delivery");

    const spark = renderToStaticMarkup(<LatencySparkline values={[100, 150, 200]} thresholdMs={500} />);
    expect(spark).toContain("<polyline");
  });

  it("blocks manual runs, test alerts, monitor/channel creation, and incident mutations when disabled", async () => {
    const prev = process.env.DRIFTMAP_MONITORS_ENABLED;
    process.env.DRIFTMAP_MONITORS_ENABLED = "off";
    const ctxMon = { params: Promise.resolve({ monitorId: "11111111-1111-4111-8111-111111111111" }) };
    const ctxCh = { params: Promise.resolve({ channelId: "22222222-2222-4222-8222-222222222222" }) };
    const ctxInc = { params: Promise.resolve({ incidentId: "33333333-3333-4333-8333-333333333333" }) };
    try {
      const req = (url: string, method: string, body?: object) =>
        new Request(url, {
          method,
          headers: body ? { "content-type": "application/json", origin: "https://driftmap.in" } : { origin: "https://driftmap.in" },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });

      for (const res of [
        await postMonitorRun(req("https://driftmap.in/api/v1/monitors/11111111-1111-4111-8111-111111111111/run", "POST"), ctxMon),
        await postChannelTest(req("https://driftmap.in/api/v1/alert-channels/22222222-2222-4222-8222-222222222222/test", "POST"), ctxCh),
        await postMonitors(
          req("https://driftmap.in/api/v1/monitors", "POST", {
            name: "X",
            workspaceId: "44444444-4444-4444-8444-444444444444",
            targetUrl: "https://api.example.com/openapi.json",
          }),
        ),
        await postChannels(
          req("https://driftmap.in/api/v1/alert-channels", "POST", {
            kind: "webhook",
            name: "X",
            url: "https://hooks.example.com/x",
          }),
        ),
        await patchIncident(
          req("https://driftmap.in/api/v1/incidents/33333333-3333-4333-8333-333333333333", "PATCH", { action: "acknowledge" }),
          ctxInc,
        ),
      ]) {
        expect(res.status).toBe(503);
        const body = (await res.json()) as { code?: string };
        expect(body.code).toBe("monitoring_disabled");
      }
    } finally {
      if (prev === undefined) delete process.env.DRIFTMAP_MONITORS_ENABLED;
      else process.env.DRIFTMAP_MONITORS_ENABLED = prev;
    }
  });
});
