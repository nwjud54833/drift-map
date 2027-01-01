import { parentPort, workerData } from "node:worker_threads";
import { setupConnector } from "@/lib/connectors/setup";
import { load } from "js-yaml";
import { compare, render, recommendation } from "@/lib/developer/engine";
import { parseOpenApiText } from "@/lib/contract/openapi";
import { isKnownRuleId } from "@/lib/driftmap/rule-catalog";
import { mock } from "@/components/studio/mock";
import { impact, trace } from "@/components/studio/impact";
import type { Job } from "./tools";
import {
  connectors,
  parseSchema,
  apiSnapshot,
  compareSchemas,
} from "@/lib/connectors/catalog";
import { compareMongo, mongoSnapshot } from "@/lib/connectors/mongo";

// Bound the tree before the shared parsers recurse. Reject aliased objects.
function inspect(text: string, schema = false) {
  if (Buffer.byteLength(text) > 262144) throw Error("size");
  const json = schema || /^[\[{]/.test(text);
  const value: unknown = json ? JSON.parse(text) : load(text);
  if (!value || typeof value !== "object") throw Error("contract");
  const root = value as Record<string, unknown>;
  if (
    !json &&
    (typeof root.openapi !== "string" || !/^\s*openapi\s*:/m.test(text))
  )
    throw Error("contract");
  if (
    !schema &&
    (("swagger" in root &&
      (root.swagger !== "2.0" || !json || "openapi" in root)) ||
      "asyncapi" in root ||
      (typeof root.info === "object" &&
        root.info !== null &&
        "schema" in root.info &&
        typeof root.info.schema === "string" &&
        root.info.schema.includes("schema.getpostman.com")))
  )
    throw Error("contract");
  let count = 0;
  const seen = new WeakSet();
  function visit(x: unknown, depth: number) {
    if (++count > 30000 || depth > 64) throw Error("size");
    if (!x || typeof x !== "object") return;
    if (seen.has(x)) throw Error("contract");
    seen.add(x);
    for (const [key, v] of Object.entries(x)) {
      if (
        [
          "__proto__",
          "constructor",
          "prototype",
          "$dynamicRef",
          "$recursiveRef",
        ].includes(key) ||
        /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(key)
      )
        throw Error("contract");
      if (key === "$ref") {
        if (
          typeof v !== "string" ||
          !v.startsWith("#/") ||
          decodeURIComponent(v)
            .split("/")
            .some((p) => p === ".." || p === "." || p.includes("\\"))
        )
          throw Error("contract");
      }
      visit(v, depth + 1);
    }
  }
  visit(value, 0);
  return root;
}

function run(job: Job) {
  if (job.name === "list_connectors") return { connectors: connectors() };
  if (job.name === "connector_setup")
    return setupConnector(job.args.provider, job.args.scope, job.args.mode);
  if (job.name === "normalize_snapshot") {
    const { provider, document, kind } = job.args;
    inspect(document, kind !== "api");
    const value =
      kind === "api"
        ? apiSnapshot(provider, document)
        : kind === "database"
          ? parseSchema(document)
          : mongoSnapshot(document, kind);
    if (value.connector !== provider) throw Error("contract");
    return { snapshot: JSON.stringify(value), layer: value.layer };
  }
  if (job.name === "compare_schemas") {
    const { baseline, candidate, mode = "sql", failOn, mappings } = job.args;
    if (mode !== "sql" && mappings?.length) throw Error("contract");
    const { summary, passed, findings } =
      mode === "sql"
        ? compareSchemas(baseline, candidate, mappings, failOn)
        : compareMongo(baseline, candidate, mode, failOn);
    return { summary, passed, findings, layer: "database" };
  }
  if (job.name === "validate_openapi") {
    try {
      const value = inspect(job.args.document);
      if (typeof value.openapi !== "string") throw Error();
      const spec = parseOpenApiText(job.args.document);
      return {
        valid: true,
        version: spec.version,
        operations: spec.operations.length,
      };
    } catch {
      return {
        valid: false,
        issue:
          "Expected a supported OpenAPI 3.0 or 3.1 document with info, paths, operation responses and safe local references.",
      };
    }
  }
  if (job.name === "generate_mock") {
    try {
      const schema = inspect(job.args.schema, true);
      const example = mock(schema);
      mock(schema, example);
      return { json: JSON.stringify(example) };
    } catch {
      throw Error("schema");
    }
  }
  const { baseline, candidate, direction = "response" } = job.args;
  const left = inspect(baseline);
  const right = inspect(candidate);
  if (
    Object.hasOwn(left, "openapi") !== Object.hasOwn(right, "openapi") ||
    Object.hasOwn(left, "swagger") !== Object.hasOwn(right, "swagger")
  )
    throw Error("contract");
  const rules =
    job.name === "check_compatibility_policy" ? job.args.rules : undefined;
  if (rules && Object.keys(rules).some((key) => !isKnownRuleId(key)))
    throw Error("rule");
  const report = compare(baseline, candidate, { direction, rules });
  if (report.changes.some((c) => c.kind === "contract-format-changed"))
    throw Error("contract");
  const { summary, breaking } = report;
  const changes = report.changes.map(
    ({ pointer, kind, severity, rule, before, after }) => ({
      pointer,
      kind,
      severity,
      rule,
      before,
      after,
    }),
  );
  switch (job.name) {
    case "compare_contracts":
      return { summary, breaking, changes };
    case "detect_breaking_changes":
      return {
        summary,
        breaking,
        changes: changes.filter((c) => c.severity === "breaking"),
      };
    case "suggest_compatible_changes":
      return {
        summary,
        suggestions: changes.map((c) => ({
          ...c,
          recommendation: recommendation(c, direction),
        })),
      };
    case "generate_report": {
      // Keep Markdown inert even for paths containing backticks, links or HTML.
      const rows = changes.map((c) => ({
        ...c,
        pointer: c.pointer.replace(/[`\\|<>\[\]]/g, (ch) =>
          encodeURIComponent(ch),
        ),
        explanation: recommendation(c, direction),
      }));
      return {
        summary,
        markdown: render({ ...report, changes: rows }, "markdown").replace(
          "| Explanation |",
          "| Recommendation |",
        ),
      };
    }
    case "check_compatibility_policy": {
      const failOn = job.args.failOn ?? "breaking";
      const violations = changes.filter(
        (c) =>
          c.severity === "breaking" ||
          (failOn === "warning" && c.severity === "warning"),
      );
      return { summary, passed: violations.length === 0, failOn, violations };
    }
    case "analyze_dependency_impact": {
      try {
        const graph = job.args.dependencies
          .map(({ from, to }) => {
            if (
              [from, to].some(
                (n) => /[\r\n\u0000]/.test(n) || n.includes(" -> "),
              )
            )
              throw Error();
            return from + " -> " + to;
          })
          .join("\n");
        const rows = changes.map((c) => ({
          ...c,
          title: c.kind,
          left: c.before,
          right: c.after,
          explanation: "",
          fix: "",
        }));
        const { consumers, affected } = impact(graph, rows);
        return {
          summary,
          consumers: consumers.map((name) => ({
            name,
            path: trace(affected, name),
          })),
        };
      } catch {
        throw Error("graph");
      }
    }
  }
}
try {
  const data = run(workerData);
  if (Buffer.byteLength(JSON.stringify(data)) > 128 * 1024) throw Error("size");
  parentPort!.postMessage({ data });
} catch (error) {
  const code = error instanceof Error ? error.message : "";
  parentPort!.postMessage({
    error: ["schema", "rule", "graph", "size"].includes(code)
      ? code
      : "contract",
  });
}
