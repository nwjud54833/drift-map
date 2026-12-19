"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { LatencySparkline } from "./latency-sparkline";

type MonitorItem = {
  id: string;
  workspaceId: string;
  workspaceName: string | null;
  name: string;
  targetUrl: string;
  direction: string;
  intervalMinutes: number;
  timeoutMs: number;
  expectedStatus: number[];
  latencyThresholdMs: number;
  enabled: boolean;
  status: "healthy" | "degraded" | "failing" | "paused";
  hasAuthHeader: boolean;
  authHeaderHint: string | null;
  lastStatusCode: number | null;
  lastLatencyMs: number | null;
  lastErrorCode: string | null;
  consecutiveFailures: number;
  lastRunAt: string | null;
  nextRunAt: string;
  latencySeries: number[];
};

type Overview = {
  planId: string;
  quotaMode: string;
  monitorsEnabled: boolean;
  limits: {
    maxMonitors: number;
    minIntervalMinutes: number;
    monthlyChecks: number;
    maxChannels: number;
    retentionDays: number;
  };
  usage: {
    activeMonitors: number;
    channels: number;
    monthlyChecks: number;
    periodEnd: string;
  };
  counts: {
    total: number;
    active: number;
    healthy: number;
    degraded: number;
    failing: number;
    paused: number;
    openIncidents: number;
  };
  metrics: {
    availability24h: number | null;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    runs24h: number;
  };
  monitors: MonitorItem[];
  workspaces: Array<{ id: string; name: string; direction: string; baselineSnapshotId: string | null }>;
  incidents: Array<{
    id: string;
    monitorId: string;
    monitorName: string;
    kind: string;
    severity: string;
    state: "open" | "acknowledged" | "resolved";
    summary: string;
    openedAt: string;
    lastSeenAt: string;
    acknowledgedAt: string | null;
    resolvedAt: string | null;
  }>;
  channels: Array<{
    id: string;
    kind: "slack" | "discord" | "webhook";
    name: string;
    urlHint: string;
    events: string[];
    enabled: boolean;
    createdAt: string;
  }>;
  deliveries: Array<{
    id: string;
    event: string;
    state: string;
    attempts: number;
    httpStatus: number | null;
    latencyMs: number | null;
    errorCode: string | null;
    channelName: string;
    channelKind: string;
    createdAt: string;
    sentAt: string | null;
  }>;
};

type MonitorDetail = {
  monitor: MonitorItem;
  metrics: { availability: number | null; p50LatencyMs: number | null; p95LatencyMs: number | null; totalRuns: number };
  runs: Array<{
    id: string;
    outcome: string;
    httpStatus: number | null;
    latencyMs: number | null;
    breaking: number;
    warning: number;
    safe: number;
    errorCode: string | null;
    manual: boolean;
    startedAt: string;
  }>;
};

const statusBadge: Record<string, string> = {
  healthy: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  degraded: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  failing: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  paused: "border-zinc-700 bg-zinc-800/70 text-zinc-300",
};

function formatUtc(iso: string | null) {
  if (!iso) return "Never";
  return iso.slice(0, 16).replace("T", " ") + " UTC";
}

export function MonitorsClient({ initialData }: { initialData?: Overview | null }) {
  const [data, setData] = useState<Overview | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"monitors" | "incidents" | "channels" | "deliveries">("monitors");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showChannelForm, setShowChannelForm] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [detail, setDetail] = useState<MonitorDetail | null>(null);

  // Create monitor form state
  const [mName, setMName] = useState("");
  const [mWorkspace, setMWorkspace] = useState("");
  const [mUrl, setMUrl] = useState("");
  const [mDirection, setMDirection] = useState<"response" | "request" | "event">("response");
  const [mInterval, setMInterval] = useState("60");
  const [mLatency, setMLatency] = useState("3000");
  const [mAuth, setMAuth] = useState("");

  // Create channel form state
  const [cKind, setCKind] = useState<"slack" | "discord" | "webhook">("webhook");
  const [cName, setCName] = useState("");
  const [cUrl, setCUrl] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/v1/monitors", { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/signin";
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to load monitoring dashboard.");
      setData(json as Overview);
      if (!mWorkspace && json.workspaces?.[0]?.id) setMWorkspace(json.workspaces[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load monitoring dashboard.");
    } finally {
      setLoading(false);
    }
  }, [mWorkspace]);

  useEffect(() => {
    if (!initialData) void load();
  }, [initialData, load]);

  async function submitMonitor(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("create-monitor");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/monitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: mName,
          workspaceId: mWorkspace,
          targetUrl: mUrl,
          direction: mDirection,
          intervalMinutes: Number(mInterval),
          latencyThresholdMs: Number(mLatency),
          ...(mAuth.trim() ? { authHeader: mAuth.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not create monitor.");
      setMName("");
      setMUrl("");
      setMAuth("");
      setShowCreate(false);
      setNotice("Monitor created. Scheduled polling runs when enabled on this environment.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create monitor.");
    } finally {
      setBusyId(null);
    }
  }

  async function submitChannel(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("create-channel");
    setError(null);
    setNotice(null);
    setRevealedSecret(null);
    try {
      const res = await fetch("/api/v1/alert-channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: cKind, name: cName, url: cUrl }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not create alert channel.");
      setCName("");
      setCUrl("");
      setShowChannelForm(false);
      if (json.channel?.signingSecret) setRevealedSecret(json.channel.signingSecret);
      setNotice("Alert channel saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create alert channel.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleMonitor(m: MonitorItem) {
    setBusyId(m.id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/monitors/${m.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !m.enabled }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to update monitor.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update monitor.");
    } finally {
      setBusyId(null);
    }
  }

  async function runNow(m: MonitorItem) {
    setBusyId(m.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/monitors/${m.id}/run`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Manual check failed.");
      setNotice(
        `Check complete: ${json.outcome}${json.httpStatus ? ` (HTTP ${json.httpStatus})` : ""}${json.latencyMs != null ? ` in ${json.latencyMs}ms` : ""}${json.breaking ? ` · ${json.breaking} breaking` : ""}.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Manual check failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function removeMonitor(m: MonitorItem) {
    setBusyId(m.id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/monitors/${m.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Unable to delete monitor.");
      if (detail?.monitor.id === m.id) setDetail(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete monitor.");
    } finally {
      setBusyId(null);
    }
  }

  async function openDetail(id: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/v1/monitors/${id}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not load monitor details.");
      setDetail(json as MonitorDetail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load monitor details.");
    } finally {
      setBusyId(null);
    }
  }

  async function updateIncident(id: string, action: "acknowledge" | "resolve") {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/incidents/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw new Error("Unable to update incident.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update incident.");
    } finally {
      setBusyId(null);
    }
  }

  async function testChannel(id: string) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/alert-channels/${id}/test`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Test alert failed (${json.errorCode ?? res.status}).`);
      setNotice(`Test alert delivered (HTTP ${json.httpStatus ?? 200}).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test alert failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteChannel(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/alert-channels/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Unable to delete channel.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete channel.");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-56 animate-pulse rounded-md bg-zinc-900" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 animate-pulse rounded-xl border border-zinc-800 bg-zinc-950" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
        {error || "Monitoring data is unavailable right now."}
      </div>
    );
  }

  const checksPct = data.limits.monthlyChecks > 0 ? Math.min(100, Math.round((data.usage.monthlyChecks / data.limits.monthlyChecks) * 100)) : 0;

  return (
    <div className="space-y-6 text-zinc-100">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-5">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-zinc-400">
            Scheduled Monitoring · {data.planId} plan
          </p>
          <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-white">API Monitors & Alerts</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Checks run on a 5-minute dispatcher tick (minimum {data.limits.minIntervalMinutes}-minute interval,{" "}
            {data.limits.retentionDays}-day history retention). At-least-once webhook delivery.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <button
            type="button"
            disabled={!data.monitorsEnabled}
            onClick={() => {
              setTab("monitors");
              setShowCreate((v) => !v);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" /> New monitor
          </button>
        </div>
      </header>

      {!data.monitorsEnabled && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          API monitoring is currently disabled in this environment (
          <code>DRIFTMAP_MONITORS_ENABLED</code> is off). Monitor creation, manual checks, test alerts, and background
          polling are blocked server-side (HTTP 503). Pause and delete controls remain available for cleanup.
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {notice}
        </div>
      )}
      {revealedSecret && (
        <div data-sensitive="signing-secret" className="rounded-lg border border-zinc-500 bg-zinc-900 p-4 text-xs text-zinc-200">
          <p className="font-semibold text-white">Copy your webhook signing secret (shown once):</p>
          <code className="mt-2 block break-all rounded border border-zinc-700 bg-black px-3 py-2 font-mono text-emerald-300">
            {revealedSecret}
          </code>
        </div>
      )}

      {/* Summary KPI Grid */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Active monitors</span>
            <Activity className="h-4 w-4 text-zinc-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-white">
            {data.usage.activeMonitors}
            <span className="ml-1 text-sm font-normal text-zinc-500">/ {data.limits.maxMonitors}</span>
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            {data.counts.healthy} healthy · {data.counts.degraded} degraded · {data.counts.failing} failing ·{" "}
            {data.counts.paused} paused
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>24h availability</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-white">
            {data.metrics.availability24h !== null ? `${data.metrics.availability24h}%` : "—"}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            p50 {data.metrics.p50LatencyMs !== null ? `${data.metrics.p50LatencyMs}ms` : "—"} · p95{" "}
            {data.metrics.p95LatencyMs !== null ? `${data.metrics.p95LatencyMs}ms` : "—"}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Open incidents</span>
            <AlertTriangle className={`h-4 w-4 ${data.counts.openIncidents > 0 ? "text-rose-400" : "text-zinc-500"}`} />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-white">{data.counts.openIncidents}</p>
          <p className="mt-1 text-xs text-zinc-400">{data.usage.channels} / {data.limits.maxChannels} alert channels</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Monthly checks</span>
            <ShieldCheck className="h-4 w-4 text-zinc-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-white">
            {data.usage.monthlyChecks.toLocaleString("en-US")}
            <span className="ml-1 text-sm font-normal text-zinc-500">
              / {data.limits.monthlyChecks.toLocaleString("en-US")}
            </span>
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full ${checksPct >= 100 ? "bg-rose-400" : checksPct >= 80 ? "bg-amber-400" : "bg-zinc-200"}`}
              style={{ width: `${checksPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Tabs */}
      <nav aria-label="Monitoring views" className="flex flex-wrap gap-2 border-b border-zinc-800 pb-3">
        {(
          [
            ["monitors", `Monitors (${data.counts.total})`],
            ["incidents", `Incidents (${data.incidents.length})`],
            ["channels", `Alert channels (${data.channels.length})`],
            ["deliveries", `Deliveries (${data.deliveries.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
              tab === id
                ? "border-zinc-500 bg-zinc-800 text-white"
                : "border-transparent text-zinc-400 hover:border-zinc-800 hover:text-zinc-200"
            }`}
          >
            {label}
          </button>
        ))}
        <Link href="/billing" className="ml-auto self-center text-xs text-zinc-400 underline underline-offset-4 hover:text-white">
          Usage & plan →
        </Link>
      </nav>

      {/* Monitors Tab */}
      {tab === "monitors" && (
        <section className="space-y-4">
          {showCreate && (
            <form onSubmit={submitMonitor} className="grid gap-3 rounded-xl border border-zinc-700 bg-zinc-950 p-5 md:grid-cols-2">
              <h2 className="md:col-span-2 text-sm font-semibold text-white">Create API monitor</h2>
              <label className="space-y-1 text-xs text-zinc-300">
                <span>Name</span>
                <input
                  required
                  value={mName}
                  onChange={(e) => setMName(e.target.value)}
                  placeholder="Orders API OpenAPI"
                  className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="space-y-1 text-xs text-zinc-300">
                <span>Workspace baseline</span>
                <select
                  required
                  value={mWorkspace}
                  onChange={(e) => setMWorkspace(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white"
                >
                  <option value="">Select workspace…</option>
                  {data.workspaces.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-zinc-300 md:col-span-2">
                <span>Target HTTPS OpenAPI URL (port 443)</span>
                <input
                  required
                  type="url"
                  value={mUrl}
                  onChange={(e) => setMUrl(e.target.value)}
                  placeholder="https://api.example.com/openapi.json"
                  className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="space-y-1 text-xs text-zinc-300">
                <span>Direction</span>
                <select
                  value={mDirection}
                  onChange={(e) => setMDirection(e.target.value as "response" | "request" | "event")}
                  className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white"
                >
                  <option value="response">response</option>
                  <option value="request">request</option>
                  <option value="event">event</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-zinc-300">
                <span>Interval (minutes, min {data.limits.minIntervalMinutes})</span>
                <input
                  type="number"
                  min={15}
                  max={1440}
                  value={mInterval}
                  onChange={(e) => setMInterval(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="space-y-1 text-xs text-zinc-300">
                <span>Latency threshold (ms)</span>
                <input
                  type="number"
                  min={100}
                  max={30000}
                  value={mLatency}
                  onChange={(e) => setMLatency(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="space-y-1 text-xs text-zinc-300">
                <span>Optional Authorization header (encrypted at rest)</span>
                <input
                  type="password"
                  value={mAuth}
                  onChange={(e) => setMAuth(e.target.value)}
                  placeholder="Bearer …"
                  autoComplete="off"
                  className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white"
                />
              </label>
              <div className="flex flex-wrap gap-2 md:col-span-2">
                <button
                  type="submit"
                  disabled={busyId === "create-monitor" || !mWorkspace}
                  className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-black disabled:opacity-50"
                >
                  {busyId === "create-monitor" ? "Creating…" : "Create monitor"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-zinc-700 px-4 py-2 text-xs text-zinc-300"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {data.monitors.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 p-8 text-center">
              <p className="text-sm font-medium text-white">No API monitors configured yet</p>
              <p className="mt-1 text-xs text-zinc-400">
                Point DriftMap at a public HTTPS OpenAPI document to watch for breaking changes, downtime, and latency spikes.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="border-b border-zinc-800 bg-zinc-900/60 text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Monitor</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-3 py-3 font-medium">Latency</th>
                    <th className="px-3 py-3 font-medium">Last / Next check</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {data.monitors.map((m) => (
                    <tr key={m.id} className="hover:bg-zinc-900/40">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void openDetail(m.id)}
                          className="font-medium text-white hover:underline"
                        >
                          {m.name}
                        </button>
                        <div className="mt-0.5 truncate font-mono text-[11px] text-zinc-500 max-w-[260px]">
                          {m.targetUrl}
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-500">
                          {m.workspaceName ?? "Workspace"} · every {m.intervalMinutes}m
                          {m.hasAuthHeader ? ` · ${m.authHeaderHint}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[11px] ${statusBadge[m.status] ?? statusBadge.paused}`}>
                          {m.status}
                        </span>
                        {m.lastStatusCode && (
                          <span className="ml-2 font-mono text-[11px] text-zinc-400">HTTP {m.lastStatusCode}</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <LatencySparkline values={m.latencySeries} thresholdMs={m.latencyThresholdMs} />
                          <span className="font-mono text-zinc-300">
                            {m.lastLatencyMs !== null ? `${m.lastLatencyMs}ms` : "—"}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px] text-zinc-400">
                        <div>Last: {formatUtc(m.lastRunAt)}</div>
                        <div className="text-zinc-500">Next: {m.enabled ? formatUtc(m.nextRunAt) : "Paused"}</div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === m.id || !data.monitorsEnabled}
                            onClick={() => void runNow(m)}
                            title={data.monitorsEnabled ? "Run check now" : "Monitoring disabled"}
                            className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 hover:border-zinc-500 disabled:opacity-45"
                          >
                            Check
                          </button>
                          <button
                            type="button"
                            disabled={busyId === m.id}
                            onClick={() => void toggleMonitor(m)}
                            aria-label={m.enabled ? "Pause monitor" : "Resume monitor"}
                            className="rounded border border-zinc-700 p-1.5 text-zinc-300 hover:border-zinc-500"
                          >
                            {m.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === m.id}
                            onClick={() => void removeMonitor(m)}
                            aria-label="Delete monitor"
                            className="rounded border border-zinc-800 p-1.5 text-zinc-400 hover:border-rose-500/40 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {detail && (
            <div className="rounded-xl border border-zinc-700 bg-zinc-950 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-white">{detail.monitor.name} — Execution history</h3>
                  <p className="text-xs text-zinc-400">
                    Availability: {detail.metrics.availability !== null ? `${detail.metrics.availability}%` : "—"} · p50{" "}
                    {detail.metrics.p50LatencyMs ?? "—"}ms · p95 {detail.metrics.p95LatencyMs ?? "—"}ms
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetail(null)}
                  className="rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300"
                >
                  Close
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="border-b border-zinc-800 text-zinc-400">
                    <tr>
                      <th className="py-2">Time (UTC)</th>
                      <th className="py-2">Outcome</th>
                      <th className="py-2">HTTP</th>
                      <th className="py-2">Latency</th>
                      <th className="py-2">Changes</th>
                      <th className="py-2">Error code</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 font-mono text-[11px]">
                    {detail.runs.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 text-zinc-400">{formatUtc(r.startedAt)}{r.manual ? " (manual)" : ""}</td>
                        <td className="py-2 text-zinc-200">{r.outcome}</td>
                        <td className="py-2 text-zinc-300">{r.httpStatus ?? "—"}</td>
                        <td className="py-2 text-zinc-300">{r.latencyMs !== null ? `${r.latencyMs}ms` : "—"}</td>
                        <td className="py-2 text-zinc-300">{r.breaking}b / {r.warning}w / {r.safe}s</td>
                        <td className="py-2 text-zinc-500">{r.errorCode ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Incidents Tab */}
      {tab === "incidents" && (
        <section className="space-y-3">
          {data.incidents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 p-8 text-center text-sm text-zinc-400">
              No incidents recorded.
            </div>
          ) : (
            data.incidents.map((inc) => (
              <div key={inc.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded-full border px-2 py-0.5 font-mono text-[11px] ${inc.state === "resolved" ? statusBadge.healthy : inc.state === "acknowledged" ? statusBadge.degraded : statusBadge.failing}`}>
                      {inc.state}
                    </span>
                    <span className="font-semibold text-white">{inc.monitorName}</span>
                    <span className="font-mono text-zinc-500">{inc.kind}</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-300">{inc.summary}</p>
                  <p className="mt-1 font-mono text-[11px] text-zinc-500">Opened: {formatUtc(inc.openedAt)}</p>
                </div>
                {inc.state !== "resolved" && (
                  <div className="flex gap-2">
                    {inc.state === "open" && (
                      <button
                        type="button"
                        disabled={busyId === inc.id}
                        onClick={() => void updateIncident(inc.id, "acknowledge")}
                        className="rounded border border-amber-500/40 px-2.5 py-1.5 text-xs text-amber-200 hover:bg-amber-500/10"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === inc.id}
                      onClick={() => void updateIncident(inc.id, "resolve")}
                      className="rounded border border-emerald-500/40 px-2.5 py-1.5 text-xs text-emerald-200 hover:bg-emerald-500/10"
                    >
                      Resolve
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* Alert Channels Tab */}
      {tab === "channels" && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-zinc-400">
              {data.usage.channels} / {data.limits.maxChannels} channels configured. Webhook URLs and HMAC secrets are encrypted with AES-256-GCM.
            </p>
            <button
              type="button"
              disabled={!data.monitorsEnabled}
              onClick={() => setShowChannelForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-45"
            >
              <Bell className="h-3.5 w-3.5" /> Add channel
            </button>
          </div>
          {showChannelForm && (
            <form onSubmit={submitChannel} className="grid gap-3 rounded-xl border border-zinc-700 bg-zinc-950 p-5 md:grid-cols-3">
              <label className="space-y-1 text-xs text-zinc-300">
                <span>Type</span>
                <select value={cKind} onChange={(e) => setCKind(e.target.value as "slack" | "discord" | "webhook")} className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white">
                  <option value="webhook">HTTPS webhook (HMAC signed)</option>
                  <option value="slack">Slack incoming webhook</option>
                  <option value="discord">Discord webhook</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-zinc-300">
                <span>Label</span>
                <input required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="On-call Slack" className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white" />
              </label>
              <label className="space-y-1 text-xs text-zinc-300">
                <span>HTTPS webhook URL</span>
                <input required type="url" value={cUrl} onChange={(e) => setCUrl(e.target.value)} placeholder="https://hooks.slack.com/…" className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white" />
              </label>
              <div className="flex gap-2 md:col-span-3">
                <button type="submit" disabled={busyId === "create-channel"} className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-black">
                  Save channel
                </button>
                <button type="button" onClick={() => setShowChannelForm(false)} className="rounded-lg border border-zinc-700 px-4 py-2 text-xs text-zinc-300">
                  Cancel
                </button>
              </div>
            </form>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {data.channels.map((ch) => (
              <div key={ch.id} className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-white">{ch.name}</p>
                    <p className="font-mono text-[11px] text-zinc-500">{ch.kind} · {ch.urlHint}</p>
                    <p className="mt-1 text-[11px] text-zinc-400">Events: {ch.events.join(", ")}</p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === ch.id || !data.monitorsEnabled}
                      onClick={() => void testChannel(ch.id)}
                      className="rounded border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-zinc-500 disabled:opacity-45"
                    >
                      Test
                    </button>
                    <button
                      type="button"
                      disabled={busyId === ch.id}
                      onClick={() => void deleteChannel(ch.id)}
                      aria-label="Delete channel"
                      className="rounded border border-zinc-800 p-1 text-zinc-400 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Deliveries Tab */}
      {tab === "deliveries" && (
        <section className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950">
          {data.deliveries.length === 0 ? (
            <div className="p-8 text-center text-sm text-zinc-400">No alert deliveries yet.</div>
          ) : (
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-900/60 text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Time (UTC)</th>
                  <th className="px-3 py-3">Channel</th>
                  <th className="px-3 py-3">Event</th>
                  <th className="px-3 py-3">State</th>
                  <th className="px-3 py-3">Attempts</th>
                  <th className="px-3 py-3">HTTP / Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70 font-mono text-[11px]">
                {data.deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-2.5 text-zinc-400">{formatUtc(d.createdAt)}</td>
                    <td className="px-3 py-2.5 text-zinc-200">{d.channelName} ({d.channelKind})</td>
                    <td className="px-3 py-2.5 text-zinc-300">{d.event}</td>
                    <td className="px-3 py-2.5 text-zinc-200">{d.state}</td>
                    <td className="px-3 py-2.5 text-zinc-300">{d.attempts}</td>
                    <td className="px-3 py-2.5 text-zinc-400">{d.httpStatus ?? "—"} {d.errorCode ? `· ${d.errorCode}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
