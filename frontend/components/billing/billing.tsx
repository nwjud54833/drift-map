"use client";
import { UsageTrends } from "./usage-trends";
import { useEffect, useState } from "react";
import { planPrice, type Cycle } from "@/lib/saas/prices";
import Link from "next/link";
import type { Report } from "@/lib/saas/report";
import { Activity, Quotas, type PlanView, button, date, panel, primary, useDashboard } from "./dashboard";

export function Billing({ initialCycle = "monthly", selectedPlan }: { initialCycle?: Cycle; selectedPlan?: string }) {
  const path = "/api/v1/billing/";
  const { data, message, busy, submit } = useDashboard<Report & { plans: PlanView[] }>(path + "summary");
  const [cycle, setCycle] = useState<Cycle>(initialCycle);
  const ready = !!data;
  useEffect(() => {
    if (!ready) return;
    const hash = window.location.hash.slice(1);
    const target = hash === "upgrade" && selectedPlan ? document.getElementById("offer-" + selectedPlan) : null;
    (target ?? document.getElementById(hash))?.scrollIntoView({ block: target ? "center" : "start" });
  }, [ready, selectedPlan]);
  if (!data) return message;
  const { subscription: s, usage: u, entitlements: e } = data;
  return (
    <div className="space-y-5 text-[#e5e5e5]">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Usage &amp; billing</h1>
        <p className="text-[#c0c0c0] mt-2">
          Cloud activity only. Local comparisons and offline CLI runs are unmetered. <a href="#upgrade" className="text-white underline underline-offset-4">Change plan →</a>
        </p>
      </header>
      {message}
      <section id="subscription" className={panel + " scroll-mt-24"}>
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <h2 className="text-xl font-semibold">
            {s.plan} · {s.status.replace("_", " ")} {s.complimentary ? "· Complimentary" : ""}
          </h2>
          <span className="text-sm">
            {s.cycle} · {s.endsAt && (s.cancelAtEnd ? "Ends" : "Expires")} {date(s.endsAt)}
          </span>
        </div>
        <p className="text-sm">
          Period starts {date(u.period.start)} · Monthly limits reset {date(u.period.end)} · {u.api} total API events
        </p>
        {s.graceUntil && <p>Payment grace ends {date(s.graceUntil)}</p>}
        <p className="text-sm">
          Daily comparisons reset {date(u.day.end)}. Monthly API operations cover cloud writes, shared access and
          hosted CI.
        </p>
        <p className="text-sm">
          Available features ·{" "}
          {[
            e.features.cloud && "Cloud workspaces",
            e.features.ci && "Hosted CI",
            e.features.ci && e.features.promotion && "Baseline promotion",
            e.features.reviews && "Shared reviews",
          ]
            .filter(Boolean)
            .join(" · ") || "Local tools only"}
        </p>
        {!data.recording ? (
          <p role="status" className="rounded-md border border-white/20 bg-white/[0.04] px-3 py-2 text-sm text-[#d4d4dc]">
            Enforcement mode: off — Usage recording is paused. Historical totals may be incomplete.
          </p>
        ) : e.observing ? (
          <p role="status" className="rounded-md border border-amber-400/35 bg-amber-500/[0.06] px-3 py-2 text-sm text-amber-100">
            Enforcement mode: observe — Usage tracking is active; commercial quotas are advisory during rollout.
          </p>
        ) : (
          <p role="status" className="rounded-md border border-emerald-400/30 bg-emerald-500/[0.05] px-3 py-2 text-sm text-emerald-100">
            Enforcement mode: enforce — Plan limits and rate ceilings are actively enforced.
          </p>
        )}
        <Quotas data={data} id="usage" />
        <p className="text-sm text-[#c0c0c0]">
          Active resources do not reset. Remove unused items or change your plan to free capacity.
        </p>
        {s.endsAt &&
          !s.cancelAtEnd &&
          s.assigned !== "free" &&
          ["active", "trialing", "past_due"].includes(s.status) && (
            <button
              className={button}
              disabled={busy}
              onClick={() => {
                if (confirm("Cancel at the end of the current term? Existing data will be retained."))
                  void submit(path + "cancel", { confirm: true });
              }}
            >
              Cancel at period end
            </button>
          )}
      </section>
      <UsageTrends/>
      <section id="credentials" className={panel + " scroll-mt-24"}>
        <h2 className="font-semibold">Workspace credentials and shared reviews</h2>
        <p className="text-sm">
          Each CI grant includes separate read, promotion and badge credentials. Revoking it invalidates all three.
        </p>
        {u.grants.length === 0 && <p>No active credentials.</p>}
        {u.grants.map((g) => (
          <div key={g.id} className="flex items-center justify-between flex-wrap gap-2 text-sm">
            <span className="break-all">
              {g.kind.toUpperCase()} · {g.workspaceId} · expires {date(g.expiresAt)}
            </span>
            <button
              className={button}
              disabled={busy}
              onClick={() => {
                if (confirm("Revoke access immediately?")) void submit(path + "revoke", { grantId: g.id });
              }}
            >
              Revoke
            </button>
          </div>
        ))}
      </section>
      <section id="upgrade" className={panel + " scroll-mt-24"}>
        <div className="flex flex-wrap gap-2 items-center">
          <h2 className="font-semibold mr-auto">Change plan</h2>
          <Link href="/pricing" className="text-sm underline underline-offset-4">Compare all limits</Link>
          {(["monthly", "annual"] as const).map((c) => (
            <button
              key={c}
              className={cycle === c ? primary : button}
              aria-pressed={cycle === c}
              onClick={() => setCycle(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <p className="text-sm">
          {data.testBilling
            ? "Test checkout only. No real payments."
            : data.manual
              ? "Checkout is disabled. Plan changes require administrator approval. A new request replaces your previous request."
              : "Plan changes are currently paused."}
        </p>
        {data.pending && (
          <p role="status">
            Awaiting approval · {data.pending.plan} · {data.pending.cycle}
          </p>
        )}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {data.plans.map((plan) => (
            <div key={plan.id} id={"offer-" + plan.id} className={"space-y-2 border-t pt-4 " + (plan.id === selectedPlan ? "border-white" : "border-white/15")}>
              <h3 className="font-semibold">
                {plan.name} {s.id === plan.id ? "· Current" : selectedPlan === plan.id ? "· Selected" : ""}
              </h3>
              <p className="text-xl">
                {planPrice(plan, cycle) ?? "Custom quote"}{" "}
                <span className="text-xs">{cycle}</span>
              </p>
              <p className="text-sm text-[#c0c0c0]">
                {plan.features.cloud
                  ? plan.limits.comparisons.toLocaleString() +
                    " comparisons · " +
                    plan.limits.workspaces +
                    " workspaces"
                  : "Cloud unavailable"}
                {plan.features.ci ? " · " + plan.limits.ci.toLocaleString() + " CI operations" : ""}
              </p>
              {data.manual && plan.available &&
                (plan.selfServe || plan.id === "free") &&
                (plan.id !== s.id || (plan.id !== "free" && cycle !== s.cycle)) && (
                  <button
                    className={button}
                    disabled={
                      busy ||
                      (data.pending?.plan === plan.id && data.pending?.cycle === cycle) ||
                      s.status === "suspended"
                    }
                    onClick={() => void submit(path + "request", { plan: plan.id, cycle })}
                  >
                    Request {plan.name}
                  </button>
                )}
              {data.testBilling && plan.currency === "INR" && planPrice(plan, cycle) && plan.selfServe && plan.id !== s.id && !s.managed && (
                <button
                  disabled={busy}
                  className={primary}
                  onClick={() => void submit(path + "checkout", { plan: plan.id, cycle })}
                >
                  Test checkout
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
      <section className={panel}>
        <h2 className="font-semibold">Recent saved comparisons</h2>
        {data.comparisons.length === 0 && <p>No saved cloud comparisons.</p>}
        {data.comparisons.map((d, i) => (
          <p key={i} className="text-sm font-mono">
            {date(d.generatedAt)} ·{" "}
            {Object.entries(d.summary ?? {})
              .map(([k, v]) => k + " " + v)
              .join(" · ")}
          </p>
        ))}
      </section>
      <Activity data={data} />
    </div>
  );
}
