"use client";
import { useState, useRef, useEffect, useMemo } from "react";
import type { ContractSnapshot, ContractDirection } from "@/lib/contract/types";
import type { Analysis } from "./analysis";
import "./studio.css";
import dynamic from "next/dynamic";
const Graphql = dynamic(() => import("./graphql-panel"));
const Reports = dynamic(() => import("./reports"));
const Playground = dynamic(() => import("./playground"));
const Graph = dynamic(() => import("./graph"));
import Timeline from "./timeline";
type Props = {
  cloud: boolean;
  snapshots: ContractSnapshot[];
  baseline: ContractSnapshot | null;
  candidate: ContractSnapshot | null;
  direction: ContractDirection;
  save: (s: ContractSnapshot, notes?: string) => Promise<void>;
  onClose: () => void;
};
export default function Studio({
  snapshots,
  cloud,
  baseline,
  candidate,
  direction,
  onClose,
  save,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [first, left] = useState(baseline?.id ?? ""),
    [second, right] = useState(candidate?.id ?? "");
  const [links, declare] = useState("");
  const [tab, go] = useState("Compare");
  const a = snapshots.find((s) => s.id === first),
    b = snapshots.find((s) => s.id === second);
  const [result, set] = useState<Analysis>(),
    [error, fail] = useState("");
  useEffect(() => {
    const dlg = ref.current!;
    dlg.showModal();
    return () => dlg.close();
  }, []);
  useEffect(() => {
    set(undefined);
    fail("");
    if (!a || !b) return;
    const worker = new Worker(new URL("./analysis.worker.ts", import.meta.url));
    worker.onmessage = (e) => {
      set(e.data.result);
      fail(e.data.error ?? "");
      worker.terminate();
    };
    worker.onerror = () => {
      fail("Local comparison unavailable. Reload and try again.");
      worker.terminate();
    };
    worker.postMessage([a.contract, b.contract, direction]);
    return () => worker.terminate();
  }, [a, b, direction]);
  return (
    <dialog
      className="studio"
      aria-label="Contract studio"
      ref={ref}
      onCancel={onClose}
    >
      <header>
        <strong>Contract studio</strong>
        <span>
          Local analysis · {tab === "GraphQL" ? "GraphQL schema" : direction}
        </span>
        <button onClick={onClose}>Close</button>
      </header>
      <nav>
        {cloud && <a href="/team">Team reviews ↗</a>}
        {[
          "Compare",
          "Time machine",
          "Impact",
          "Playground",
          "Reports",
          "GraphQL",
        ].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => go(t)}>
            {t}
          </button>
        ))}
      </nav>
      <main>
        {tab === "GraphQL" ? (
          <Graphql Viewer={Explore} />
        ) : (
          <>
            {(tab === "Compare" || tab === "Reports" || tab === "Impact") && (
              <div className="tools versions">
                {[first, second].map((id, i) => (
                  <label key={i}>
                    {i ? "Candidate" : "Baseline"}{" "}
                    <select
                      value={id}
                      onChange={(e) => (i ? right : left)(e.target.value)}
                    >
                      <option value="">Choose snapshot</option>
                      {snapshots.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.versionLabel} · {s.createdAt.slice(0, 10)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
            {tab === "Reports" &&
              (result && a && b ? (
                <Reports
                  key={first + second}
                  a={a}
                  b={b}
                  result={result}
                  links={links}
                  cloud={cloud}
                />
              ) : (
                <p>Select two saved versions.</p>
              ))}
            {tab === "Playground" && (
              <Playground
                key={second}
                initial={b && "kind" in b.contract ? b.contract : undefined}
              />
            )}
            {tab === "Impact" &&
              (result ? (
                <Graph result={result} text={links} update={declare} />
              ) : (
                <p>Select two snapshots to inspect impact.</p>
              ))}
            {tab === "Time machine" && (
              <Timeline
                snapshots={snapshots}
                direction={direction}
                save={save}
                choose={(a, b) => {
                  left(a);
                  right(b);
                  go("Compare");
                }}
              />
            )}
            {error && <p role="alert">{error}</p>}
            {tab === "Compare" &&
              (result ? (
                <Explore key={first + second} result={result} />
              ) : (
                !error && (
                  <p role="status">
                    {a && b
                      ? "Comparing contracts…"
                      : "Save two snapshots in this workspace to compare them."}
                  </p>
                )
              ))}
          </>
        )}
      </main>
    </dialog>
  );
}
function Explore({ result }: { result: Analysis }) {
  const [q, search] = useState(""),
    [severity, filter] = useState(""),
    [all, toggle] = useState(false);
  const [view, mode] = useState("Split"),
    [cursor, select] = useState(0),
    [scroll, offset] = useState(0);
  const [collapsed, fold] = useState<string[]>([]);
  const table = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const matching = result.rows.filter(
      (r) =>
        (all || r.severity !== "unchanged") &&
        (!severity || r.severity === severity) &&
        r.pointer.toLowerCase().includes(q.toLowerCase()),
    );
    if (view !== "Tree") return matching;
    const paths = new Set(matching.map((r) => r.pointer));
    const added: typeof matching = [];
    for (const r of matching) {
      let p = r.pointer;
      while (p.lastIndexOf("/") > 0) {
        p = p.slice(0, p.lastIndexOf("/"));
        if (paths.has(p)) break;
        paths.add(p);
        added.push({
          ...r,
          pointer: p,
          severity: "branch",
          title: "Group",
          left: "",
          right: "",
          explanation: "",
          fix: "",
        });
      }
    }
    return matching
      .concat(added)
      .sort((x, y) => x.pointer.localeCompare(y.pointer))
      .filter((r) => !collapsed.some((p) => r.pointer.startsWith(p + "/")));
  }, [q, severity, all, result, view, collapsed]);
  const index = Math.min(cursor, rows.length - 1),
    row = rows[index];
  const start = Math.max(0, Math.floor(scroll / 44) - 2);
  function jump(i: number) {
    if (!rows.length) return;
    const n = (i + rows.length) % rows.length;
    select(n);
    table.current?.scrollTo(0, 44 * n);
  }
  function reset() {
    select(0);
    offset(0);
    table.current?.scrollTo(0, 0);
  }
  return (
    <>
      <p>
        <strong>
          Compatibility {result.score ?? "N/A"}
          {result.score !== null ? "/100" : ""}
        </strong>{" "}
        · {result.formula}
      </p>
      <div className="tools">
        {["Split", "Unified", "Tree"].map((v) => (
          <button
            key={v}
            aria-pressed={view === v}
            onClick={() => {
              mode(v);
              reset();
            }}
          >
            {v}
          </button>
        ))}
        <input
          type="search"
          aria-label="Find path"
          placeholder="Find path"
          value={q}
          onChange={(e) => {
            search(e.target.value);
            reset();
          }}
        />
        <select
          aria-label="Severity"
          value={severity}
          onChange={(e) => {
            filter(e.target.value);
            reset();
          }}
        >
          {["", "breaking", "warning", "safe", "info"].map((s) => (
            <option key={s} value={s}>
              {s || "All severities"}
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={all}
            onChange={() => {
              toggle(!all);
              reset();
            }}
          />{" "}
          Unchanged
        </label>
        <button onClick={() => jump(index - 1)}>Previous</button>
        <button onClick={() => jump(index + 1)}>Next</button>
      </div>
      <div className="columns" aria-hidden="true">
        <span>Severity</span>
        <span>Field or operation</span>
        {view === "Split" ? (
          <>
            <span>Baseline</span>
            <span>Candidate</span>
          </>
        ) : (
          <span>Change</span>
        )}
      </div>
      <div
        className="scroll"
        style={{ height: `min(${Math.max(66, 44 * rows.length + 3)}px,36dvh)` }}
        ref={table}
        onScroll={(e) => offset(e.currentTarget.scrollTop)}
      >
        <div style={{ height: 44 * rows.length, position: "relative" }}>
          {rows.slice(start, start + 24).map((r, i) => (
            <button
              key={i + start}
              style={{ top: (start + i) * 44 }}
              className="entry"
              title={r.pointer}
              aria-label={[r.severity, r.pointer || "/", r.title, "Baseline " + r.left, "Candidate " + r.right].join(" · ")}
              aria-pressed={index === i + start}
              onClick={() => {
                select(start + i);
                if (view === "Tree")
                  fold((old) =>
                    old.includes(r.pointer)
                      ? old.filter((p) => p !== r.pointer)
                      : [...old, r.pointer],
                  );
              }}
            >
              <span data-s={r.severity}>{r.severity}</span>
              <code
                style={{
                  paddingLeft:
                    view === "Tree"
                      ? Math.min(84, r.pointer.split("/").length * 9)
                      : 0,
                }}
              >
                {view === "Tree"
                  ? (collapsed.includes(r.pointer) ? "▸ " : "▾ ") +
                    r.pointer.split("/").pop()
                  : r.pointer || "/"}
              </code>
              {view === "Split" ? (
                <>
                  <code>{r.left}</code>
                  <code>{r.right}</code>
                </>
              ) : (
                <span style={{ gridColumn: "span 2" }}>
                  {r.left} → {r.right}
                </span>
              )}
            </button>
          ))}
        </div>
        {!rows.length && <p>No matching changes.</p>}
      </div>
      {row && (
        <section>
          <button
            onClick={() => void navigator.clipboard.writeText(row.pointer)}
          >
            Copy path
          </button>{" "}
          <code>{row.pointer}</code>
          <h3>{row.title}</h3>
          <p>
            {row.explanation} {row.fix}
          </p>
        </section>
      )}
      {result.truncated && <p>Suggestion search reached its safety limit.</p>}
      {result.suggestions.slice(0, 100).map((s) => (
        <details key={JSON.stringify([s.from, s.to])}>
          <summary>
            {s.ambiguous ? "Ambiguous" : "Possible"} rename or move ·{" "}
            {s.confidence}% · {s.from} → {s.to}
          </summary>
          {s.evidence.join(" · ")}. Confirm semantics before mapping. Original
          severities stand.
        </details>
      ))}
    </>
  );
}
