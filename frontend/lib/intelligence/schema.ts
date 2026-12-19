import { isKnownRuleId } from "@/lib/driftmap/rule-catalog";
import { z } from "zod";
import { actions, providers, audiences, frameworks, languages, safeQuestion } from "./shared";
const amount = z.number().int().min(0).max(1_000_000_000_000);
export const provider = z.enum(providers);
export const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/);
const limits = z.strictObject({
  monthly: amount,
  daily: amount,
  budget: amount,
  turns: amount.max(12),
  maxInput: amount.max(64000),
  maxOutput: amount.max(8192),
  models: z.array(identifier).max(32),
  actions: z.array(z.enum(actions)).max(7),
  byok: z.boolean(),
});
const price = z.number().positive().max(10000).nullable();
export const policy = z
  .strictObject({
    enabled: z.boolean(),
    daily: amount,
    monthly: amount,
    concurrency: amount.max(100),
    tokenCap: amount.max(72000),
    fallbackModel: z.union([identifier, z.literal("")]).optional(),
    defaultModel: z.union([identifier, z.literal("")]),
    models: z
      .array(
        z.strictObject({
          provider,
          model: identifier.refine((v) => !v.includes("..")),
          enabled: z.boolean(),
          input: price,
          output: price,
        }),
      )
      .max(32),
    providerLimits: z.partialRecord(provider, amount),
    plans: z.strictObject({ free: limits, pro: limits, team: limits, enterprise: limits }),
  })
  .refine(
    (p) =>
      new Set(p.models.map((m) => m.provider + ":" + m.model)).size === p.models.length &&
      (!p.fallbackModel || p.models.some((m) => m.provider + ":" + m.model === p.fallbackModel)) &&
      (!p.defaultModel || p.models.some((m) => m.provider + ":" + m.model === p.defaultModel)),
  );
export const adjustment = z.strictObject({
  disabled: z.boolean(),
  credits: amount,
  limits: limits.partial(),
  resetAt: z.iso.datetime().optional(),
});
const count = amount.max(100000000);
const shape = z
  .strictObject({
    types: z.array(z.enum(["number", "string", "object", "boolean", "null", "array"])).max(6),
    format: z.enum(["iso-date", "day-first-date", "email", "uuid", "jwt", "mixed", "plain"]).nullable(),
    required: z.boolean().nullable(),
    nullable: z.boolean().nullable(),
    present: count.nullable(),
    total: count.nullable(),
  })
  .nullable();
export const contextSchema = z
  .strictObject({
    direction: z.enum(["request", "response", "event"]),
    summary: z.strictObject({ breaking: count, warning: count, info: count, safe: count }),
    omitted: count,
    evidence: z
      .array(
        z.strictObject({
          id: z.string().regex(/^F\d{1,2}$/),
          pointer: z
            .string()
            .max(160)
            .regex(/^\/(?:p\d+|\*)?(?:\/(?:p\d+|\*))*$/),
          kind: z.enum([
            "field-added",
            "field-removed",
            "type-changed",
            "became-required",
            "became-optional",
            "endpoint-added",
            "endpoint-removed",
            "parameter-added",
            "parameter-removed",
            "parameter-changed",
            "request-schema-changed",
            "response-status-added",
            "response-status-removed",
            "response-schema-changed",
            "property-added",
            "property-removed",
            "enum-changed",
            "nullability-changed",
            "format-changed",
            "constraint-changed",
            "requiredness-changed",
            "additional-properties-changed",
            "contract-format-changed",
          ]),
          rule: z.string().refine(isKnownRuleId),
          severity: z.enum(["breaking", "warning", "safe", "info"]),
          method: z.enum(["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD", "TRACE"]).nullable(),
          enumChange: z.enum(["constrained", "unrestricted", "removed", "added"]).nullable(),
          before: shape,
          after: shape,
        }),
      )
      .min(1)
      .max(12),
  })
  .refine(
    (x) =>
      x.evidence.every((v, i) => v.id === "F" + (i + 1)) &&
      Object.values(x.summary).reduce((a, b) => a + b, 0) === x.evidence.length + x.omitted &&
      x.evidence.every(
        (e) => x.evidence.filter((v) => v.severity === e.severity).length <= x.summary[e.severity],
      ),
  );
export const generation = z.strictObject({
  id: z.uuid(),
  model: identifier,
  byok: z.boolean(),
  consent: z.literal(true),
  quote: z.strictObject({ output: amount.max(8192), inputRate: price, outputRate: price }),
  context: contextSchema,
  selection: z.strictObject({
    action: z.enum(actions),
    language: z.enum(languages),
    framework: z.enum(frameworks),
    audience: z.enum(audiences),
    question: z.string().refine(safeQuestion),
  }),
  previous: z.array(z.string().refine(safeQuestion)).max(12),
});
export type Generation = z.infer<typeof generation>;
export const credential = z.strictObject({
  provider,
  operation: z.enum(["save", "disable", "delete", "test"]),
  secret: z
    .string()
    .regex(/^[!-~]{4,1024}$/)
    .optional(),
});
export const admin = z.strictObject({
  confirm: z.literal(true),
  reason: z.string().trim().min(8).max(180).refine(safeQuestion),
  edit: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("disable") }),
    z.strictObject({ type: z.literal("policy"), data: policy }),
    z.strictObject({
      type: z.literal("customer"),
      userId: identifier,
      data: adjustment.omit({ resetAt: true }),
      reset: z.boolean(),
    }),
    z.strictObject({ type: z.literal("credential"), data: credential }),
  ]),
});
