import { useState, useRef, useEffect, type ComponentType } from "react";
import type { Analysis } from "./analysis";
import Reports from "./reports";
import Graph from "./graph";

export default function Graphql({
  Viewer,
}: {
  Viewer: ComponentType<{ result: Analysis }>;
}) {
  const [sources, edit] = useState(["", ""]),
    [links, declare] = useState(""),
    [result, set] = useState<Analysis>(),
    [error, fail] = useState(""),
    [busy, working] = useState(false),
    [tab, go] = useState("Review");
  const loads = useRef([0, 0]);
  const pending = useRef<Worker | null>(null);
  useEffect(() => () => pending.current?.terminate(), []);
  function cancel() {
    pending.current?.terminate();
    pending.current = null;
    working(false);
  }
  function change(i: number, text: string) {
    loads.current[i]++;
    cancel();
    fail("");
    set(undefined);
    edit((s) => s.map((t, j) => (i === j ? text : t)));
  }
  function compare() {
    cancel();
    fail("");
    set(undefined);
    working(true);
    go("Review");
    const worker = new Worker(new URL("./graphql.worker.ts", import.meta.url));
    pending.current = worker;
    const timeout = setTimeout(() => {
      if (pending.current === worker) {
        cancel();
        fail("Analysis timed out. Try smaller schemas.");
      }
    }, 15000);
    worker.onerror = () => {
      if (pending.current === worker) {
        cancel();
        fail("Could not analyze schema. Check input size and nesting.");
      }
    };
    worker.onmessage = ({ data }) => {
      clearTimeout(timeout);
      if (pending.current !== worker) return;
      cancel();
      set(data.result);
      fail(data.error ?? "");
    };
    worker.postMessage(sources);
  }
  return (
    <>
      <p>
        GraphQL · SDL or introspection JSON, up to 2 MiB per schema. Local
        analysis only.
      </p>
      <div className="pair">
        {sources.map((s, i) => (
          <label key={i}>
            {i ? "New schema" : "Old schema"}
            <input
              type="file"
              aria-label={i ? "Import new schema" : "Import old schema"}
              accept=".gql,.graphql,.graphqls,.json,.txt"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 2097152) {
                  change(i, "");
                  fail("Limit each schema to 2 MiB.");
                  return;
                }
                change(i, "");
                const ticket = loads.current[i];
                try {
                  const text = await file.text();
                  if (ticket === loads.current[i]) change(i, text);
                } catch {
                  if (ticket === loads.current[i]) fail("Cannot read that file.");
                }
              }}
            />
            <textarea
              spellCheck={false}
              aria-label={i ? "New schema" : "Old schema"}
              value={s}
              onChange={(e) => change(i, e.target.value)}
            />
          </label>
        ))}
      </div>
      <div className="tools">
        <button
          className="primary"
          disabled={!busy && sources.some((s) => !s.trim())}
          onClick={busy ? cancel : compare}
        >
          {busy ? "Cancel analysis" : "Compare schemas"}
        </button>
        {result &&
          ["Review", "Dependencies", "Export"].map((name) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => go(name)}
            >
              {name}
            </button>
          ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {result &&
        (tab === "Review" ? (
          <Viewer result={result} />
        ) : tab === "Dependencies" ? (
          <Graph result={result} text={links} update={declare} />
        ) : (
          <Reports
            a={{ versionLabel: "Previous schema" }}
            b={{ versionLabel: "New schema" }}
            result={result}
            links={links}
            cloud={false}
          />
        ))}
    </>
  );
}
