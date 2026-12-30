"use client";
import { useEffect, useState } from "react";
import { api, KeyForm } from "./tools";
import {
  actions,
  providers,
  modelKey,
  usd,
  type Policy,
  type Limits,
  type Model,
  type Adjustment,
} from "@/lib/intelligence/shared";
import "./surface.css";
import { Spinner } from "@/components/ui/spinner";
type Row = Record<string, string | number | boolean | null>;
type Data = {
  server: boolean;
  summary: Row[];
  distribution: Row[];
  keys: Row[];
  override: Adjustment | null;
  history: Row[];
  settings: Policy;
};
const url = "/api/v1/admin/ai";
function Table({ rows }: { rows: Row[] }) {
  return rows.length ? (
    <div className="ai-table">
      <table>
        <thead>
          <tr>
            {Object.keys(rows[0]).map((h) => (
              <th key={h}>{h.replace("_count", "requests")}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {Object.values(row).map((v, k) => (
                <td key={k}>{v == null ? "—" : String(v)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>No records yet.</p>
  );
}
function Num({ label, n, change }: { label: string; n: number; change: (v: number) => void }) {
  return (
    <label>
      {label}
      <input type="number" min="0" value={n} onChange={(e) => change(Number(e.target.value))} />
    </label>
  );
}
function Plan({ v, set, models }: { v: Limits; set: (l: Limits) => void; models: Model[] }) {
  return (
    <>
      <div className="ai-fields">
        {(["monthly", "daily", "budget", "maxInput", "maxOutput", "turns"] as const).map((key, i) => (
          <Num
            key={key}
            label={
              [
                "Monthly credits",
                "Daily requests",
                "Customer cap · µUSD",
                "Input limit",
                "Output limit",
                "Previous questions",
              ][i]
            }
            n={v[key]}
            change={(n) => set({ ...v, [key]: n })}
          />
        ))}
      </div>
      <label>
        <input type="checkbox" checked={v.byok} onChange={(e) => set({ ...v, byok: e.target.checked })} /> Allow
        BYOK
      </label>
      <div className="ai-row">
        {models.map(modelKey).map((key, i) => (
          <button
            key={i}
            aria-pressed={v.models.includes(key)}
            onClick={() =>
              set({
                ...v,
                models: v.models.includes(key) ? v.models.filter((m) => m !== key) : [...v.models, key],
              })
            }
          >
            {key}
          </button>
        ))}
      </div>
      <div className="ai-row">
        {actions.map((a) => (
          <button
            key={a}
            aria-pressed={v.actions.includes(a)}
            onClick={() =>
              set({
                ...v,
                actions: v.actions.includes(a) ? v.actions.filter((x) => x !== a) : [...v.actions, a],
              })
            }
          >
            {a}
          </button>
        ))}
      </div>
    </>
  );
}
const fresh: Adjustment = { disabled: false, credits: 0, limits: {} };
export default function Dashboard() {
  const [data, load] = useState<Data>(),
    [p, set] = useState<Policy>(),
    [reason, note] = useState(""),
    [message, say] = useState(""),
    [tier, plan] = useState("free");
  const [customer, search] = useState(""),
    [selected, target] = useState(""),
    [override, adjust] = useState(fresh);
  async function refresh(id = "") {
    try {
      const d: Data = await api(url + "?customer=" + encodeURIComponent(id));
      load(d);
      set(d.settings);
      target(id);
      adjust(d.override ?? fresh);
    } catch {
      say("Owner access or database configuration unavailable.");
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function save(edit: object, title: string) {
    if (reason.trim().length < 8) {
      say("Enter an audit reason of at least eight characters.");
      return "Reason required.";
    }
    if (!confirm(title + "? This change is recorded.")) return "Cancelled.";
    try {
      const result = await api(url, { edit, confirm: true, reason });
      note("");
      say("Operation complete.");
      await refresh(selected);
      return "Complete. " + (result.available ?? []).join(", ");
    } catch (e) {
      say((e as Error).message);
      return "Update failed.";
    }
  }
  if (!p || !data) {
    return (
      <p role="status" className="ui-spinner-inline">
        {!message && <Spinner variant="grid" size={16} />}
        <span>{message || "Loading Intelligence policy…"}</span>
      </p>
    );
  }
  const update = (i: number, fields: Partial<Model>) =>
    set({ ...p, models: p.models.map((m, j) => (i === j ? { ...m, ...fields } : m)) });
  const customerSave = (reset: boolean) =>
    save(
      {
        type: "customer",
        userId: selected,
        data: { limits: override.limits, disabled: override.disabled, credits: override.credits },
        reset,
      },
      (reset ? "Reset request counters for " : "Apply changes to ") + selected,
    );
  return (
    <main className="ai-ui ai-admin">
      <div className="ai-meta">OWNER / INTELLIGENCE</div>
      <h1>AI operations</h1>
      <p>
        Server gate {data.server ? "on" : "off"} · policy {p.enabled ? "on" : "off"} · UTC periods · no
        conversation content
      </p>
      <section>
        <div className="ai-fields">
          {Object.entries(data.summary[0]).map(([key, value]) => (
            <div key={key} className="ai-stat">
              {(
                {
                  cost: "Estimated platform cost",
                  held: "Pending maximum",
                  latency: "Mean duration · ms",
                  month: "Month",
                  today: "Today",
                  requests: "All requests",
                } as Record<string, string>
              )[key] ?? key}
              <b>{value === null ? "—" : key === "cost" || key === "held" ? usd(Number(value)) : value}</b>
            </div>
          ))}
        </div>
        <h3>Provider health &amp; monthly usage</h3>
        <Table rows={data.distribution} />
      </section>
      <section>
        <h2>Spending controls</h2>
        <p>
          Budgets use microdollars (1 USD = 1,000,000 µUSD). Zero blocks platform funding. Emergency disable
          blocks new requests immediately and terminates active streams at the next checkpoint.
        </p>
        <div className="ai-row">
          <label>
            <input
              type="checkbox"
              checked={p.enabled}
              onChange={(e) => set({ ...p, enabled: e.target.checked })}
            />{" "}
            Enable external AI
          </label>
          <button onClick={() => void save({ type: "disable" }, "Disable all new external AI requests")}>
            Emergency disable
          </button>
        </div>
        <div className="ai-fields">
          {(["daily", "monthly", "concurrency", "tokenCap"] as const).map((key, i) => (
            <Num
              key={key}
              label={["Global daily", "Global monthly", "Concurrent runs", "Tokens / request"][i]}
              n={p[key]}
              change={(v) => set({ ...p, [key]: v })}
            />
          ))}
        </div>
        <h3>Provider monthly caps</h3>
        <div className="ai-fields">
          {providers.map((key) => (
            <Num
              key={key}
              label={key}
              n={p.providerLimits[key] ?? 0}
              change={(v) => set({ ...p, providerLimits: { ...p.providerLimits, [key]: v } })}
            />
          ))}
        </div>
      </section>
      <section>
        <h2>Approved models</h2>
        <p>
          Use the exact provider ID and verified upper-bound USD rates per million tokens. Blank prices allow
          only customer funding.
        </p>
        {p.models.map((m, i) => (
          <div className="ai-fields" key={i}>
            <label>
              Provider
              <select
                value={m.provider}
                onChange={(e) => update(i, { provider: e.target.value as Model["provider"] })}
              >
                {providers.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Model ID
              <input value={m.model} onChange={(e) => update(i, { model: e.target.value })} />
            </label>
            {(["input", "output"] as const).map((k) => (
              <label key={k}>
                {k} · USD / M
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={m[k] ?? ""}
                  onChange={(e) => update(i, { [k]: e.target.value ? Number(e.target.value) : null })}
                />
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={m.enabled}
                onChange={(e) => update(i, { enabled: e.target.checked })}
              />{" "}
              Enabled
            </label>
            <button
              onClick={() =>
                set({
                  ...p,
                  models: p.models.filter((_, j) => i !== j),
                  fallbackModel: p.fallbackModel === modelKey(m) ? "" : p.fallbackModel,
                  defaultModel: p.defaultModel === modelKey(m) ? "" : p.defaultModel,
                })
              }
            >
              Remove
            </button>
          </div>
        ))}
        <div className="ai-row">
          <button
            onClick={() =>
              set({
                ...p,
                models: [
                  ...p.models,
                  { provider: "OpenAI", model: "", enabled: false, input: null, output: null },
                ],
              })
            }
          >
            Add model
          </button>
          <label>
            Preferred model{" "}
            <select value={p.defaultModel} onChange={(e) => set({ ...p, defaultModel: e.target.value })}>
              <option value="">None</option>
              {p.models.map((m, i) => (
                <option key={i}>{modelKey(m)}</option>
              ))}
            </select>
          </label>
          <label>
            Offer on failure{" "}
            <select
              value={p.fallbackModel ?? ""}
              onChange={(e) => set({ ...p, fallbackModel: e.target.value })}
            >
              <option value="">None</option>
              {p.models.map((m, i) => (
                <option key={i}>{modelKey(m)}</option>
              ))}
            </select>
          </label>
        </div>
        <h3>Platform credentials</h3>
        <Table rows={data.keys} />
        <KeyForm onSubmit={(d) => save({ type: "credential", data: d }, "Run platform credential operation")} />
      </section>
      <section>
        <h2>Plan allowances</h2>
        <div className="ai-row">
          {Object.keys(p.plans).map((t) => (
            <button key={t} aria-pressed={tier === t} onClick={() => plan(t)}>
              {t}
            </button>
          ))}
        </div>
        <Plan
          models={p.models}
          v={p.plans[tier]}
          set={(l) => set({ ...p, plans: { ...p.plans, [tier]: l } })}
        />
      </section>
      <section>
        <h2>Customer permissions</h2>
        <div className="ai-row">
          <input
            aria-label="User ID"
            placeholder="Auth.js user ID"
            value={customer}
            onChange={(e) => search(e.target.value)}
          />
          <button onClick={() => void refresh(customer)}>Load history</button>
        </div>
        {selected && (
          <>
            <code>{selected}</code>
            <Table rows={data.history} />
            <div className="ai-check-stack">
              <label>
                <input
                  type="checkbox"
                  checked={override.disabled}
                  onChange={(e) => adjust({ ...override, disabled: e.target.checked })}
                />
                <span>Disable external access</span>
              </label>
              <Num
                label="Additional monthly credits"
                n={override.credits}
                change={(credits) => adjust({ ...override, credits })}
              />
              <label>
                <input
                  type="checkbox"
                  checked={!!Object.keys(override.limits).length}
                  onChange={(e) => adjust({ ...override, limits: e.target.checked ? p.plans[tier] : {} })}
                />
                <span>Custom allowances (start from selected plan)</span>
              </label>
            </div>
            {!!Object.keys(override.limits).length && (
              <Plan
                models={p.models}
                v={{ ...p.plans[tier], ...override.limits }}
                set={(limits) => adjust({ ...override, limits })}
              />
            )}
            <div className="ai-row">
              <button onClick={() => void customerSave(false)}>Apply customer settings</button>
              <button onClick={() => void customerSave(true)}>Apply &amp; reset credits</button>
            </div>
          </>
        )}
      </section>
      <div className="ai-save">
        <label>
          Audit reason for next action
          <input
            maxLength={180}
            value={reason}
            onChange={(e) => note(e.target.value)}
            placeholder="Required · never include secrets"
          />
        </label>
        <div className="ai-row">
          <button
            className="ai-primary"
            onClick={() => void save({ type: "policy", data: p }, "Save model, budget and plan policies")}
          >
            Save policy
          </button>
          <span role="status">{message}</span>
        </div>
      </div>
    </main>
  );
}
