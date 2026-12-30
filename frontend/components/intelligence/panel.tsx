"use client";
import { useEffect, useState, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { X, Maximize2, Minimize2, PanelRightClose } from "lucide-react";
import type { Finding } from "@/lib/driftmap/presentation";
import type { ContractDirection } from "@/lib/contract/types";
import { prepare } from "@/lib/intelligence/context";
import { Spinner } from "@/components/ui/spinner";
import { adapter, local } from "@/lib/intelligence/local";
import {
  actions,
  languages,
  audiences,
  frameworks,
  cost,
  modelKey,
  prompt,
  maxInput,
  safeQuestion,
  usd,
  type Selection,
  type Settings,
  type Action,
} from "@/lib/intelligence/shared";
import { Answer, api, Copy, download, KeyForm } from "./tools";
import "./surface.css";

interface Props {
  finding: Finding | null;
  findings: Finding[];
  direction: ContractDirection;
  label: string;
  signedIn: boolean;
  initial: string;
  close: () => void;
}
type Turn = { text: string; label: string; question: string; usage?: string; selection: Selection };
function initialTask(q: string): Action {
  return q.includes("migration")
    ? "Generate Migration"
    : q.includes("test")
      ? "Generate Tests"
      : q.includes("affected")
        ? "Analyze Impact"
        : q.includes("fix")
          ? "Suggest Fix"
          : "Explain";
}
export default function Intelligence({
  finding: f,
  findings,
  direction,
  label,
  signedIn,
  initial,
  close,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [full, expand] = useState(false),
    [collapsed, collapse] = useState(false),
    [width, resize] = useState(526);
  const ordered = useMemo(() => [f, ...findings.filter((x) => x !== f).slice(0, 11)], [f, findings]);
  const context = useMemo(() => prepare(findings, f, direction), [findings, f, direction]);
  const [settings, set] = useState<Settings>(),
    [error, fail] = useState(""),
    [busy, start] = useState(false),
    [stream, write] = useState("");
  const [history, retain] = useState(true),
    [turns, update] = useState<Turn[]>([]),
    [idx, pick] = useState(0);
  const [model, choose] = useState(""),
    [byok, fund] = useState(false),
    [confirming, preview] = useState(false),
    [share, include] = useState(false);
  const [sel, select] = useState<Selection>({
    action: initialTask(initial),
    language: "TypeScript",
    audience: "Developer",
    framework: "Vitest",
    question: initial,
  });
  const request = useRef<AbortController | null>(null);
  const current = turns[idx];
  const chosen = settings?.models.find((m) => modelKey(m) === model);
  const previous = useMemo(
    () =>
      share && history && settings?.limits.turns
        ? turns
            .filter((t) => t.question && safeQuestion(t.question))
            .map((t) => t.question)
            .slice(-settings.limits.turns)
        : [],
    [share, history, settings, turns],
  );
  const outbound = useMemo(() => prompt(context, sel, previous), [context, sel, previous]);
  const input = maxInput(outbound),
    output = settings?.limits.maxOutput ?? 0;
  async function refresh() {
    try {
      set(await api("/api/v1/ai"));
    } catch {
      fail("Provider settings unavailable. Local Analysis still works.");
    }
  }
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (!collapsed) el.showModal();
    return () => {
      el.close();
    };
  }, [collapsed]);
  useEffect(() => {
    if (signedIn) void refresh();
    return () => request.current?.abort();
  }, [signedIn]);
  function save(turn: Turn) {
    const next = history ? [...turns, turn].slice(-12) : [turn];
    update(next);
    pick(next.length - 1);
  }
  function reset() {
    request.current?.abort();
    include(false);
    update([]);
    pick(0);
    preview(false);
    write("");
    fail("");
    select({ ...sel, question: "" });
  }
  async function run(approved = false) {
    if (!f || busy) return;
    fail("");
    if (!model) {
      save({
        question: sel.question,
        text: local(f, findings, context, sel),
        label: "Local Analysis",
        selection: sel,
      });
      return;
    }
    if (!chosen || !settings?.enabled || !settings.limits.actions.includes(sel.action))
      return fail("This capability is unavailable. Switch to Local Analysis.");
    if (!safeQuestion(sel.question))
      return fail("Remove identifiers, links or sensitive text from your question.");
    if (
      !settings.monthly ||
      !settings.daily ||
      input > settings.limits.maxInput ||
      input + output > settings.tokenCap
    )
      return fail("Check remaining allowance and token limits.");
    if (
      byok
        ? !settings.keys.some((k) => k.enabled && k.provider === chosen.provider)
        : !settings.funded.includes(chosen.provider) || cost(chosen, input, output) === null
    )
      return fail("Funding is unavailable. Check the provider, price or key.");
    if (!approved) {
      preview(true);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    start(true);
    write("");
    preview(false);
    try {
      const r = await fetch("/api/v1/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          id: crypto.randomUUID(),
          quote: { output, inputRate: chosen.input, outputRate: chosen.output },
          model,
          byok,
          context,
          selection: sel,
          previous,
          consent: true,
        }),
      });
      if (!r.ok || !r.body) {
        const body = (await r.json().catch(() => ({}))) as { error?: string };
        throw Error(body.error ?? "Unavailable");
      }
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "",
        text = "",
        done = false;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += chunk.value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          if (!line.trim()) continue;
          const msg = JSON.parse(line);
          if (msg.error) throw Error(msg.error);
          if (msg.text) {
            text += msg.text + "\n\n";
            write(text);
          }
          if (msg.result) {
            const u = msg.result;
            done = true;
            save({
              question: sel.question,
              text,
              label: model,
              selection: sel,
              usage:
                (u.inputTokens ?? "?") +
                " in · " +
                (u.outputTokens ?? "?") +
                " out · " +
                usd(u.costMicros) +
                " estimated" +
                (u.state === "unknown" ? " · full reservation held" : ""),
            });
          }
        }
      }
      if (!done) throw Error("Stream interrupted. Check usage before retrying.");
    } catch (e) {
      fail(
        controller.signal.aborted
          ? "Stopped. An attempted call can still consume credit."
          : (e as Error).message,
      );
    } finally {
      start(false);
      write("");
      request.current = null;
      void refresh();
    }
  }
  function change(patch: Partial<Selection>) {
    fail("");
    preview(false);
    select({ ...sel, ...patch });
  }
  const answer = current?.text ?? "";
  const showLocal = !answer && !busy && f && !model;
  const displayed = useMemo(
    () => (busy ? stream : showLocal ? local(f, findings, context, sel) : answer),
    [busy, stream, showLocal, f, findings, context, sel, answer],
  );
  return createPortal(
    collapsed ? (
      <button className="ai-reopen" onClick={() => collapse(false)}>
        Resume Intelligence
      </button>
    ) : (
      <dialog
        ref={dialog}
        aria-label="DriftMap Intelligence"
        className={"ai-ui ai-panel" + (full ? " ai-wide" : "")}
        style={{ width: full ? "100%" : width }}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !busy && !confirming) {
            e.preventDefault();
            void run();
          }
        }}
      >
        {!full && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Panel width"
            aria-valuemin={390}
            aria-valuemax={980}
            aria-valuenow={width}
            tabIndex={0}
            className="ai-resize"
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                resize(Math.min(980, Math.max(390, innerWidth - e.clientX)));
            }}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight"].includes(e.key))
                resize(Math.min(980, Math.max(390, width + (e.key === "ArrowLeft" ? 32 : -32))));
            }}
          />
        )}
        <header className="ai-row">
          <h2>DriftMap Intelligence</h2>
          <button aria-label="Collapse" onClick={() => collapse(true)}>
            <PanelRightClose />
          </button>
          <button aria-label="Full screen" onClick={() => expand(!full)}>
            {full ? <Minimize2 /> : <Maximize2 />}
          </button>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        <div className="ai-scroll">
          <div className="ai-meta">
            {label} · {direction}
          </div>
          {f ? (
            <>
              <h3 className="ai-pointer">
                <span data-level={f.severity}>{f.severity}</span> {f.pointer || "/"}
              </h3>
              <details>
                <summary>Evidence · {findings.length} findings</summary>
                {context.evidence.map((v, i) => (
                  <p key={v.id}>
                    <code>
                      {v.id} · {ordered[i]?.pointer}
                    </code>{" "}
                    · {v.kind} · {v.rule}
                  </p>
                ))}
                <pre>{JSON.stringify(context, null, 2)}</pre>
              </details>
            </>
          ) : (
            <p>Compare a pair of contracts and select a finding to start.</p>
          )}
          <fieldset disabled={busy}>
            <div className="ai-row">
              <select
                aria-label="Processing"
                value={model}
                onChange={(e) => {
                  fail("");
                  include(false);
                  choose(e.target.value);
                  pick(-1);
                  preview(false);
                  fund(false);
                }}
              >
                <option value="">Local Analysis</option>
                {settings?.enabled &&
                  settings.models.map((m) => (
                    <option key={modelKey(m)} value={modelKey(m)}>
                      {modelKey(m)}
                      {settings.defaultModel === modelKey(m) ? " · preferred" : ""}
                    </option>
                  ))}
              </select>
              {model && (
                <select
                  aria-label="Funding"
                  value={byok ? "key" : "platform"}
                  onChange={(e) => {
                    fund(e.target.value === "key");
                    preview(false);
                  }}
                >
                  <option value="platform">Platform credits</option>
                  {settings?.limits.byok && <option value="key">My key</option>}
                </select>
              )}
            </div>
            {settings && (
              <div className="ai-meta">
                AI credits · {settings.monthly} left this month · {settings.daily} today
              </div>
            )}
            <details>
              <summary>Providers &amp; privacy</summary>
              <p>
                Local Analysis uses rules in this browser. External processing is optional. Responses are
                advisory. Close the panel to discard the conversation.
              </p>
              {!signedIn ? (
                <p>Sign in to check external model access.</p>
              ) : !settings?.enabled ? (
                <p>External AI is disabled. No model calls are made.</p>
              ) : (
                <p>
                  Approved models · {settings.models.map(modelKey).join(", ") || "None"} · Default{" "}
                  {settings.defaultModel || "none"}. Platform keys enabled for{" "}
                  {settings.funded.join(", ") || "none"}.
                </p>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={history}
                  onChange={(e) => {
                    retain(e.target.checked);
                    reset();
                  }}
                />{" "}
                Keep up to 12 answers in this open panel
              </label>
              {settings?.keys.map((k) => (
                <p key={k.provider}>
                  {k.provider} · •••• · {k.enabled ? "tested" : "disabled"} · {k.testedAt.slice(0, 10)}
                </p>
              ))}
              {settings &&
                ((settings.limits.byok &&
                  settings.models.some((m) => !["Compatible", "Local"].includes(m.provider))) ||
                  settings.keys.length > 0) && (
                  <>
                    <h3>Bring your own key</h3>
                    <p>
                      Hosted providers only. You pay the provider. Request allowances still apply. Keys are
                      encrypted on the server.
                    </p>
                    <KeyForm
                      allowed={[
                        ...settings.models.map((m) => m.provider),
                        ...settings.keys.map((k) => k.provider),
                      ]}
                      onSubmit={async (data) => {
                        const r = await api("/api/v1/ai", data);
                        await refresh();
                        return "Updated. " + r.available.join(", ");
                      }}
                    />
                  </>
                )}
            </details>
            <div className="ai-actions">
              {actions.map((a) => (
                <button
                  key={a}
                  aria-pressed={sel.action === a}
                  onClick={() => {
                    change({ action: a, question: "" });
                    pick(-1);
                  }}
                >
                  {a}
                </button>
              ))}
            </div>
            {["Generate Migration", "Suggest Fix"].includes(sel.action) && (
              <select
                aria-label="Language"
                value={sel.language}
                onChange={(e) => {
                  change({ language: e.target.value as Selection["language"] });
                  pick(-1);
                }}
              >
                {languages.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            )}
            {sel.action === "Generate Tests" && (
              <select
                aria-label="Framework"
                value={sel.framework}
                onChange={(e) => {
                  change({ framework: e.target.value as Selection["framework"] });
                  pick(-1);
                }}
              >
                {frameworks.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            )}
            {sel.action === "Release Report" && (
              <select
                aria-label="Audience"
                value={sel.audience}
                onChange={(e) => {
                  change({ audience: e.target.value as Selection["audience"] });
                  pick(-1);
                }}
              >
                {audiences.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            )}
          </fieldset>
          {turns.length > 0 && (
            <div className="ai-row">
              <select
                disabled={busy}
                aria-label="Conversation history"
                value={idx}
                onChange={(e) => {
                  const i = Number(e.target.value);
                  pick(i);
                  if (i >= 0) change(turns[i].selection);
                }}
              >
                <option value={-1}>New response</option>
                {turns.map((t, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {t.selection.action} · {t.label}
                  </option>
                ))}
              </select>
              <button disabled={busy} onClick={reset}>
                Clear
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  change({ question: "" });
                  pick(-1);
                  include(false);
                }}
              >
                New
              </button>
            </div>
          )}
          {busy && (
            <p role="status" className="ui-spinner-inline">
              <Spinner variant="wave" size={14} />
              <span>Generating with {model}…</span>
            </p>
          )}
          {displayed && (
            <article>
              <div className="ai-meta">
                {busy ? model : showLocal ? "Local Analysis · deterministic" : current?.label} ·{" "}
                {current?.usage ?? "Advisory"}
              </div>
              {current?.question && <blockquote>{current.question}</blockquote>}
              <Answer text={displayed} />
              {!busy && (
                <>
                  <div className="ai-row">
                    <Copy value={displayed} />
                    {["md", "json", "txt"].map((ext) => (
                      <button
                        key={ext}
                        onClick={() =>
                          download(
                            ext === "json"
                              ? JSON.stringify({ context, report: displayed }, null, 2)
                              : ext === "txt"
                                ? displayed.replace(/^## |^```.*$/gm, "")
                                : displayed,
                            "driftmap." + ext,
                          )
                        }
                      >
                        {ext.toUpperCase()}
                      </button>
                    ))}
                    <button onClick={() => window.print()}>Print / PDF</button>
                  </div>
                  {(current?.selection.action ?? sel.action) === "Generate Migration" && f && (
                    <details>
                      <summary>Before / after · adapter</summary>
                      <div className="ai-compare">
                        <pre>
                          Before · {f.toType}
                          {"\n"}
                          {sel.language === "Python" ? "return candidate" : "return candidate;"}
                        </pre>
                        <pre>
                          After · {f.fromType}
                          {"\n"}
                          {adapter(sel.language, f)}
                        </pre>
                      </div>
                    </details>
                  )}
                </>
              )}
            </article>
          )}
        </div>
        <footer>
          {error && <p role="alert">{error}</p>}
          {error &&
            model &&
            settings?.enabled &&
            settings.fallbackModel &&
            settings.fallbackModel !== model &&
            !busy && (
              <button
                onClick={() => {
                  choose(settings.fallbackModel!);
                  fail("");
                  preview(false);
                  pick(-1);
                  include(false);
                }}
              >
                Switch to {settings.fallbackModel} · review again
              </button>
            )}
          {confirming && chosen && (
            <div className="ai-review">
              <h3>Review external request</h3>
              <p>
                {settings?.monthly} credits left this month · {settings?.daily} today · one credit per attempt
              </p>
              <p>
                {model} · {byok ? "Your key" : "Platform"} · up to {input} input + {output} output tokens ·{" "}
                {usd(cost(chosen, input, output))} maximum estimate
              </p>
              <p>
                Field names are aliased. Your question goes as written. Remove personal information. Provider
                processing and retention terms apply. Regeneration costs another request.
              </p>
              <label>
                <input type="checkbox" checked={share} onChange={(e) => include(e.target.checked)} /> Include
                previous eligible questions
              </label>
              <pre>{outbound}</pre>
            </div>
          )}
          {!confirming && (
            <textarea
              aria-label="Question"
              maxLength={500}
              rows={2}
              placeholder={
                model
                  ? "Ask about this finding. No sensitive data."
                  : "Local rules · ask about impact, fixes or tests"
              }
              value={sel.question}
              onChange={(e) => change({ question: e.target.value })}
              disabled={busy}
            />
          )}
          <div className="ai-row">
            {busy ? (
              <button onClick={() => request.current?.abort()}>Stop generation</button>
            ) : (
              <>
                {confirming && <button onClick={() => preview(false)}>Cancel</button>}
                <small>{model ? "Explicit consent required" : "On device · no upload"}</small>
                <button className="ai-primary" disabled={!f} onClick={() => void run(confirming)}>
                  {confirming ? "Agree & send" : model ? "Review request" : current ? "Regenerate" : "Analyze"}
                </button>
              </>
            )}
          </div>
        </footer>
      </dialog>
    ),
    document.body,
  );
}
