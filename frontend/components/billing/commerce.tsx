"use client";

import { useState, type FormEvent } from "react";
import { currencies } from "@/lib/saas/prices";
import { type Administration } from "@/lib/saas/admin";
import { labels, type Resource, type Features } from "@/lib/saas/policy";
import { button, date, panel, primary, field, Quotas, Activity, useDashboard } from "./dashboard";

const path = "/api/v1/admin/commerce";
const resources = Object.keys(labels) as Resource[];
const flags = ["cloud", "ci", "promotion", "reviews"] as const;

function configuration(values: FormData) {
  const limits = Object.fromEntries(
    resources
      .filter((k) => values.get(k) !== "")
      .map((k) => [k, values.get(k) === "unlimited" ? "unlimited" : Number(values.get(k))]),
  );
  const features = Object.fromEntries(
    flags.filter((k) => values.get(k) !== "").map((k) => [k, values.get(k) === "true"]),
  );
  return { limits, features };
}
function Settings({
  source,
  custom = false,
}: {
  source: { limits: unknown; features: unknown };
  custom?: boolean;
}) {
  const limits = source.limits as Partial<Record<Resource, number | "unlimited">>;
  const features = source.features as Partial<Features>;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {resources.map((k) => (
        <label key={k} className="grid gap-1">
          {labels[k]}
          <input
            className={field}
            name={k}
            type="text"
            pattern="[0-9]+|unlimited"
            title="Enter a whole number or unlimited"
            required={!custom}
            defaultValue={limits[k]}
            placeholder={custom ? "Inherit plan" : ""}
          />
        </label>
      ))}
      {flags.map((k) => (
        <label className="grid gap-1" key={k}>
          {k} access
          <select className={field} name={k} defaultValue={features[k] === undefined ? "" : String(features[k])}>
            {custom && <option value="">Inherit plan</option>}
            <option value="true">Enabled</option>
            <option value="false">Disabled</option>
          </select>
        </label>
      ))}
    </div>
  );
}
function Approval({ label, busy }: { label: string; busy: boolean }) {
  return (
    <div className="flex gap-3 flex-wrap items-end">
      <label className="grid gap-1 grow">
        Audit reason
        <input name="reason" className={field} minLength={5} maxLength={240} required />
      </label>
      <button disabled={busy} className={button}>
        {label}
      </button>
    </div>
  );
}
export function Commerce() {
  const [params, setParams] = useState("");
  const [selected, setSelected] = useState("free");
  const [notice, setNotice] = useState("");
  const { data, message, busy, submit } = useDashboard<Administration>(path + "?" + params);
  if (!data) return message;
  const { customer: c, plans, role, events } = data;
  const owner = role === "owner";
  const current = plans.find((p) => p.id === selected);
  const update = (values: Record<string, string>) => {
    const search = new URLSearchParams(params);
    for (const [k, v] of Object.entries(values))
      if (v) search.set(k, v);
      else search.delete(k);
    setParams(search.toString());
    setNotice("");
  };
  function save(make: (f: FormData) => Record<string, unknown>) {
    return async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const payload = make(form);
      const target = String(payload.userId ?? payload.id);
      if (!confirm("Confirm " + payload.action + " for " + target + "? This action will be recorded.")) return;
      setNotice("");
      const ok = await submit(path, { ...payload, confirm: true, reason: form.get("reason") });
      if (ok) setNotice("Saved. Changes recorded in the audit log.");
    };
  }
  const sum = (outcome: string) => events.filter((e) => e.outcome === outcome).reduce((n, e) => n + e._count, 0);
  const paid = data.distribution
    .filter((d) => d.planId !== "free" && !d.complimentary && d.status === "active")
    .reduce((n, d) => n + d._count, 0);
  return (
    <div className="space-y-5 text-sm text-[#e5e5e5]">
      <h1 className="text-2xl font-semibold">
        Subscriptions <span className="font-mono text-sm text-[#c0c0c0]">/ {role}</span>
      </h1>
      <p>
        Commercial quotas · {data.quotaMode} · Usage recording {data.recording ? "on" : "off"} · Manual assignments{" "}
        {data.manual ? "on" : "paused"}
      </p>
      <div role="status" className="sticky top-16 z-10 bg-black">
        {message ?? notice}
      </div>
      <section className={panel}>
        <h2 className="font-semibold">Customers and resources</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          {Object.entries({
            Customers: data.total,
            "Active · 30 days": data.active,
            "Active paid tiers": paid,
            "Storage · MB": (data.bytes / 1000000).toFixed(2),
            "Quota denials · 30 days": events
              .filter((e) => e.outcome === "rejected" && Object.hasOwn(labels, e.resource ?? ""))
              .reduce((n, e) => n + e._count, 0),
            "Rate denials · 30 days": sum("rate"),
            "Observed overages · 30 days": sum("would_reject"),
          }).map(([k, v]) => (
            <div key={k}>
              {k}
              <p className="text-2xl font-mono">{v}</p>
            </div>
          ))}
        </div>
        <p>Test billing only. No verified revenue.</p>
        <div>
          {data.distribution.map((row, i) => (
            <p key={i}>
              {row.planId} · {row.status}
              {row.complimentary ? " · complimentary" : ""} · {row._count}
            </p>
          ))}
        </div>
        <details>
          <summary>Usage totals · 30 days</summary>
          {events.map((e, i) => (
            <p key={i}>
              {e.outcome} · {e.resource ?? "requests"} ·{" "}
              {e.outcome === "created" || e.outcome === "adjusted" ? e.total : e._count}
            </p>
          ))}
        </details>
      </section>
      <section className={panel}>
        <h2 className="font-semibold">Customer management</h2>
        {data.requests.length > 0 && (
          <div className="space-y-2">
            <h3>Plan change requests · latest 50</h3>
            {data.requests.map((r) => (
              <button
                key={r.userId}
                className={button + " w-full text-left break-all"}
                onClick={() => update({ user: r.userId })}
              >
                {r.plan} · {r.cycle} · {date(r.createdAt)} · {r.userId}
              </button>
            ))}
          </div>
        )}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const f = new FormData(event.currentTarget);
            update({ q: String(f.get("q")), plan: String(f.get("plan")), page: "", user: "" });
          }}
        >
          <input
            className={field}
            name="q"
            aria-label="Search by email or ID"
            placeholder="Email or customer ID"
          />
          <select name="plan" aria-label="Assigned plan" className={field}>
            <option value="">All plans</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button className={primary}>Search</button>
        </form>
        {data.users.map((u) => (
          <button
            key={u.id}
            type="button"
            aria-pressed={c?.id === u.id}
            className="flex w-full items-start justify-between gap-2 border-b border-white/15 p-2 text-left hover:bg-white/5 aria-pressed:bg-white/10"
            onClick={() => update({ user: u.id })}
          >
            <span className="break-all">
              {u.email}
              <small className="block font-mono">{u.id}</small>
            </span>
            <span>
              {u.subscription?.planId} · {u.subscription?.suspended ? "suspended" : u.subscription?.status}
            </span>
          </button>
        ))}
        <div className="flex gap-2">
          <button
            className={button}
            disabled={!data.page}
            onClick={() => update({ page: String(data.page - 1), user: "" })}
          >
            Previous
          </button>
          <button
            className={button}
            disabled={!data.hasMore}
            onClick={() => update({ page: String(data.page + 1), user: "" })}
          >
            Next
          </button>
        </div>
      </section>
      {c && (
        <div key={c.id} className="space-y-4">
          {c.pending && (
            <p>
              Requested plan · {c.pending.plan} · {c.pending.cycle}
            </p>
          )}
          <section className={panel}>
            <h2 className="font-semibold break-all">
              {c.id} · {c.subscription.plan} · {c.subscription.status}
            </h2>
            <p>
              {c.subscription.cycle} · {date(c.subscription.endsAt)} · {c.usage.api} requests · resets{" "}
              {date(c.usage.period.end)}
            </p>
            <Quotas data={c} />
          </section>
          {owner && (
            <section className={panel}>
              <h2>Assign or renew a plan</h2>
              <fieldset className="min-w-0 space-y-3" disabled={!data.manual}>
                <form
                  key={c.subscription.id + c.subscription.cycle}
                  className="space-y-3"
                  onSubmit={save((f) => ({
                    action: "assign",
                    userId: c.id,
                    planId: f.get("planId"),
                    cycle: f.get("cycle"),
                    status: f.get("status"),
                    complimentary: f.has("gift"),
                    days: Number(f.get("days")) || undefined,
                  }))}
                >
                  <div className="flex gap-2 flex-wrap">
                    <select className={field} name="planId" aria-label="New plan" defaultValue={c.subscription.id}>
                      {plans
                        .filter((p) => p.available)
                        .map((p) => (
                          <option value={p.id} key={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                    <select className={field} name="cycle" aria-label="Term" defaultValue={c.subscription.cycle}>
                      <option>monthly</option>
                      <option>annual</option>
                    </select>
                    <select className={field} name="status" aria-label="State">
                      {["active", "trialing", "past_due", "canceled", "expired"].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                    <input
                      name="days"
                      type="number"
                      min={1}
                      max={3650}
                      className={field}
                      placeholder="Duration in days"
                      aria-label="Duration in days"
                    />
                    <label>
                      <input name="gift" type="checkbox" /> Complimentary
                    </label>
                  </div>
                  <Approval label="Apply subscription" busy={busy} />
                </form>
                {!c.subscription.managed &&
                  c.subscription.assigned !== "free" &&
                  ["active", "trialing"].includes(c.subscription.status) && (
                    <form
                      className="space-y-2"
                      onSubmit={save((f) => ({
                        action: "expiry",
                        userId: c.id,
                        endsAt: new Date(String(f.get("expiry")) + "Z").toISOString(),
                      }))}
                    >
                      <label>
                        New expiration (UTC){" "}
                        <input
                          className={field}
                          required
                          type="datetime-local"
                          name="expiry"
                          defaultValue={
                            c.subscription.endsAt
                              ? new Date(c.subscription.endsAt).toISOString().slice(0, 16)
                              : undefined
                          }
                        />
                      </label>
                      <Approval busy={busy} label="Change expiration" />
                    </form>
                  )}
              </fieldset>
              <form
                onSubmit={save(() => ({
                  action: "suspend",
                  userId: c.id,
                  suspended: c.subscription.status !== "suspended",
                }))}
              >
                <Approval label={c.subscription.status === "suspended" ? "Reactivate" : "Suspend"} busy={busy} />
              </form>
              <details>
                <summary>Customer overrides</summary>
                <p>
                  Blank values inherit the plan. Enter unlimited for no commercial cap.{" "}
                  {c.overrides?.expiresAt && "Current overrides expire " + date(c.overrides.expiresAt)}
                </p>
                <form
                  className="space-y-3 pt-3"
                  onSubmit={save((f) => ({
                    action: "override",
                    userId: c.id,
                    ...configuration(f),
                    days: Number(f.get("days")) || undefined,
                  }))}
                >
                  <Settings custom source={c.overrides ?? { limits: {}, features: {} }} />
                  <label>
                    Expires in days{" "}
                    <input
                      className={field}
                      name="days"
                      type="number"
                      min={1}
                      max={3650}
                      placeholder="No expiry"
                    />
                  </label>
                  <Approval label="Replace overrides" busy={busy || !data.manual} />
                </form>
              </details>
              <h3>Active credentials</h3>
              {c.usage.grants.length === 0 && <p>No active grants.</p>}
              {c.usage.grants.map((g) => (
                <form
                  key={g.id}
                  className="space-y-2"
                  onSubmit={save(() => ({ action: "revoke", userId: c.id, grantId: g.id }))}
                >
                  <p className="font-mono break-all">
                    {g.kind} · {g.workspaceId} · expires {date(g.expiresAt)}
                  </p>
                  <Approval label="Revoke grant" busy={busy} />
                </form>
              ))}
            </section>
          )}
          {role !== "analyst" && (
            <section className={panel}>
              <h2>Correct current usage</h2>
              <form
                className="space-y-2"
                onSubmit={save((f) => ({
                  action: "adjust",
                  userId: c.id,
                  resource: f.get("resource"),
                  delta: Number(f.get("delta")),
                }))}
              >
                <select name="resource" className={field} aria-label="Counter">
                  <option>apiRequests</option>
                  <option>ci</option>
                  <option>comparisons</option>
                </select>
                <input
                  required
                  name="delta"
                  type="number"
                  className={field}
                  aria-label="Signed quantity"
                  placeholder="Signed quantity"
                />
                <Approval busy={busy} label="Adjust usage" />
              </form>
              <form onSubmit={save(() => ({ action: "reconcile", userId: c.id }))}>
                <Approval busy={busy || !c.testBilling} label="Reconcile test payment" />
              </form>
            </section>
          )}
          <Activity data={c} />
        </div>
      )}
      {owner && (
        <section className={panel}>
          <h2>Plan management</h2>
          <select
            className={field}
            aria-label="Plan to edit"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="">Create a custom plan</option>
          </select>
          <form
            key={selected}
            className="space-y-3"
            onSubmit={save((f) => ({
              action: "plan",
              id: f.get("id"),
              name: f.get("name"),
              durationDays: Number(f.get("durationDays")) || null,
              currency: f.get("currency"),
              monthlyPaise: Math.round(Number(f.get("monthly")) * 100),
              annualPaise: Math.round(Number(f.get("annual")) * 100),
              available: f.has("available"),
              selfServe: f.has("selfServe"),
              ...configuration(f),
            }))}
          >
            <div className="flex flex-wrap gap-3">
              <label>
                Plan ID{" "}
                <input name="id" className={field} readOnly={!!current} required defaultValue={current?.id} />
              </label>
              <label>
                Name <input name="name" className={field} required defaultValue={current?.name} />
              </label>
              <label>
                Currency{" "}
                <select name="currency" className={field} defaultValue={current?.currency ?? "INR"}>
                  {currencies.map((code) => <option key={code}>{code}</option>)}
                </select>
              </label>
              <label>
                Monthly price{" "}
                <input
                  name="monthly"
                  className={field}
                  type="number"
                  required
                  min={0}
                  step="0.01" max={1000000}
                  defaultValue={current ? current.monthlyPaise / 100 : undefined}
                />
              </label>
              <label>
                Annual price{" "}
                <input
                  name="annual"
                  className={field}
                  type="number"
                  required
                  min={0}
                  step="0.01" max={1000000}
                  defaultValue={current ? current.annualPaise / 100 : undefined}
                />
              </label>
            </div>
            <p className="text-sm text-[#c0c0c0]">
              Enter the full monthly and yearly totals in the selected currency. Changing currency does not convert amounts.
              Use zero for both prices on a paid plan to accept quote requests. Free always stays free.
            </p>
            <label>
              Fixed term in days (manual only){" "}
              <input
                name="durationDays"
                type="number"
                min={1}
                max={3650}
                className={field}
                defaultValue={current?.durationDays ?? ""}
                placeholder="Use billing cycle"
              />
            </label>
            <p>
              Enter a whole number or unlimited. Document and storage limits use bytes. Technical safety limits
              still apply.
            </p>
            <Settings source={current ?? plans[0]} />
            <label>
              <input name="available" type="checkbox" defaultChecked={current?.available} /> Available for
              assignment{" "}
            </label>
            <label>
              <input name="selfServe" type="checkbox" defaultChecked={current?.selfServe} /> List publicly and accept upgrade requests
            </label>
            <Approval label="Save plan" busy={busy} />
          </form>
        </section>
      )}
      {role !== "analyst" && (
        <section className={panel}>
          <h2>Recent test payment events</h2>
          {data.payments.map((p, i) => (
            <p key={i} className="break-all">
              {date(p.occurredAt)} · {p.userId} · {p.eventType} · {p.invoice}
            </p>
          ))}
          {!data.payments.length && <p>No events recorded.</p>}
        </section>
      )}
      <section className={panel}>
        <h2>Administrative audit trail</h2>
        {data.auditLog.map((e, i) => (
          <p key={i} className="break-all text-xs font-mono">
            {date(e.createdAt)} · {e.actorId} · {e.action} · {e.target} {e.reason && "· " + e.reason}
          </p>
        ))}
      </section>
    </div>
  );
}
