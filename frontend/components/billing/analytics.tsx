"use client";
import { useState } from "react";
import Link from "next/link";
import type { Analytics } from "@/lib/saas/analytics";
import { price } from "@/lib/saas/prices";
import { field, panel, useDashboard } from "./dashboard";
import { PeriodPicker, Trend, growth } from "./trend";

const metrics = {
  comparisons: "Cloud comparisons",
  users: "Active users",
  api: "Metered API operations",
  rate: "Rate-limit denials",
  overages: "Observed overages",
  ci: "Hosted CI operations",
  signups: "Registrations",
  requests: "Plan requests",
  assignments: "Active assignments",
  trials: "Trial starts",
  cancellations: "Cancellation events",
};
type Metric = keyof typeof metrics;

export function OwnerAnalytics() {
  const [days, setDays] = useState(30);
  const [metric, setMetric] = useState<Metric>("comparisons");
  return (
    <>
      <header className="flex flex-wrap justify-between items-end gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Analytics</h1>
          <p className="text-sm mt-1 text-[#c0c0c0]">Cloud activity · UTC days including today</p>
        </div>
        <PeriodPicker days={days} onChange={setDays} />
      </header>
      <Insights key={days} days={days} metric={metric} setMetric={setMetric} />
    </>
  );
}
function Insights({
  days,
  metric,
  setMetric,
}: {
  days: number;
  metric: Metric;
  setMetric: (m: Metric) => void;
}) {
  const { data, message } = useDashboard<Analytics>("/api/v1/admin/analytics?days=" + days);
  if (!data) return message;
  const { base, audience: a, distribution, series, rates } = data;
  const prior = series.slice(0, days),
    current = series.slice(days);
  const count = (m: Metric, before = false) =>
    m === "users"
      ? before
        ? a.prior
        : a.active
      : (before ? prior : current).reduce((n, row) => n + row[m], 0);
  const grouped = (key: "plan" | "state", names: string[]) => {
    const counts = new Map(names.map((n) => [n, 0]));
    for (const r of distribution) counts.set(r[key], (counts.get(r[key]) ?? 0) + r.accounts);
    return (
      <div className="grid gap-3 mt-4">
        {[...counts].map(([k, n]) => (
          <div key={k} className="grid grid-cols-[minmax(6rem,1fr)_2fr_auto] gap-3 items-center">
            <span className="capitalize break-all">{k.replaceAll("_", " ")}</span>
            <div className="h-1.5 rounded bg-white/10">
              <div
                className="h-full rounded bg-[#e5e5e5]"
                style={{ width: (n / Math.max(1, base.customers)) * 100 + "%" }}
              />
            </div>
            <span className="font-mono text-white">{n.toLocaleString()}</span>
          </div>
        ))}
      </div>
    );
  };
  const rate = (current: boolean, kind: "request" | "cancel") => {
    const r = rates.find((x) => x.current === current);
    if (!r) return "—";
    const [n, d] = kind === "request" ? [r.converted, r.requested] : [r.canceled, r.assigned];
    return d ? `${((100 * n) / d).toFixed(1)}% (${n}/${d})` : "—";
  };
  return (
    <div className="space-y-5 text-sm text-[#c0c0c0]">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-y-4 py-5 border-y border-white/15">
        {Object.entries({
          "Registered customers": base.customers,
          "Active today": a.daily,
          "Active · 7 days": a.weekly,
          "Active · 30 days": a.monthly,
        }).map(([name, n]) => (
          <div key={name}>
            <p>{name}</p>
            <strong className="text-[28px] font-medium tracking-tight tabular-nums text-white">
              {n.toLocaleString()}
            </strong>
          </div>
        ))}
      </div>
      <section className={panel}>
        <div className="flex gap-4 flex-wrap justify-between items-start">
          <div>
            <h2 className="text-base font-semibold text-white">{metrics[metric]}</h2>
            <div className="flex flex-wrap items-baseline gap-3">
              <strong className="text-3xl font-medium tabular-nums text-white">
                {count(metric).toLocaleString()}
              </strong>
              <span>
                {growth(count(metric), count(metric, true))} · prior {count(metric, true).toLocaleString()}
              </span>
            </div>
          </div>
          <select
            aria-label="Chart metric"
            className={field}
            value={metric}
            onChange={(e) => setMetric(e.target.value as Metric)}
          >
            {Object.entries(metrics).map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <Trend
          label={metrics[metric]}
          current={current.map((r) => ({ day: r.day, value: r[metric] }))}
          previous={prior.map((r) => ({ day: r.day, value: r[metric] }))}
        />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 border-t border-white/15 pt-3">
          {(["signups", "comparisons", "api", "rate"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMetric(m)}
              aria-pressed={metric === m}
              className="text-left p-2 rounded-md hover:bg-white/5 aria-pressed:bg-white/10"
            >
              <span className="text-xs">{metrics[m]}</span>
              <span className="block text-xl text-white tabular-nums">{count(m).toLocaleString()}</span>
              <span className="text-xs">
                {growth(count(m), count(m, true))} · prior {count(m, true)}
              </span>
            </button>
          ))}
        </div>
        <p className="text-xs leading-5">
          Active users completed a recorded cloud operation. API totals count debited operations. Zero means
          no event was recorded.{" "}
          {base.undated > 0 && <>Registration dates are unknown for {base.undated} older accounts. </>}{" "}
          Periods with no recorded base have no growth rate.
        </p>
      </section>
      <div className="grid sm:grid-cols-3 gap-4">
        <p>
          Cloud comparisons · all recorded{" "}
          <strong className="block text-white text-xl font-medium">{base.lifetime.toLocaleString()}</strong>
          <span className="text-xs">{base.comparisons.toLocaleString()} currently stored</span>
        </p>
        <p>
          Storage in use{" "}
          <strong className="block text-white text-xl font-medium">
            {(base.bytes / 1e6).toLocaleString(undefined, { maximumFractionDigits: 3 })} MB
          </strong>
        </p>
        <Link href="/admin/commerce" className="underline underline-offset-4">
          Pending requests → <strong className="block text-white text-xl font-medium">{base.pending}</strong>
        </Link>
      </div>
      <section className={panel + " !grid lg:grid-cols-2 gap-x-12 gap-y-6 !space-y-0"}>
        <div>
          <h2 className="text-base font-semibold text-white">Current plans</h2>
          {grouped("plan", ["free", "pro", "team", "enterprise"])}
        </div>
        <div>
          <h2 className="text-base font-semibold text-white">Subscription status</h2>
          {grouped("state", ["active", "trialing", "expired", "suspended", "canceled", "past_due"])}
        </div>
      </section>
      <section className={panel}>
        <h2 className="text-lg text-white font-semibold">Revenue &amp; retention</h2>
        <p>
          Verified MRR, ARR, collected payments, payment history and paid account counts are unavailable. Test
          events and manual assignments do not establish payment.
        </p>
        <p>
          Active non-free plans · {data.complimentary} complimentary · {data.manual} other assignments
        </p>
        <h3 className="text-white font-medium">Projected list value by currency</h3>
        {Object.entries(data.projected).map(([currency, r]) => (
          <div key={currency} className="grid gap-2 sm:grid-cols-3 py-2 border-y border-white/10">
            <span>
              {currency} · {r.accounts} accounts
            </span>
            <span>{price(r.monthly, currency)} / month</span>
            <span>{price(r.monthly * 12, currency)} / year</span>
          </div>
        ))}
        {!Object.keys(data.projected).length && <p>No eligible plans with a quoted price.</p>}
        <p className="text-xs">
          Current catalog rates for active manual plans. Excludes trials, gifts, fixed-term plans, scheduled
          cancellations, provider tests and unpriced plans.
        </p>
        <details>
          <summary className="cursor-pointer text-white">Quoted plan history · selected window</summary>
          <p className="text-xs my-3">
            Sum of listed term prices at the time of assignment, grouped by month. Excludes unpriced terms,
            gifts, trials and older events with no saved price. These figures do not show money collected.
          </p>
          {!data.quotes.length ? (
            <p>No assignments with saved prices.</p>
          ) : (
            data.quotes.map((q) => (
              <div
                className="flex flex-wrap justify-between gap-2 py-2 border-t border-white/10"
                key={q.currency + q.month}
              >
                <span>
                  {q.month} · {q.terms} assignments
                </span>
                <span>
                  {q.currency} {price(q.value, q.currency)}
                </span>
              </div>
            ))
          )}
        </details>
        {(["request", "cancel"] as const).map((k) => (
          <div className="flex justify-between gap-2 flex-wrap" key={k}>
            <span>
              {k === "request"
                ? "Requests converted to matching active plans"
                : "Active non-free assignments canceled or scheduled to end"}
            </span>
            <span>
              {rate(true, k)} · prior {rate(false, k)}
            </span>
          </div>
        ))}
        <p className="text-xs">
          Rates follow the next recorded decision within each window. A dash means there was no eligible
          cohort. Select assignments, trials or cancellations in the chart for historical trends.
        </p>
      </section>
    </div>
  );
}
