"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Limits } from "@/lib/saas/policy";

type Metric = "comparisons" | "daily" | "workspaces" | "bytes";
type Meter = {
  plan: string; status: string; limits: Limits; used: Record<Metric, number>;
  remaining: Pick<Limits, Metric>; monthlyReset: string; dailyReset: string;
  recording: boolean; quotas: string;
};

function amount(n: number | "unlimited", key: Metric) {
  if (n === "unlimited") return "Unlimited";
  if (key !== "bytes") return n.toLocaleString("en-US");
  if (n < 1000) return n + " B";
  const [divisor, unit] = n < 1e6 ? [1000, "KB"] : n < 1e9 ? [1e6, "MB"] : [1e9, "GB"];
  return (n / divisor).toLocaleString("en-US", { maximumFractionDigits: 3 }) + " " + unit;
}

export function UsageMetric({ label, resource, data }: { label: string; resource: Metric; data: Meter }) {
  const used = data.used[resource], limit = data.limits[resource], remaining = data.remaining[resource];
  const ratio = limit === "unlimited" ? 0 : limit > 0 ? used / limit : 1;
  const level = limit === "unlimited" ? "normal" : ratio >= 1 ? "limit" : ratio >= 0.8 ? "warning" : "normal";
  return <div className="dm-usage-value" data-level={level}>
    <span>{label} <strong>{amount(used, resource)} / {amount(limit, resource)}</strong></span>
    {limit !== "unlimited" && <progress aria-label={label} max={limit || 1} value={limit ? Math.min(used, limit) : 1} />}
    <span>{remaining === "unlimited" ? "No plan limit" : level === "limit" ? "Limit reached" : amount(remaining, resource) + " left"}</span>
  </div>;
}

export function WorkbenchUsage({ signedIn, revision, comparison, waiting }: {
  signedIn: boolean; revision: unknown; comparison: unknown; waiting: boolean;
}) {
  const [data, setData] = useState<Meter>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!signedIn || waiting) return;
    let controller: AbortController | undefined;
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      controller?.abort();
      timer = window.setTimeout(async () => {
        controller = new AbortController();
        const { signal } = controller;
        try {
          const res = await fetch("/api/v1/billing/meter", { cache: "no-store", signal });
          if (!res.ok) throw Error();
          const meter: Meter = await res.json();
          if (!signal.aborted) { setData(meter); setFailed(false); }
        } catch {
          if (!signal.aborted) { setData(undefined); setFailed(true); }
        }
      }, 220);
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => { window.clearTimeout(timer); controller?.abort(); window.removeEventListener("focus", refresh); };
  }, [signedIn, revision, comparison, waiting]);
  const local = "Local comparisons and offline CLI runs are unlimited.";
  if (!signedIn) return <div className="dm-usage-bar"><span>{local}</span><Link href="/pricing">Compare plans →</Link></div>;
  return <aside className="dm-usage-bar" aria-label="Plan and usage">
    {data ? <>
      <Link href="/billing#usage" className="dm-usage-name">{data.plan} · Cloud usage <ArrowUpRight size={13} aria-hidden /></Link>
      {data.recording ? <>
        <UsageMetric label="Comparisons" resource="comparisons" data={data} />
        {data.limits.daily !== "unlimited" && <UsageMetric label="Today" resource="daily" data={data} />}
      </> : <span>Usage recording paused</span>}
      <UsageMetric label="Workspaces" resource="workspaces" data={data} />
      <UsageMetric label="Storage" resource="bytes" data={data} />
      <details>
        <summary>Resets {data.monthlyReset.slice(0, 10)} UTC</summary>
        <div>
          <p>{local}</p>
          <p>Monthly reset · {data.monthlyReset.slice(0, 16).replace("T", " ")} UTC</p>
          <p>Daily reset · {data.dailyReset.slice(0, 16).replace("T", " ")} UTC</p>
          <p>Storage and workspace counts persist.</p>
          {data.quotas === "observe" && <p>Mode: observe — usage limits are advisory during rollout.</p>}
          {data.quotas === "enforce" && <p>Mode: enforce — plan quotas are actively enforced.</p>}
          {data.quotas === "off" && <p>Mode: off — usage recording is paused.</p>}
          <Link href="/billing">Usage and billing →</Link>
        </div>
      </details>
    </> : <Link href="/billing">{failed ? "Usage unavailable · View billing" : "Loading cloud usage…"}</Link>}
    <Link href="/pricing" className="dm-upgrade">Upgrade Plan <ArrowUpRight size={13} aria-hidden /></Link>
  </aside>;
}
