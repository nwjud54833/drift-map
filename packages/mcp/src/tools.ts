import { z } from "zod";

const document = z
  .string()
  .trim()
  .min(1)
  .max(262144)
  .describe(
    "Inline JSON object, array of object samples or OpenAPI 3.0/3.1 JSON/YAML text. Never a path or URL.",
  );
const pair = z.strictObject({
  baseline: document,
  candidate: document,
  direction: z
    .enum(["response", "request", "event"])
    .optional()
    .describe("JSON contract perspective, default response."),
});
const severity = z.enum(["breaking", "warning", "safe", "info"]);
const summary = z.strictObject({
  breaking: z.int().nonnegative(),
  warning: z.int().nonnegative(),
  safe: z.int().nonnegative(),
  info: z.int().nonnegative(),
});
const finding = z.strictObject({
  pointer: z.string(),
  kind: z.string(),
  rule: z.string(),
  severity,
  before: z.string(),
  after: z.string(),
});
const diff = z.strictObject({
  summary,
  breaking: z.boolean(),
  changes: z.array(finding),
});
function tool<I extends z.ZodObject, O extends z.ZodObject>(
  description: string,
  input: I,
  output: O,
) {
  return { description, input, output };
}
export const tools = {
  list_connectors: tool(
    "List offline connector capabilities. Database connections are CLI only.",
    z.strictObject({}),
    z.strictObject({
      connectors: z.array(
        z.strictObject({
          id: z.string(),
          name: z.string(),
          group: z.string(),
          capabilities: z.array(z.string()),
        }),
      ),
    }),
  ),
  connector_setup: tool(
    "Generate local capture commands and a pull request workflow. Never executes them.",
    z.strictObject({
      provider: z.string().min(1).max(40),
      scope: z.string().min(1).max(63),
      mode: z.enum(["database", "api", "validator", "schema", "samples"]),
    }),
    z.strictObject({
      install: z.string(),
      snapshots: z.array(z.string()),
      compare: z.string(),
      path: z.string(),
      workflow: z.string(),
    }),
  ),
  normalize_snapshot: tool(
    "Normalize inline exported metadata. No file, network or database access. Output includes names and paths.",
    z.strictObject({
      provider: z.string().min(1).max(40),
      document,
      kind: z.enum(["api", "database", "validator", "schema", "samples"]),
    }),
    z.strictObject({
      snapshot: z.string(),
      layer: z.enum(["database", "api"]),
    }),
  ),
  compare_schemas: tool(
    "Compare two inline v1 SQL snapshots or two MongoDB JSON documents. Mappings are potential impact only.",
    pair.omit({ direction: true }).extend({
      mode: z.enum(["sql", "validator", "schema", "samples"]).optional(),
      mappings: z
        .array(
          z.strictObject({
            relation: z.string(),
            column: z.string(),
            apiPointer: z.string(),
          }),
        )
        .max(128)
        .optional(),
      failOn: z.enum(["warning", "breaking"]).optional(),
    }),
    z.strictObject({
      summary,
      passed: z.boolean(),
      layer: z.literal("database"),
      findings: z.array(
        z.strictObject({
          path: z.string(),
          rule: z.string(),
          severity,
          recommendation: z.string(),
          impacts: z.array(z.string()).optional(),
        }),
      ),
    }),
  ),
  compare_contracts: tool(
    "Compare two inline contracts with DriftMap. Returns JSON pointers, rule IDs and types, without example values.",
    pair,
    diff,
  ),
  validate_openapi: tool(
    "Check OpenAPI 3.0/3.1 JSON or YAML using DriftMap's supported structural subset. Only same-document references.",
    z.strictObject({ document }),
    z.strictObject({
      valid: z.boolean(),
      version: z.string().optional(),
      operations: z.int().optional(),
      issue: z.string().optional(),
    }),
  ),
  detect_breaking_changes: tool(
    "Return only breaking findings. Summary counts include all severities.",
    pair,
    diff,
  ),
  suggest_compatible_changes: tool(
    "Recommend non-destructive changes per finding using local compatibility rules. Does not edit code.",
    pair,
    z.strictObject({
      summary,
      suggestions: z.array(finding.extend({ recommendation: z.string() })),
    }),
  ),
  generate_mock: tool(
    "Generate one JSON example from an inline Studio schema fragment. No network calls. Enum values may appear in the result.",
    z.strictObject({
      schema: z
        .string()
        .min(1)
        .max(262144)
        .describe('Inline JSON schema fragment, e.g. {"type":"integer"}'),
    }),
    z.strictObject({ json: z.string() }),
  ),
  generate_report: tool(
    "Render a Markdown compatibility report in memory, with no file writes.",
    pair,
    z.strictObject({ summary, markdown: z.string() }),
  ),
  analyze_dependency_impact: tool(
    "Trace breaking changes through explicitly declared producer to consumer edges. Does not discover dependencies.",
    pair.extend({
      dependencies: z
        .array(
          z.strictObject({
            from: z
              .string()
              .min(1)
              .max(240)
              .describe("JSON pointer or named node"),
            to: z
              .string()
              .min(1)
              .max(240)
              .describe("For example service:orders or app:store"),
          }),
        )
        .min(1)
        .max(200),
    }),
    z.strictObject({
      summary,
      consumers: z.array(
        z.strictObject({ name: z.string(), path: z.array(z.string()) }),
      ),
    }),
  ),
  check_compatibility_policy: tool(
    "Apply a failure threshold and optional DriftMap rule overrides. Warning also fails on breaking findings.",
    pair.extend({
      failOn: z.enum(["breaking", "warning"]).optional(),
      rules: z
        .record(z.string().regex(/^RULE_[A-Z0-9_]+$/), severity)
        .optional(),
    }),
    z.strictObject({
      summary,
      passed: z.boolean(),
      failOn: z.enum(["breaking", "warning"]),
      violations: z.array(finding),
    }),
  ),
};
export type Name = keyof typeof tools;
export type Job = {
  [K in Name]: { name: K; args: z.infer<(typeof tools)[K]["input"]> };
}[Name];
