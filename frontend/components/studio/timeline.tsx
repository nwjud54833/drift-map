import { useEffect, useState } from "react";
import type { ContractSnapshot, ContractDirection } from "@/lib/contract/types";
import type { timeline } from "./history";
export function download(data: string, name: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export default function Timeline({
  snapshots,
  direction,
  choose,
  save,
}: {
  snapshots: ContractSnapshot[];
  direction: ContractDirection;
  choose: (a: string, b: string) => void;
  save: (s: ContractSnapshot, notes?: string) => Promise<void>;
}) {
  const [items, set] = useState<ReturnType<typeof timeline>>(),
    [error, fail] = useState(""),
    [start, from] = useState(""),
    [end, to] = useState(""),
    [query, filter] = useState(""),
    [busy, lock] = useState(false),
    [status, notify] = useState("");
  useEffect(() => {
    const worker = new Worker(new URL("./history.worker.ts", import.meta.url));
    worker.onmessage = (e) => {
      set(e.data.items);
      fail(e.data.error ?? "");
      worker.terminate();
    };
    worker.onerror = () => fail("Timeline unavailable.");
    worker.postMessage([
      snapshots.map(({ id, versionLabel, createdAt, contract }) => ({
        id,
        versionLabel,
        createdAt,
        contract,
      })),
      direction,
    ]);
    return () => worker.terminate();
  }, [snapshots, direction]);
  async function edit(id: string, annotate: boolean) {
    const snapshot = snapshots.find((s) => s.id === id)!;
    const notes = annotate
      ? prompt("Version annotation (up to 2,000 characters)", snapshot.notes)
      : undefined;
    if (
      notes === null ||
      (!annotate &&
        !confirm(
          "Restore " +
            snapshot.versionLabel +
            " as the active baseline? The candidate and history will be retained.",
        ))
    )
      return;
    if (notes && notes.length > 2000) {
      fail("Annotation exceeds 2,000 characters.");
      return;
    }
    lock(true);
    fail("");
    try {
      await save(snapshot, notes);
      notify(annotate ? "Annotation saved." : "Active baseline restored.");
    } catch {
      fail("Unable to save. Refresh your workspace and try again.");
    } finally {
      lock(false);
    }
  }
  const highest =
    items?.reduce((high, item) => Math.max(high, item.breaking), 1) ?? 1;
  const visible = items?.filter(
    (s) =>
      (!start || s.date.slice(0, 10) >= start) &&
      (!end || s.date.slice(0, 10) <= end) &&
      (!query ||
        s.changes.some((c) =>
          c.pointer.toLowerCase().includes(query.toLowerCase()),
        )),
  );
  return (
    <>
      <div className="tools">
        <label>
          From (UTC){" "}
          <input
            type="date"
            value={start}
            onChange={(e) => from(e.target.value)}
          />
        </label>
        <label>
          To{" "}
          <input type="date" value={end} onChange={(e) => to(e.target.value)} />
        </label>
        <input
          type="search"
          placeholder="Field or endpoint"
          aria-label="Field or endpoint"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        <button
          disabled={!visible?.length}
          onClick={() =>
            download(
              JSON.stringify(visible, null, 2),
              "releases.json",
              "application/json",
            )
          }
        >
          Download history
        </button>
      </div>
      <p role="status">{status}</p>
      {error && <p role="alert">{error}</p>}
      {!items && !error && "Analyzing saved versions…"}
      {visible?.length === 0 && "No releases in this selection."}
      {visible?.map((s) => (
        <section key={s.id}>
          <div className="tools">
            <strong>
              {s.from ? s.from + " → " : ""}
              {s.label}
            </strong>
            <time>{s.date.slice(0, 16)} UTC</time>
            {s.previous && (
              <button onClick={() => choose(s.previous!, s.id)}>
                Inspect release
              </button>
            )}
            <button disabled={busy} onClick={() => edit(s.id, true)}>
              Annotate
            </button>
            <button disabled={busy} onClick={() => edit(s.id, false)}>
              Restore baseline
            </button>
          </div>
          <p>{snapshots.find((x) => x.id === s.id)?.notes}</p>
          {s.previous ? (
            <>
              <div className="tools">
                {s.score !== null ? (
                  <label title={"Score " + s.score + "/100"}>
                    Compatibility <meter min="0" max="100" value={s.score} />{" "}
                    {s.score}
                  </label>
                ) : (
                  "Not comparable"
                )}
                <label
                  data-s="breaking"
                  title={s.breaking + " breaking changes"}
                >
                  Breaking <meter min="0" max={highest} value={s.breaking} />{" "}
                  {s.breaking}
                </label>
              </div>
              <details>
                <summary>
                  {s.changes.length} changes · fields and endpoints
                </summary>
                {s.changes
                  .filter((c) =>
                    c.pointer.toLowerCase().includes(query.toLowerCase()),
                  )
                  .slice(0, 200)
                  .map((c, i) => (
                    <p key={i} data-s={c.severity}>
                      <code>{c.pointer}</code> {c.title}
                    </p>
                  ))}
                {s.changes.length > 200 && "Download for all changes."}
              </details>
            </>
          ) : (
            "First stored version"
          )}
        </section>
      ))}
    </>
  );
}
