import { z } from "zod";
import { compare, infer } from "../developer/engine";

export type Capability =
  | "api-import"
  | "schema-import"
  | "local-catalog"
  | "local-postgrest"
  | "local-validator"
  | "declared-exposure"
  | "inference";
export type Connector = {
  id: string;
  name: string;
  group: "Database" | "Framework" | "Cloud" | "Contract";
  capabilities: readonly Capability[];
};
const registry = new Map<string, Connector>();
function register(entry: Connector) {
  if (registry.has(entry.id)) throw Error("duplicate_connector");
  registry.set(
    entry.id,
    Object.freeze({
      ...entry,
      capabilities: Object.freeze([...entry.capabilities]),
    }),
  );
}
register({
  id: "postgres",
  name: "PostgreSQL",
  group: "Database",
  capabilities: ["local-catalog", "schema-import"],
});
register({
  id: "supabase",
  name: "Supabase",
  group: "Database",
  capabilities: [
    "local-catalog",
    "schema-import",
    "api-import",
    "declared-exposure",
    "local-postgrest",
  ],
});
register({
  id: "api",
  name: "API contract",
  group: "Contract",
  capabilities: ["api-import", "inference"],
});
register({
  id: "mysql",
  name: "MySQL",
  group: "Database",
  capabilities: ["local-catalog", "schema-import"],
});
register({
  id: "mongodb",
  name: "MongoDB",
  group: "Database",
  capabilities: ["schema-import", "inference", "local-validator"],
});
for (const [id, name] of Object.entries({
  express: "Express",
  fastapi: "FastAPI",
  drf: "Django REST Framework",
  nestjs: "NestJS",
  nextjs: "Next.js",
  spring: "Spring Boot",
  laravel: "Laravel",
  aspnet: "ASP.NET",
}))
  register({ id, name, group: "Framework", capabilities: ["api-import"] });
for (const [id, name] of Object.entries({
  aws: "AWS API Gateway",
  azure: "Azure API Management",
  gcp: "Google Cloud",
  workers: "Cloudflare Workers",
  vercel: "Vercel",
}))
  register({ id, name, group: "Cloud", capabilities: ["api-import"] });
export function connectors() {
  return Array.from(registry.values());
}
export function connector(id: string) {
  const entry = registry.get(id);
  if (!entry) throw Error("unknown_connector");
  return entry;
}
const ident = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/);
const scope = ident.refine(
  (v) =>
    !/^(pg_|information_schema$|auth$|vault$|storage$|extensions$|supabase_|realtime$|_realtime$|graphql|net$|cron$|mysql$|sys$|performance_schema$)/i.test(
      v,
    ),
);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const column = z.strictObject({
  name: ident,
  type: z
    .string()
    .min(1)
    .max(160)
    .regex(/^[\w .,"()[\]-]+$/),
  nullable: z.boolean(),
  defaultHash: digest.nullable(),
  generated: z.boolean(),
});
const dependency = z.strictObject({
  relation: ident,
  column: ident.nullable(),
});
const relation = z.strictObject({
  name: ident,
  kind: z.enum(["table", "view", "materialized"]),
  rls: z.boolean(),
  definition: digest.nullable(),
  columns: z.array(column).max(1600),
  constraints: z
    .array(
      z.strictObject({
        name: ident,
        kind: z.enum(["p", "f", "u", "c", "x", "n"]),
        hash: digest,
      }),
    )
    .max(1024),
  indexes: z.array(z.strictObject({ name: ident, hash: digest })).max(1024),
  dependsOn: z.array(dependency).max(4096),
});
const db = z.strictObject({
  version: z.literal(1),
  layer: z.literal("database"),
  connector: z.enum(["postgres", "supabase", "mysql"]),
  schema: scope,
  exposed: z.boolean(),
  relations: z.array(relation).max(256),
});
export type DatabaseSnapshot = z.infer<typeof db>;
export type Severity = "breaking" | "warning" | "safe" | "info";
export type SchemaFinding = {
  path: string;
  severity: Severity;
  rule: string;
  recommendation: string;
  impacts: string[];
};
export type Mapping = { relation: string; column: string; apiPointer: string };
const mapping = z.strictObject({
  relation: ident,
  column: ident,
  apiPointer: z.string().regex(/^\/[^\s\u0000-\u001f]{1,240}$/),
});
function ordered<T extends { name: string }>(values: T[]) {
  const result = values.sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  if (result.some((v, i) => i > 0 && v.name === result[i - 1].name))
    throw Error("duplicate_name");
  return result;
}
export function parseSchema(text: string): DatabaseSnapshot {
  if (new TextEncoder().encode(text).length > 524288)
    throw Error("snapshot_too_large");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw Error("invalid_json");
  }
  const result = db.safeParse(value);
  if (!result.success) throw Error("invalid_snapshot");
  const snapshot = result.data;
  if (snapshot.connector !== "supabase" && snapshot.exposed)
    throw Error("invalid_scope");
  for (const item of ordered(snapshot.relations)) {
    if (
      snapshot.connector === "mysql" &&
      (!item.columns.length ||
        item.definition ===
          "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
    )
      throw Error("incomplete_catalog");
    ordered(item.columns);
    ordered(item.constraints);
    ordered(item.indexes);
    if ((item.kind === "table") !== (item.definition === null))
      throw Error("invalid_definition");
  }
  return snapshot;
}
export function validateScope(name: string) {
  if (!scope.safeParse(name).success) throw Error("invalid_scope");
  return name;
}
export function apiSnapshot(id: string, document: string) {
  const entry = connector(id);
  if (
    !entry.capabilities.includes("api-import") ||
    new TextEncoder().encode(document).length > 262144
  )
    throw Error("invalid_api");
  const contract = infer(document);
  if (id !== "api" && !("operations" in contract)) throw Error("invalid_api");
  return {
    version: 1,
    layer: "api",
    connector: id,
    format: "operations" in contract ? "openapi" : "samples",
    ...("operations" in contract
      ? {
          operations: contract.operations.map(({ method, path }) => ({
            method,
            path,
          })),
        }
      : {}),
    nodes: contract.nodes.map(({ pointer, required, kinds }) => ({
      pointer,
      required,
      kinds,
    })),
  };
}
export function compareApi(id: string, before: string, after: string) {
  apiSnapshot(id, before);
  apiSnapshot(id, after);
  const { summary, changes } = compare(before, after);
  return {
    version: 1,
    layer: "api",
    connector: id,
    summary,
    changes: changes.map(({ pointer, severity, rule, explanation }) => ({
      pointer,
      severity,
      rule,
      explanation,
    })),
  };
}
export function compareSchemas(
  baseline: string,
  candidate: string,
  mappings: Mapping[] = [],
  failOn: "breaking" | "warning" = "breaking",
) {
  const a = parseSchema(baseline),
    b = parseSchema(candidate);
  if (a.schema !== b.schema || a.connector !== b.connector)
    throw Error("scope_mismatch");
  if (!["breaking", "warning"].includes(failOn)) throw Error("invalid_policy");
  const links = z.array(mapping).max(128).safeParse(mappings);
  if (
    !links.success ||
    links.data.some(
      (m) =>
        !a.relations.some(
          (r) =>
            r.name === m.relation && r.columns.some((c) => c.name === m.column),
        ),
    )
  )
    throw Error("invalid_mapping");
  const validLinks = links.data;
  const findings: SchemaFinding[] = [];
  const summary = { breaking: 0, warning: 0, safe: 0, info: 0 };
  const reverse = new Map<string, Set<string>>();
  for (const r of a.relations)
    for (const dep of r.dependsOn) {
      const k = dep.relation + "." + (dep.column ?? "*");
      if (!reverse.has(k)) reverse.set(k, new Set());
      reverse.get(k)!.add(r.name);
    }
  function add(
    table: string,
    field: string,
    severity: Severity,
    rule: string,
    recommendation: string,
  ) {
    if (findings.length >= 2000) throw Error("report_too_large");
    const impacts = new Set<string>();
    for (const m of validLinks)
      if (m.relation === table && (!field || m.column === field))
        impacts.add("API " + m.apiPointer);
    for (const k of [table + ".*", table + "." + field])
      for (const name of reverse.get(k) ?? []) impacts.add("DB " + name);
    if (!field)
      for (const [k, names] of reverse)
        if (k.startsWith(table + "."))
          for (const n of names) impacts.add("DB " + n);
    if (impacts.size > 128) throw Error("report_too_large");
    findings.push({
      path: [a.schema, table, field].filter(Boolean).join("."),
      severity,
      rule,
      recommendation,
      impacts: [...impacts],
    });
    summary[severity]++;
  }
  if (a.exposed !== b.exposed)
    add(
      "",
      "",
      "warning",
      "exposure_changed",
      "Check the declared PostgREST exposure against the actual API export.",
    );
  const before = new Map(a.relations.map((r) => [r.name, r])),
    after = new Map(b.relations.map((r) => [r.name, r]));
  for (const r of a.relations) {
    const n = after.get(r.name);
    const emit = (severity: Severity, rule: string, note: string, field = "") =>
      add(r.name, field, severity, rule, note);
    if (!n) {
      emit(
        "breaking",
        "relation_removed",
        "Keep the old relation or a compatibility view until consumers migrate.",
      );
      continue;
    }
    if (r.kind !== n.kind)
      emit(
        "breaking",
        "relation_replaced",
        "Verify both existing reads and writes.",
      );
    if (r.rls !== n.rls)
      emit(
        "warning",
        "rls_changed",
        "Review role grants and row policies before rollout.",
      );
    if (r.definition !== n.definition)
      emit(
        "warning",
        "view_changed",
        "Validate view output against previous query results.",
      );
    const cols = new Map(n.columns.map((c) => [c.name, c])),
      old = new Set(r.columns.map((c) => c.name));
    for (const c of r.columns) {
      const d = cols.get(c.name);
      if (!d) {
        emit(
          "breaking",
          "column_removed",
          "Retain the column until dependent readers and writers migrate.",
          c.name,
        );
        continue;
      }
      if (c.type !== d.type) {
        const widening = [
          "smallint:integer",
          "smallint:bigint",
          "integer:bigint",
          "real:double precision",
        ].includes(c.type + ":" + d.type);
        emit(
          widening ? "warning" : "breaking",
          "type_changed",
          "Check driver types and use a staged conversion.",
          c.name,
        );
      }
      if (c.nullable !== d.nullable)
        emit(
          d.nullable ? "warning" : "breaking",
          "nullability_changed",
          d.nullable
            ? "Handle nulls in readers."
            : "Backfill nulls and migrate writers before enforcing the constraint.",
          c.name,
        );
      if (c.defaultHash !== d.defaultHash || c.generated !== d.generated)
        emit(
          (!d.nullable && !d.defaultHash && !d.generated) ||
            (!c.generated && d.generated)
            ? "breaking"
            : "warning",
          "default_changed",
          "Verify inserts that omit or supply this column.",
          c.name,
        );
    }
    for (const c of n.columns)
      if (!old.has(c.name)) {
        const required =
          n.kind === "table" && !c.nullable && !c.defaultHash && !c.generated;
        emit(
          required ? "breaking" : "safe",
          required ? "required_column_added" : "column_added",
          required
            ? "Introduce a default or nullable column before requiring it."
            : "Check positional consumers.",
          c.name,
        );
      }
    for (const kind of ["constraints", "indexes"] as const) {
      const left = new Map(r[kind].map((v) => [v.name, v.hash])),
        right = new Map(n[kind].map((v) => [v.name, v.hash]));
      for (const name of new Set([...left.keys(), ...right.keys()]))
        if (left.get(name) !== right.get(name))
          emit(
            kind === "indexes" && !left.has(name) ? "info" : "warning",
            kind + "_changed",
            "Review " + name + " for affected queries and writes.",
          );
    }
  }
  for (const r of b.relations)
    if (!before.has(r.name))
      add(
        r.name,
        "",
        "safe",
        "relation_added",
        "Check access grants before exposure.",
      );
  return {
    version: 1 as const,
    layer: "database" as const,
    summary,
    findings,
    failOn,
    passed: !summary.breaking && !(failOn === "warning" && summary.warning),
  };
}
