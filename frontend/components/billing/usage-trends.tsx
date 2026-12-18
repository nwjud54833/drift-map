"use client";
import { useState } from "react";
import type { customerSeries } from "@/lib/saas/analytics";
import { PeriodPicker, Trend } from "./trend";
import { field, panel, useDashboard } from "./dashboard";

export function UsageTrends() {
  const { data, message } =
    useDashboard<Awaited<ReturnType<typeof customerSeries>>>("/api/v1/billing/activity");
  const [days, setDays] = useState(30);
  const [key, setKey] = useState<"comparisons" | "api" | "ci">("comparisons");
  if (!data) return message;
  const series = new Map(data.daily.map((row) => [row.day, row]));
  const samples = Array.from({ length: days }, (_, i) => {
    const day = new Date(+new Date(data.asOf) - (days - i - 1) * 86400000).toISOString().slice(0, 10);
    return { day, value: series.get(day)?.[key] ?? 0 };
  });
  const sum = data.storage.reduce((n, x) => n + x.bytes, 0);
  return (
    <section className={panel}>
      <div className="flex justify-between gap-3 items-center flex-wrap">
        <h2 className="text-lg font-semibold">Daily usage</h2>
        <PeriodPicker days={days} onChange={setDays} />
      </div>
      <div className="flex gap-3 items-center flex-wrap">
        <select
          aria-label="Usage series"
          className={field}
          value={key}
          onChange={(e) => setKey(e.target.value as typeof key)}
        >
          <option value="comparisons">Cloud comparisons</option>
          <option value="api">Metered API operations</option>
          <option value="ci">Hosted CI</option>
        </select>
        <span className="text-sm text-[#c0c0c0]">
          {samples.reduce((s, p) => s + p.value, 0).toLocaleString()} recorded · UTC
        </span>
      </div>
      <Trend current={samples} label={key === "api" ? "API operations" : key} />
      <div className="grid gap-6 md:grid-cols-2 border-t border-white/15 pt-4 text-sm">
        <div>
          <h3 className="font-medium mb-3">Monthly history · last 12 months</h3>
          {!data.monthly.length ? (
            <p>No metered activity yet.</p>
          ) : (
            <table className="w-full text-right tabular-nums text-xs">
              <thead className="text-[#c0c0c0]">
                <tr>
                  <th className="text-left">UTC</th>
                  <th>Comparisons</th>
                  <th>API</th>
                  <th>CI</th>
                </tr>
              </thead>
              <tbody>
                {data.monthly.map((m) => (
                  <tr key={m.month} className="border-t border-white/10">
                    <td className="text-left py-2">{m.month}</td>
                    <td>{m.comparisons}</td>
                    <td>{m.api}</td>
                    <td>{m.ci}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="text-xs text-[#c0c0c0] mt-2">
            Recorded events before manual adjustments. Months without activity are omitted.
          </p>
        </div>
        <div>
          <h3 className="font-medium mb-3">Storage breakdown</h3>
          {!sum && <p>No cloud storage used.</p>}
          {data.storage.map((r) => (
            <div key={r.source} className="mb-3">
              <div className="flex justify-between gap-2 text-xs">
                <span>{r.source.replace(/([a-z])([A-Z])/g, "$1 $2")}</span>
                <span>{r.bytes.toLocaleString()} B</span>
              </div>
              <progress
                aria-label={r.source}
                value={r.bytes}
                max={sum || 1}
                className="w-full h-1.5 accent-white"
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
