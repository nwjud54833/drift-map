"use client";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { connectors } from "@/lib/connectors/catalog";
import { setupConnector } from "@/lib/connectors/setup";
import { CopyLine } from "../downloads/interactive";

type Run = {
  name: string;
  time: string;
  layer: string;
  summary: Record<string, number>;
  findings: {
    path: string;
    severity: string;
    rule: string;
    recommendation: string;
    impacts?: string[];
  }[];
};
const options = connectors();
export function Stack() {
  const [selected, select] = useState("postgres");
  const [search, filter] = useState("");
  const [repo, setRepo] = useState("");
  const [scope, setScope] = useState("public");
  const [mode, setMode] = useState("database");
  const [runs, setRuns] = useState<Run[]>([]);
  const [message, setMessage] = useState("");
  const pending = useRef<Worker | null>(null);
  const timeout = useRef<number>(0);
  const [busy, setBusy] = useState(false);
  useEffect(
    () => () => {
      pending.current?.terminate();
      window.clearTimeout(timeout.current);
    },
    [],
  );
  const source = options.find((v) => v.id === selected)!;
  const sql = source.capabilities.includes("local-catalog");
  const mongo = selected === "mongodb";
  const db = mode === "database";
  const capture =
    db ||
    (mongo && mode === "validator") ||
    (selected === "supabase" && mode === "api");
  let setup;
  try {
    setup = setupConnector(selected, scope, mode);
  } catch {
    setup = null;
  }
  const available = options.filter((c) =>
    (c.name + " " + c.group)
      .toLowerCase()
      .includes(search.toLowerCase().trim()),
  );
  const safeName = /^[a-zA-Z_][a-zA-Z_0-9]{0,62}$/.test(scope);
  const validRepo =
    /^[a-zA-Z0-9-]{1,39}\/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,99}$/.test(repo);
  function cancel() {
    pending.current?.terminate();
    pending.current = null;
    window.clearTimeout(timeout.current);
    setBusy(false);
  }
  function reset() {
    cancel();
    setMessage("");
  }
  async function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const old = data.get("baseline"),
      next = data.get("candidate");
    if (
      !(old instanceof File) ||
      !(next instanceof File) ||
      !old.size ||
      !next.size ||
      Math.max(old.size, next.size) > (db ? 524288 : 262144)
    ) {
      setMessage("Select two non-empty files within the size limit.");
      return;
    }
    reset();
    setBusy(true);
    let worker: Worker;
    try {
      worker = new Worker(new URL("./stack.worker.ts", import.meta.url));
    } catch {
      cancel();
      setMessage(
        "Local comparison could not start. Check browser worker permissions.",
      );
      return;
    }
    pending.current = worker;
    function fail() {
      cancel();
      setMessage(
        "Comparison failed. Check the export format, provider, schema scope and size limits.",
      );
    }
    worker.onerror = () => {
      if (pending.current === worker) fail();
    };
    worker.onmessage = ({ data }) => {
      if (pending.current !== worker) return;
      if (!data.ok) {
        fail();
        return;
      }
      const run = {
        ...data.result,
        name: [source.name, db ? scope : mode, repo]
          .filter(Boolean)
          .join(" · "),
        time: new Date().toLocaleTimeString(),
      };
      setRuns((prev) => [run, ...prev].slice(0, 10));
      cancel();
      setMessage("Both imports validated. Comparison complete.");
    };
    timeout.current = window.setTimeout(fail, 6500);
    try {
      const pair = await Promise.all([old.text(), next.text()]);
      if (pending.current === worker)
        worker.postMessage({ pair, selected, mode, scope });
    } catch {
      if (pending.current === worker) fail();
    }
  }
  return (
    <section className="stack" aria-labelledby="stack-heading">
      <h2 id="stack-heading">Connect your stack</h2>
      <p>
        Local preview · Compare exported files in this tab. No database
        credentials or customer records are needed.
      </p>
      <label>
        Search integrations
        <input
          value={search}
          type="search"
          placeholder="PostgreSQL, FastAPI, Azure…"
          onChange={(e) => filter(e.target.value)}
        />
      </label>
      <div className="stack-list">
        {available.map((c) => (
          <button
            type="button"
            disabled={busy}
            aria-pressed={selected === c.id}
            key={c.id}
            onClick={() => {
              reset();
              select(c.id);
              setMode(
                c.id === "mongodb"
                  ? "validator"
                  : c.capabilities.includes("local-catalog")
                    ? "database"
                    : "api",
              );
            }}
          >
            {c.name}
          </button>
        ))}
      </div>
      {!available.length && (
        <p>No matches. Clear the search to browse all connectors.</p>
      )}
      <h3>
        {source.name} · {source.group}
      </h3>
      <p>
        {source.capabilities.join(" · ")}. No remote discovery, live connections
        or automatic migrations.
      </p>
      <form
        key={selected}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(e.currentTarget);
        }}
      >
        <div className="stack-fields">
          <label>
            Input format
            <select
              value={mode}
              disabled={busy}
              onChange={(e) => {
                reset();
                setMode(e.target.value);
              }}
            >
              {sql && <option value="database">Database snapshot v1</option>}
              {source.capabilities.includes("api-import") && (
                <option value="api">
                  {selected === "api"
                    ? "API samples or OpenAPI"
                    : "OpenAPI export"}
                </option>
              )}
              {mongo && (
                <>
                  <option value="validator">MongoDB validator</option>
                  <option value="schema">Explicit JSON Schema subset</option>
                  <option value="samples">Synthetic samples · inferred</option>
                </>
              )}
            </select>
          </label>
          {capture && (
            <label>
              {mongo ? "Collection name" : "Schema name"}
              <input
                value={scope}
                required
                disabled={busy}
                onChange={(e) => {
                  reset();
                  setScope(e.target.value);
                }}
              />
            </label>
          )}
          <label>
            Repository · optional
            <input
              placeholder="owner/repository"
              disabled={busy}
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
            />
          </label>
        </div>
        {repo && (
          <p>
            {validRepo
              ? "This repository labels your local review. No GitHub installation is connected."
              : "Enter a repository as owner/name."}
          </p>
        )}
        {capture ? (
          <>
            <p>
              Build the Phase 7 CLI from source. Use a restricted reader and the
              local{" "}
              {selected === "mysql"
                ? "MySQL 8.4"
                : mongo
                  ? "mongosh"
                  : db
                    ? "psql"
                    : "PostgREST"}{" "}
              client. Take one snapshot on each side of a migration. Published
              RC1 lacks these commands.
            </p>
            {!setup && (
              <p role="alert">
                Choose a non-system name using letters, digits and underscores.
              </p>
            )}
            {setup && (
              <details open>
                <summary>Capture two local snapshots</summary>
                <p>
                  From the Phase 7 source root with Node 22 or 24, install and
                  build once.
                </p>
                <CopyLine value={setup.install} label="CLI build" />
                <p>
                  {mongo
                    ? "Use a listCollections-only role on the local database. Only strict, error-level $jsonSchema validators are supported. No documents are read."
                    : db
                      ? "Use a restricted role with catalog visibility. Verify the same grants and scope on both sides."
                      : "Set only DRIFTMAP_LOCAL_PORT for an anonymous local PostgREST root. Only visible Swagger operations are included."}
                </p>
                {setup.snapshots.map((cmd, i) => (
                  <div key={cmd}>
                    <p>
                      {i
                        ? "2. After your migration, capture the candidate."
                        : "1. Capture the baseline before changing your disposable database."}
                    </p>
                    <CopyLine
                      value={cmd}
                      label={i ? "candidate" : "baseline"}
                    />
                  </div>
                ))}
                <p>
                  3. Select both files below or run this comparison locally.
                </p>
                <CopyLine value={setup.compare} label="comparison" />
              </details>
            )}
            {(db || mongo) && (
              <details>
                <summary>Local configuration</summary>
                <p>
                  Run npm ci and npm run build in packages/driftmap. From the
                  repository root use DRIFTMAP_LOCAL_DB, DRIFTMAP_LOCAL_ROLE,
                  DRIFTMAP_LOCAL_PORT and DRIFTMAP_LOCAL_PASSWORD in your
                  private shell. Loopback only. Keep secrets out of files and
                  reports. For Supabase, --exposed declares PostgREST exposure.
                  Verify the API separately.
                </p>
              </details>
            )}
          </>
        ) : (
          <p>
            {mongo
              ? "Export a validator containing $jsonSchema, a supported schema, or an array of synthetic objects. Samples do not prove enforcement."
              : selected === "api"
                ? "Select JSON responses or OpenAPI 3.0/3.1 exports."
                : "Export OpenAPI 3.0/3.1 JSON or YAML for each revision. Inline remote references first. Provider extensions are not compared."}
          </p>
        )}
        {setup && (
          <details>
            <summary>
              Automate checks{validRepo ? " for " + repo : ""} with GitHub
              Actions
            </summary>
            <p>
              Commit a sanitized JSON export at <code>{setup.path}</code> in
              each revision. Keep private schemas out of public repositories.
              Add the reviewed Phase 7 CLI archive to the base branch as
              tools/driftmap-cli.tgz. From tools run{" "}
              <code>sha256sum driftmap-cli.tgz &gt; driftmap-cli.sha256</code>{" "}
              and commit both files after verification.
            </p>
            <p>
              Save as .github/workflows/driftmap.yml. This compares committed
              exports offline, blocking breaking changes. It never connects to
              your database.
            </p>
            <CopyLine value={setup.workflow} label="workflow" />
          </details>
        )}
        <p>
          {db ? "512" : "256"} KiB per file. Import status applies only to the
          last pair.
        </p>
        <div className="stack-fields">
          {["baseline", "candidate"].map((k) => (
            <label key={k}>
              {k === "baseline" ? "Baseline" : "Candidate"}
              <input
                required
                type="file"
                name={k}
                disabled={busy}
                onChange={reset}
              />
            </label>
          ))}
        </div>
        {busy ? (
          <button type="button" onClick={reset}>
            Cancel
          </button>
        ) : (
          <button
            className="dl-primary"
            disabled={
              !setup || (capture && !safeName) || (!!repo && !validRepo)
            }
            type="submit"
          >
            Compare exports
          </button>
        )}
        <Link className="dl-guide" href="/workbench">
          Open Workbench
        </Link>
        <p role="status">{busy ? "Checking exports…" : message}</p>
      </form>
      <h3>Comparison history</h3>
      {!runs.length && (
        <p>Up to ten results stay in this tab until you leave.</p>
      )}
      {runs.map((r, i) => (
        <details open={i === 0} key={r.time + i}>
          <summary>
            {r.name} · {r.time} · {r.summary.breaking} breaking ·{" "}
            {r.summary.warning} warning · {r.summary.safe} safe ·{" "}
            {r.summary.info} info
          </summary>
          <p>
            {r.layer === "database"
              ? "Database compatibility only. API effects require separate evidence."
              : "API response compatibility."}
          </p>
          {r.findings.map((f, j) => (
            <p key={j}>
              <strong>{f.severity}</strong> <code>{f.path}</code> · {f.rule}
              <br />
              {f.recommendation} {f.impacts?.join(", ")}
            </p>
          ))}
          {r.findings.length === 100 && <p>First 100 findings shown.</p>}
        </details>
      ))}
      {!!runs.length && (
        <button onClick={() => setRuns([])}>Clear history</button>
      )}
    </section>
  );
}
