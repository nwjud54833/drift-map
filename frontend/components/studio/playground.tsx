import { useState } from "react";
import { parseOpenApiText } from "@/lib/contract/openapi";
import type { OpenApiContract } from "@/lib/contract/types";
import { mediaSchema, mock, snippets } from "./mock";
const pretty = (v: unknown) => JSON.stringify(v, null, 2);
function initialStatus(responses: Record<string, unknown> = {}) {
  const first = Object.keys(responses).find((k) => k !== "default");
  return first?.replace("XX", "00") ?? "200";
}
const key = "driftmap.mock.local.v1";
export default function Playground({ initial }: { initial?: OpenApiContract }) {
  const [doc, input] = useState(""),
    [api, load] = useState(initial),
    [index, choose] = useState(0),
    [status, code] = useState(initialStatus(initial?.operations[0]?.responses));
  const [req, request] = useState("{}"),
    [res, response] = useState("{}"),
    [notice, show] = useState(""),
    [error, fail] = useState("");
  const [history, save] = useState<string[]>(() => {
    try {
      const list = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(list)
        ? list.filter((x) => typeof x === "string").slice(0, 20)
        : [];
    } catch {
      return [];
    }
  });
  const op = api?.operations[index],
    schema = mediaSchema(
      op?.responses[status] ??
        op?.responses[status[0] + "XX"] ??
        op?.responses.default,
    ),
    body = mediaSchema(op?.requestBody);
  const [examples, set] = useState<Record<string, string>>({});
  function run(f: () => void) {
    fail("");
    show("");
    set({});
    try {
      f();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Invalid input.");
    }
  }
  return (
    <>
      <p>
        Offline only · No requests are sent. Code samples use example.invalid.
        Import an OpenAPI operation with application/json or simulate a custom
        JSON response.
      </p>
      <textarea
        spellCheck={false}
        maxLength={2097152}
        aria-label="OpenAPI specification"
        placeholder="Paste OpenAPI JSON or YAML"
        value={doc}
        onChange={(e) => input(e.target.value)}
      />
      <div className="tools">
        <button
          onClick={() =>
            run(() => {
              const a = parseOpenApiText(doc);
              load(a);
              choose(0);
              code(initialStatus(a.operations[0]?.responses));
            })
          }
        >
          Import specification
        </button>
        <select
          aria-label="Operation"
          value={index}
          onChange={(e) =>
            run(() => {
              choose(+e.target.value);
              code(initialStatus(api!.operations[+e.target.value].responses));
            })
          }
        >
          {api?.operations.map((o, i) => (
            <option key={o.key} value={i}>
              {o.key}
            </option>
          ))}
        </select>
        <label>
          Status{" "}
          <input
            value={status}
            size={6}
            list="mock-statuses"
            onChange={(e) => {
              code(e.target.value);
              show("");
              set({});
            }}
          />
        </label>
        <datalist id="mock-statuses">
          {Object.keys(op?.responses ?? {}).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </datalist>
        <button
          disabled={!op}
          onClick={() =>
            run(() => {
              request(pretty(body ? mock(body) : {}));
              response(pretty(mock(schema)));
            })
          }
        >
          Generate JSON
        </button>
      </div>
      <div className="pair">
        <label>
          Request body
          <textarea
            spellCheck={false}
            maxLength={100000}
            value={req}
            onChange={(e) => {
              request(e.target.value);
              show("");
              set({});
            }}
          />
        </label>
        <label>
          Simulated response
          <textarea
            spellCheck={false}
            maxLength={100000}
            value={res}
            onChange={(e) => {
              response(e.target.value);
              show("");
              set({});
            }}
          />
        </label>
      </div>
      <button
        className="primary"
        onClick={() =>
          run(() => {
            if (!/^[1-5]\d\d$/.test(status))
              throw Error("Use a three-digit HTTP status.");
            const a = JSON.parse(req),
              b = JSON.parse(res);
            if (op) {
              if (body) mock(body, a);
              mock(schema, b);
            }
            const methods = snippets(
              op?.method.toUpperCase() ?? "POST",
              op?.path ?? "/example",
              req,
            );
            set(methods);
            show(
              status +
                (op
                  ? " · JSON bodies matched supported schema rules."
                  : " · JSON syntax checked. No schema selected."),
            );
            const next = [
              new Date().toISOString() +
                " · " +
                (op?.key ?? "POST /example") +
                " · " +
                status,
              ...history,
            ].slice(0, 20);
            save(next);
            try {
              localStorage.setItem(key, JSON.stringify(next));
            } catch {
              show(
                "Simulation complete. History is available only in this session.",
              );
            }
          })
        }
      >
        Simulate locally
      </button>
      {error && <p role="alert">{error}</p>}
      <p role="status">{notice}</p>
      {Object.entries(examples).map(([name, s]) => (
        <details key={name}>
          <summary>{name}</summary>
          <pre>{s}</pre>
          <button onClick={() => void navigator.clipboard.writeText(s)}>
            Copy {name}
          </button>
        </details>
      ))}
      <details>
        <summary>Local request history · metadata only</summary>
        {history.map((h) => (
          <p key={h}>{h}</p>
        ))}
        <button
          onClick={() => {
            save([]);
            try {
              localStorage.removeItem(key);
            } catch {
              fail("Unable to clear stored history.");
            }
          }}
        >
          Clear history
        </button>
      </details>
    </>
  );
}
