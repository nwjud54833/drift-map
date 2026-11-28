import { z } from "zod";

export const KNOWN_RULE_IDS = [
  "RULE_REQUIRED_FIELD_REMOVED",
  "RULE_NULLABLE_FIELD_REMOVED",
  "RULE_OPTIONAL_FIELD_REMOVED",
  "RULE_OPTIONAL_FIELD_ADDED",
  "RULE_NULLABLE_ADDED",
  "RULE_NULL_INTRODUCED",
  "RULE_FIELD_BECAME_NULLABLE",
  "RULE_NULLABILITY_REMOVED",
  "RULE_WIRE_TYPE_CHANGED",
  "RULE_STRING_FORMAT_CHANGED",
  "RULE_REQUIREDNESS_NARROWED",
  "RULE_REQUIRED_TO_OPTIONAL",
  "RULE_ENUM_VALUE_SET_CHANGED",
  "RULE_CONSTRAINT_TIGHTENED",
  "RULE_ENDPOINT_ADDED",
  "RULE_ENDPOINT_REMOVED",
  "RULE_PARAMETER_ADDED",
  "RULE_PARAMETER_REMOVED",
  "RULE_PARAMETER_CHANGED",
  "RULE_REQUEST_SCHEMA_CHANGED",
  "RULE_RESPONSE_SCHEMA_CHANGED",
  "RULE_RESPONSE_STATUS_ADDED",
  "RULE_RESPONSE_STATUS_REMOVED",
  "RULE_ADDITIONAL_PROPERTIES_CHANGED",
  "RULE_CONTRACT_FORMAT_CHANGED",
] as const;

export const directionSchema = z.enum(["response", "request", "event"]);
export const snapshotSourceSchema = z.enum(["paste", "file", "fixture", "workspace_import"]);
export const orgRoleSchema = z.enum(["owner", "admin", "maintainer", "viewer"]);
export const tokenScopeSchema = z.enum(["read", "promote", "badge", "review", "ci"]);
export const severitySchema = z.enum(["breaking", "warning", "safe", "info"]);

export const workspaceCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  direction: directionSchema.default("response"),
  organizationId: z.string().uuid().optional(),
  defaultBranch: z.string().trim().min(1).max(120).optional(),
  retentionDays: z.number().int().min(1).max(3650).optional(),
}).strict();

export const workspaceUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  direction: directionSchema.optional(),
  baselineSnapshotId: z.string().uuid().nullable().optional(),
  candidateSnapshotId: z.string().uuid().nullable().optional(),
  defaultBranch: z.string().trim().min(1).max(120).optional(),
  retentionDays: z.number().int().min(1).max(3650).optional(),
  archived: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const snapshotUpdateSchema = z.object({
  versionLabel: z.string().trim().min(1).max(120).optional(),
  notes: z.string().max(2000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

const snapshotCommon = {
  versionLabel: z.string().trim().min(1).max(120),
  notes: z.string().max(2000).optional().default(""),
  sourceFileName: z.string().max(255).nullable().optional(),
  side: z.enum(["baseline", "candidate"]).default("candidate"),
  source: snapshotSourceSchema.optional().default("paste"),
};

export const snapshotCreateSchema = z.union([
  z.object({ ...snapshotCommon, payloads: z.array(z.unknown()).min(1).max(100) }).strict(),
  z.object({ ...snapshotCommon, documentText: z.string().min(1).max(2 * 1024 * 1024) }).strict(),
]);

export const organizationCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().toLowerCase().min(2).max(64).regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/).optional(),
}).strict();

export const organizationUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  slug: z.string().trim().toLowerCase().min(2).max(64).regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const memberUpsertSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email(),
  role: orgRoleSchema,
}).strict();

export const tokenCreateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  scope: tokenScopeSchema.optional(),
  scopes: z.array(tokenScopeSchema).min(1).max(5).optional(),
  expiresInDays: z.number().int().min(1).max(365).optional(),
}).strict();

const KNOWN_RULE_ID_SET = new Set<string>(KNOWN_RULE_IDS);

export const rulePolicyUpdateSchema = z.object({
  failOn: z.enum(["breaking", "warning", "off"]).default("breaking"),
  rules: z.record(z.string(), severitySchema)
    .refine((obj) => Object.keys(obj).every((key) => KNOWN_RULE_ID_SET.has(key)), {
      message: "Rules must use known RULE_* identifiers.",
    })
    .default({}),
}).strict();

export const ciCheckRunCreateSchema = z.object({
  provider: z.enum(["github_actions", "cli", "api"]).default("cli"),
  branch: z.string().trim().min(1).max(255).optional(),
  prNumber: z.number().int().min(1).max(10_000_000).optional(),
  commitSha: z.string().trim().regex(/^[0-9a-f]{7,64}$/i).optional(),
  actor: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_.\-[\]]+$/).optional(),
  direction: directionSchema.default("response"),
  verdict: z.enum(["pass", "warn", "fail", "error"]),
  breakingCount: z.number().int().min(0).max(100_000).default(0),
  warningCount: z.number().int().min(0).max(100_000).default(0),
  safeCount: z.number().int().min(0).max(100_000).default(0),
  infoCount: z.number().int().min(0).max(100_000).default(0),
  durationMs: z.number().int().min(0).max(86_400_000).optional(),
  reportUrl: z.string().url().max(1000).optional(),
  baselineSnapshotId: z.string().uuid().optional(),
  candidateSnapshotId: z.string().uuid().optional(),
  diffId: z.string().uuid().optional(),
}).strict();

export const webhookEventsSchema = z.enum(["breaking-drift", "baseline-promoted", "ci-run-failed", "snapshot-created"]);

export const webhookCreateSchema = z.object({
  url: z.string().trim().url().max(1000),
  description: z.string().trim().max(200).optional().default(""),
  events: z.array(webhookEventsSchema).min(1).max(10).default(["breaking-drift", "baseline-promoted"]),
  enabled: z.boolean().optional().default(true),
}).strict();

export const workspaceBatchImportSchema = z.object({
  organizationId: z.string().uuid().optional(),
  workspaces: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    direction: directionSchema,
    snapshots: z.array(z.object({
      versionLabel: z.string().trim().min(1).max(120),
      notes: z.string().max(2000).optional().default(""),
      sourceFileName: z.string().max(255).nullable().optional(),
      role: z.enum(["baseline", "candidate", "history"]).optional().default("history"),
      source: snapshotSourceSchema.optional().default("workspace_import"),
      payloads: z.array(z.unknown()).max(100).optional(),
      documentText: z.string().min(1).max(2 * 1024 * 1024).optional(),
    }).strict().refine((s) => (s.payloads && s.payloads.length > 0) || Boolean(s.documentText), {
      message: "Each snapshot must provide payloads or documentText.",
    })).min(1).max(25),
  }).strict()).min(1).max(20),
}).strict();
