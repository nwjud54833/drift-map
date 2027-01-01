import { infer } from "../developer/engine";
import type { Severity } from "./catalog";

type Field = { path: string; required: boolean; types: string[] };
type Obj = Record<string, unknown>;
function object(value: unknown): Obj {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("invalid_schema");
  return value as Obj;
}
export function mongoSnapshot(
  text: string,
  mode: "validator" | "schema" | "samples",
) {
  if (
    !["validator", "schema", "samples"].includes(mode) ||
    new TextEncoder().encode(text).length > 262144
  )
    throw Error("invalid_schema");
  const fields: Field[] = [];
  const doc: unknown = JSON.parse(text);
  if (mode === "samples") {
    if (!Array.isArray(doc) || !doc.length || doc.length > 1000)
      throw Error("invalid_samples");
    for (const row of doc) object(row);
    const shape = infer(doc);
    if ("operations" in shape) throw Error("invalid_samples");
    if (shape.nodes.length > 2500) throw Error("schema_limit");
    for (const node of shape.nodes)
      fields.push({
        path: node.pointer,
        types: node.kinds,
        required: node.required,
      });
  } else {
    const root = object(doc);
    if (
      mode === "validator" &&
      (!Object.hasOwn(root, "$jsonSchema") || Object.keys(root).length !== 1)
    )
      throw Error("unsupported_validator");
    function walk(
      value: unknown,
      path: string,
      depth: number,
      required: boolean,
    ) {
      if (depth > 24 || fields.length >= 2500) throw Error("schema_limit");
      const spec = object(value);
      if (
        Object.keys(spec).some(
          (k) =>
            ![
              "bsonType",
              "type",
              "title",
              "description",
              "required",
              "properties",
              "items",
            ].includes(k),
        ) ||
        ("bsonType" in spec && "type" in spec)
      )
        throw Error("unsupported_validator");
      const raw = spec.bsonType ?? spec.type ?? "any";
      const types = Array.isArray(raw) ? raw : [raw];
      if (
        !types.length ||
        types.some(
          (t) =>
            typeof t !== "string" ||
            ![
              "any",
              "object",
              "array",
              "bool",
              "boolean",
              "string",
              "date",
              "timestamp",
              "decimal",
              "int",
              "long",
              "double",
              "number",
              "integer",
              "null",
              "objectId",
              "binData",
              "regex",
            ].includes(t),
        )
      )
        throw Error("invalid_type");
      fields.push({
        path,
        required,
        types: [...new Set<string>(types)].sort(),
      });
      const props = object(spec.properties ?? {}),
        req = spec.required ?? [];
      if (
        !Array.isArray(req) ||
        req.some((k) => typeof k !== "string" || !Object.hasOwn(props, k))
      )
        throw Error("unsupported_validator");
      for (const [key, val] of Object.entries(props)) {
        if (
          !/^[a-zA-Z_][a-zA-Z0-9_-]{0,99}$/.test(key) ||
          ["__proto__", "constructor", "prototype"].includes(key)
        )
          throw Error("invalid_field");
        walk(val, path + "/" + key, depth + 1, req.includes(key));
      }
      if (spec.items !== undefined)
        walk(spec.items, path + "/*", depth + 1, false);
    }
    walk(mode === "validator" ? root.$jsonSchema : root, "", 0, true);
  }
  return {
    version: 1,
    layer: "database",
    connector: "mongodb",
    evidence: mode,
    fields,
  };
}
export function compareMongo(
  before: string,
  after: string,
  mode: "validator" | "schema" | "samples",
  failOn: "breaking" | "warning" = "breaking",
) {
  if (!["breaking", "warning"].includes(failOn)) throw Error("invalid_policy");
  const a = mongoSnapshot(before, mode),
    b = mongoSnapshot(after, mode);
  const left = new Map(a.fields.map((v) => [v.path, v])),
    right = new Map(b.fields.map((v) => [v.path, v]));
  const findings: {
    path: string;
    severity: Severity;
    rule: string;
    recommendation: string;
  }[] = [];
  const summary = { breaking: 0, warning: 0, safe: 0, info: 0 };
  for (const path of new Set([...left.keys(), ...right.keys()])) {
    const old = left.get(path),
      current = right.get(path);
    if (
      old &&
      current &&
      old.required === current.required &&
      old.types.join() === current.types.join()
    )
      continue;
    const tighter =
      current &&
      ((current.required && !old?.required) ||
        (!current.types.includes("any") &&
          old?.types.some((t) => !current.types.includes(t))));
    const severity =
      mode === "samples"
        ? "warning"
        : tighter
          ? "breaking"
          : !current || old || !current.types.includes("any")
            ? "warning"
            : "safe";
    summary[severity]++;
    findings.push({
      path,
      severity,
      rule:
        mode === "samples"
          ? "observed_shape_change"
          : tighter
            ? "validator_tightened"
            : !current
              ? "validation_removed"
              : "validation_changed",
      recommendation:
        mode === "samples"
          ? "Check the collection validator before inferring enforcement."
          : "Check existing writers and migrate affected documents before changing validation.",
    });
  }
  return {
    version: 1,
    layer: "database",
    connector: "mongodb",
    evidence: mode,
    findings,
    summary,
    passed: !summary.breaking && !(failOn === "warning" && summary.warning),
  };
}
