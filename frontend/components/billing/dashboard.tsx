"use client";

import { useEffect, useRef, useState } from "react";
import type { Report } from "@/lib/saas/report";
import { price } from "@/lib/saas/prices";
export type { Offer as PlanView } from "@/lib/saas/catalog";
import { labels, type Resource } from "@/lib/saas/policy";

export const panel = "dm-account-panel rounded-xl border border-white/15 bg-[#090909] p-5 min-w-0 space-y-4";
export const field = "rounded-md bg-black px-3 py-2 text-sm border border-white/20 min-w-0 max-w-full";
export const button =
  "rounded-md border border-white/25 bg-[#181818] px-3 py-2 text-sm font-medium text-white hover:bg-[#242424] disabled:opacity-50";
export const primary =
  "rounded-md border border-white/90 bg-linear-to-b from-white to-[#c0c0c0] px-4 py-2 text-black text-sm font-semibold hover:brightness-110 disabled:opacity-60";
export const date = (value: Date | null) =>
  value ? new Date(value).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "No expiry";

async function request(path: string, options: RequestInit) {
  const res = await fetch(path, { cache: "no-store", ...options });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new Error(body?.error ?? "Could not reach DriftMap. Try again.");
  return body;
}
export function useDashboard<T>(path: string) {
  const [loaded, setData] = useState<{ path: string; value: T }>();
  const data = loaded?.path === path ? loaded.value : undefined;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request(path, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setData({ path, value: result });
          setError("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [path, version]);
  const pending = useRef<{ input: string; key: string } | null>(null);
  async function submit(url: string, payload: unknown) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const body = JSON.stringify(payload);
      const input = url + "\n" + body;
      if (pending.current?.input !== input) pending.current = { input, key: crypto.randomUUID() };
      const result = await request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": pending.current.key },
        body,
      });
      pending.current = null;
      if (result.url) window.location.assign(result.url);
      else refresh((v) => v + 1);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  const message = error ? (
    <p role="alert" className="rounded-md bg-[#2a1111] p-3 text-sm text-red-200">
      {error}{" "}
      <button className="underline" onClick={() => refresh((v) => v + 1)}>
        Retry
      </button>
    </p>
  ) : !data ? (
    <p role="status">Loading account…</p>
  ) : null;
  return { data, busy, message, submit };
}

export function Quotas({ data, id }: { data: Pick<Report, "usage" | "entitlements">; id?: string }) {
  const { limits } = data.entitlements;
  return (
    <div id={id} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5 scroll-mt-24">
      {(Object.keys(labels) as Resource[]).map((k) => {
        const n = data.usage.used[k],
          max = limits[k];
        if (k === "documentBytes")
          return (
            <div key={k} className="text-sm">
              Maximum document size
              <p className="text-lg">
                {max === "unlimited" ? "Technical limits only" : max.toLocaleString() + " bytes"}
              </p>
            </div>
          );
        if (max === "unlimited")
          return (
            <div key={k} className="text-sm">
              {labels[k]}
              <p className="text-lg">{n.toLocaleString()} used · Unlimited</p>
            </div>
          );
        const ratio = max ? n / max : 1;
        const warning =
          ratio >= 1 ? "Limit reached" : ratio >= 0.9 ? "90% used" : ratio >= 0.8 ? "80% used" : null;
        const fmt = (v: number) =>
          k === "bytes"
            ? (v / 1000000).toLocaleString(undefined, { maximumFractionDigits: 3 }) + " MB"
            : v.toLocaleString();
        return (
          <div key={k}>
            <div className="flex flex-wrap justify-between gap-1 text-sm">
              {labels[k]}
              {warning && <span className={ratio >= 1 ? "text-red-400" : "text-amber-300"}>{warning}</span>}
            </div>
            <p className="mt-1 text-lg tabular-nums">
              {fmt(n)} <span className="text-sm text-[#c0c0c0]">/ {fmt(max)}</span>
            </p>
            <progress
              className="w-full h-2 accent-white"
              aria-label={labels[k]}
              value={Math.min(1, ratio)}
              max={1}
            />
            <p className="font-mono text-xs text-[#c0c0c0]">
              {fmt(Math.max(0, max - n))} remaining{k === "snapshots" ? " in fullest workspace" : ""}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export function Activity({ data }: { data: Pick<Report, "history" | "invoices" | "changes"> }) {
  return (
    <section className={panel}>
      <h2 className="font-semibold">Billing history</h2>
      {data.invoices.length === 0 && data.changes.length === 0 && <p>No billing events yet.</p>}
      {data.invoices.map((i, index) => (
        <p key={index} className="break-words text-sm">
          {date(i.occurredAt)} · Test · {i.eventType} · {i.invoice}{" "}
          {i.amountPaise !== null && price(i.amountPaise)}
        </p>
      ))}
      {data.changes.length > 0 && <h3>Subscription timeline · latest 20 changes</h3>}
      {data.changes.map((e, i) => (
        <p key={i} className="text-sm">
          {date(e.createdAt)} · {e.action.replaceAll("_", " ")} {e.info}
        </p>
      ))}
      <details>
        <summary className="cursor-pointer">Recent API activity</summary>
        {data.history.map((e, i) => (
          <div key={i} className="border-b border-white/10 py-2 text-xs font-mono">
            {date(e.createdAt)} · {e.operation} · {e.outcome} {e.resource} {e.quantity !== 1 ? e.quantity : ""}
          </div>
        ))}
      </details>
    </section>
  );
}
