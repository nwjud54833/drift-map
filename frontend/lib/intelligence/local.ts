import type { Finding } from "@/lib/driftmap/presentation";
import type { Selection } from "./shared";
import type { Context } from "./context";
function guidance(f: Finding, direction: string) {
  const k = f.kind;
  const request =
    direction === "request" || k === "request-schema-changed" || f.pointer.includes("/requestBody");
  const who = request
    ? "Callers still sending the old request may encounter validation failures."
    : "Existing parsers, generated clients and event handlers that depend on the previous shape may need changes.";
  const remedy =
    k === "endpoint-removed"
      ? "Keep the original route as a forwarding handler while clients migrate. Verify method, status and authorization parity."
      : k === "endpoint-added"
        ? "Document the new operation and check that previous routes still resolve."
        : k === "enum-changed"
          ? "Retain old accepted values during rollout. Test an unknown value against exhaustive switches and provide an explicit fallback."
          : k === "requiredness-changed" && f.change.after?.examples[0] === false
            ? "Keep emitting the previous property until readers tolerate omission. For requests verify both supplied and omitted cases."
            : k.includes("required") || k.includes("added")
              ? request
                ? "Accept missing input initially. Derive a default only if the business meaning is defined."
                : "Check strict decoders against extra properties. Add support before relying on the new value."
              : k.includes("removed") || k.includes("optional")
                ? "Keep producing the old property while migrating readers. If this is an input, accept the old key until callers migrate."
                : k.includes("null") || f.candKinds.includes("null")
                  ? "Handle omission separately from explicit null. Preserve the old non-null representation for older readers."
                  : k.includes("format")
                    ? "Parse both formats on read before changing the writer. Verify round trips with boundary dates and offsets."
                    : "Keep the original representation on the old version. Translate at the boundary and reject lossy conversions.";
  return {
    who,
    remedy:
      remedy +
      (f.pointer.includes("/*")
        ? " Apply the transition to each array item, including empty and mixed arrays."
        : f.pointer.split("/").length > 2
          ? " Guard missing parents before reading nested values."
          : ""),
  };
}
const readable = (s: string) =>
  s
    .replace(/[\r\n\u202a-\u202e\u2066-\u2069]/g, " ")
    .replaceAll(String.fromCharCode(96), "′")
    .replaceAll("<", "‹")
    .replaceAll(">", "›")
    .replaceAll("[", "［");
const fence = (lang: string, code: string) =>
  "\n```" + lang + "\n" + code.replaceAll("```", "\\u0060\\u0060\\u0060") + "\n```";
export function adapter(lang: string, f?: Finding) {
  if (f && !f.pointer.startsWith("/paths/") && ["TypeScript", "JavaScript", "Python"].includes(lang)) {
    const path = f.pointer
      .split("/")
      .slice(1)
      .map((v) => v.replaceAll("~1", "/").replaceAll("~0", "~"));
    const key = path.at(-1);
    if (
      key &&
      path.every(
        (p) =>
          !["__proto__", "prototype", "constructor"].includes(p) && /^[a-zA-Z_][a-zA-Z_0-9-]{0,80}$/.test(p),
      )
    ) {
      const name = JSON.stringify(key);
      const container = JSON.stringify(path.slice(0, -1));
      const required = f.change.before?.required ?? false;
      const remove = !f.change.before;
      if (lang === "Python")
        return [
          "from copy import deepcopy",
          "def adapt(candidate, convert):",
          "    result = deepcopy(candidate)",
          "    parent = result",
          "    for segment in " + container + ":",
          "        parent = parent[segment]",
          remove
            ? "    parent.pop(" + name + ", None)"
            : (required ? "" : "    if " + name + " in parent:\n    ") +
              "    parent[" +
              name +
              "] = convert(parent.get(" +
              name +
              "), candidate)",
          "    return result",
        ].join("\n");
      const ts = lang === "TypeScript";
      return [
        "export function adapt(candidate" +
          (ts
            ? ": Record<string, unknown>, convert: (value: unknown, source: Record<string, unknown>) => unknown"
            : ", convert") +
          ") {",
        "  const result = structuredClone(candidate);",
        "  let parent = result;",
        "  for (const segment of " + container + ") {",
        "    const next = parent[segment];",
        '    if (!next || typeof next !== "object" || Array.isArray(next)) throw Error("Missing parent");',
        "    parent = next" + (ts ? " as Record<string, unknown>" : "") + ";",
        "  }",
        remove
          ? "  delete parent[" + name + "];"
          : "  " +
            (required ? "" : "if (Object.hasOwn(parent, " + name + ")) ") +
            "parent[" +
            name +
            "] = convert(parent[" +
            name +
            "], candidate);",
        "  return result;",
        "}",
      ].join("\n");
    }
  }
  switch (lang) {
    case "Python":
      return "def adapt(candidate, legacy_value):\n    return legacy_value(candidate)";
    case "Java":
      return "static <T, U> U adapt(T candidate, java.util.function.Function<T,U> legacyValue) {\n  return legacyValue.apply(candidate);\n}";
    case "Go":
      return "func Adapt[T, U any](candidate T, legacyValue func(T) U) U {\n  return legacyValue(candidate)\n}";
    case "C#":
      return "static U Adapt<T,U>(T candidate, System.Func<T,U> legacyValue) => legacyValue(candidate);";
    case "JavaScript":
      return "export function adapt(candidate, legacyValue) {\n  return legacyValue(candidate);\n}";
    default:
      return "export function adapt<T,U>(candidate: T, legacyValue: (value: T) => U): U {\n  return legacyValue(candidate);\n}";
  }
}
export function tests(f: Finding, framework: string, direction: Context["direction"] = "response") {
  const node = f.change.before ?? f.change.after;
  const types: string[] = node?.kinds ?? [];
  const pointer = JSON.stringify(f.pointer);
  const required = node?.totalSamples ? node.required : null;
  const examples: Record<string, unknown> = {
    object: {},
    array: [],
    number: 0,
    string: "",
    boolean: false,
    null: null,
  };
  const cases: [unknown, boolean][] = Object.entries(examples).map(([type, value]) => [
    value,
    types.includes(type),
  ]);
  if (types.includes("number")) cases.push([-1, true], [Number.MAX_SAFE_INTEGER, true]);
  if (types.includes("array")) cases.push([[null], true]);
  const spec = {
    pointer: f.pointer,
    required,
    types,
    cases,
    missingAllowed: required === null ? null : !required,
  };
  const declaration = f.pointer.startsWith("/paths/") && !node?.totalSamples;
  if (declaration && ["Vitest", "Jest", "Pytest"].includes(framework)) {
    if (framework === "Pytest")
      return fence(
        "python",
        "from driftmap import compare\n\ndef test_compatibility(baseline, candidate):\n    report = compare(baseline, candidate, direction=" +
          JSON.stringify(direction) +
          ", cli='packages/driftmap/dist/cli.js')\n    assert not any(c['pointer'] == " +
          pointer +
          " and c['severity'] == 'breaking' for c in report['changes'])",
      );
    return fence(
      "javascript",
      'import {test,expect} from "' +
        (framework === "Jest" ? "@jest/globals" : "vitest") +
        '";\nimport {compare} from "driftmap-sdk-local";\nimport {readFileSync} from "node:fs";\ntest("Preserve legacy compatibility",()=>{\n  const report=compare(readFileSync("baseline.yaml","utf8"),readFileSync("candidate.yaml","utf8"),{direction:' +
        JSON.stringify(direction) +
        "});\n  expect(report.changes.filter(c=>c.pointer===" +
        pointer +
        ' && c.severity==="breaking")).toEqual([]);\n});',
    );
  }
  if (framework === "HTTP") {
    const m = f.pointer.match(/^\/paths\/([^/]+)\/(get|post|put|patch|delete|options|head)/i);
    return fence(
      "http",
      m
        ? m[2].toUpperCase() +
            " " +
            m[1]
              .replaceAll("~1", "/")
              .replaceAll("~0", "~")
              .replace(/[\r\n ]/g, "_") +
            " HTTP/1.1\nHost: example.invalid\nAccept: application/json"
        : "POST /validate HTTP/1.1\nHost: example.invalid\nContent-Type: application/json\n\n" +
            JSON.stringify(spec),
    );
  }
  if (framework === "JSON")
    return fence(
      "json",
      JSON.stringify(
        { type: types.length ? types : undefined, description: "Validate the selected value at " + f.pointer },
        null,
        2,
      ),
    );
  if (framework === "Compatibility")
    return fence(
      "javascript",
      'import { compare } from "driftmap-sdk-local";\nimport assert from "node:assert/strict";\nexport function check(baseline, candidate) {\n  assert.equal(compare(baseline, candidate, {direction:' +
        JSON.stringify(direction) +
        "}).changes.some(c => c.pointer === " +
        pointer +
        ' && c.severity === "breaking"), false);\n}',
    );
  if (framework === "Pytest")
    return fence(
      "python",
      "import json, pytest\ncontract = json.loads(" +
        JSON.stringify(JSON.stringify(spec)) +
        ')\n\n@pytest.mark.parametrize("value,expected", contract["cases"])\ndef test_legacy_types(value, expected):\n    kind = {str:"string", bool:"boolean", int:"number", list:"array", dict:"object", type(None):"null"}[type(value)]\n    assert (kind in contract["types"]) == expected\n\ndef test_omission():\n    assert (not contract["required"]) == contract["missingAllowed"]',
    );
  return fence(
    "javascript",
    'import { test, expect } from "' +
      (framework === "Jest" ? "@jest/globals" : "vitest") +
      '";\nconst contract = ' +
      JSON.stringify(spec) +
      ';\nconst accepts = v => v === undefined ? !contract.required : contract.types.includes(v === null ? "null" : Array.isArray(v) ? "array" : typeof v);\ntest.each(contract.cases)("legacy type %j", (value, expected) => expect(accepts(value)).toBe(expected));\ntest("missing", () => expect(accepts(undefined)).toBe(contract.missingAllowed));',
  );
}
export function local(f: Finding, all: Finding[], ctx: Context, sel: Selection) {
  const { who, remedy } = guidance(f, ctx.direction);
  const pointer = readable(f.pointer);
  const { breaking, warning, safe, info } = ctx.summary;
  const summary =
    breaking + " breaking, " + warning + " warning, " + safe + " safe, " + info + " informational";
  const candidate =
    f.kind.includes("removed") &&
    all.find(
      (other) =>
        other.kind.includes("added") &&
        other.pointer.split("/").slice(0, -1).join("/") === f.pointer.split("/").slice(0, -1).join("/") &&
        other.toType === f.fromType,
    );
  const note = candidate
    ? " Possible rename to " + readable(candidate.pointer) + ". Confirm meaning and units before mapping."
    : "";
  const checklist =
    "1. Capture a known-good consumer fixture.\n2. Ship a dual reader or versioned endpoint first.\n3. Migrate callers and measure legacy traffic before announcing a removal date.\n4. Roll back by restoring the original writer and route.";
  const verify =
    "Replay a baseline fixture. Check missing and null values separately, wrong types, empty arrays, numeric boundaries and unknown enum members. Existing consumers should still parse the original representation.";
  const limitations =
    "Evidence describes the comparison only. Actual client usage, business meaning and deployment safety are unknown.";
  if (sel.action === "Release Report") {
    const business = /Product|stakeholder/.test(sel.audience);
    return [
      "## " + sel.audience + " · release review",
      summary +
        ". " +
        (breaking
          ? "Coordinate a compatibility rollout before removal."
          : "Review consumer assumptions before rollout."),
      "## " + (business ? "Affected behavior" : "Technical summary"),
      all
        .slice(0, 100)
        .map(
          (x) =>
            "- " +
            x.severity +
            " · " +
            readable(x.pointer) +
            " · " +
            (business ? readable(x.title) : x.kind + " · " + x.ruleId),
        )
        .join("\n"),
      all.length > 100 ? "Showing first 100 of " + all.length : "",
      "## Consumer impact",
      who,
      "## Migration and rollback",
      remedy,
      checklist,
      "## Testing checklist",
      verify,
      "## Unresolved assumptions",
      limitations,
    ].join("\n\n");
  }
  const question = sel.question.toLowerCase();
  const explain =
    "## " +
    readable(f.title) +
    " · F1\n" +
    pointer +
    " · " +
    f.fromType +
    " → " +
    f.toType +
    " · " +
    f.severity +
    "\n\n" +
    readable(f.explanation) +
    " " +
    readable(f.ruleExplanation);
  const migration =
    sel.action === "Generate Migration" || sel.action === "Suggest Fix" || /fix|migrat|adapt/.test(question);
  const test = sel.action === "Generate Tests" || /test|assert/.test(question);
  return [
    /simple english/.test(question)
      ? "## In plain English · F1\n" +
        pointer +
        " used to be " +
        f.fromType +
        ". Now it is " +
        f.toType +
        ". " +
        (f.severity === "breaking"
          ? "Software expecting the old contract can stop working."
          : "Review how your application handles the difference.")
      : explain,
    sel.action === "Analyze Impact" || /who|impact|affect|consumer/.test(question)
      ? "## Review scope\n" +
        summary +
        ". Check typed clients, validators and downstream storage for " +
        pointer +
        ". Use request logs or consumer tests to identify affected clients."
      : "",
    "## Potential impact",
    who + " Check workflows that rely on " + pointer + " for failed processing or dropped information.",
    "## Compatibility",
    remedy + note,
    migration
      ? "## Migration · " +
        (f.severity === "breaking" ? "coordinated rollout" : "review first") +
        "\n" +
        checklist +
        "\n\nUnverified adapter template for " +
        pointer +
        ". Supply a reviewed conversion to the old type. Never synthesize a missing business value." +
        fence(sel.language.toLowerCase(), adapter(sel.language, f))
      : "",
    test
      ? "## Unverified regression template\n" +
        verify +
        (f.pointer.startsWith("/paths/")
          ? "\n\nUse the private SDK with your baseline and candidate specifications. Supply YAML files or Pytest fixtures. The compatibility assertion should fail while this path is breaking. Review HTTP and schema examples against the full declaration."
          : "\n\nThese cases exercise the selected node’s recorded types, not a live endpoint. Replace the example validator with the real decoder.") +
        tests(f, sel.framework, ctx.direction)
      : "",
    limitations,
  ]
    .filter(Boolean)
    .join("\n\n");
}
