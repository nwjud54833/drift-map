/**
 * Canonical DriftMap compatibility rule catalog.
 *
 * Pure shared registry consumed by the CLI (`frontend/bin/driftmap.ts`),
 * the local JS/TS SDK (`frontend/lib/developer/engine.ts`), the browser
 * playground, and the developer documentation portal. Zero Node or server
 * imports so it bundles cleanly for every runtime.
 */

export const CLI_VERSION = "0.2.0-rc.1";

export type RuleCategory = "json" | "openapi" | "contract";

export interface RuleCatalogEntry {
  id: string;
  label: string;
  category: RuleCategory;
  description: string;
}

export const RULE_LABELS: Readonly<Record<string, string>> = {
  RULE_REQUIRED_FIELD_REMOVED: "Required field removed",
  RULE_NULLABLE_FIELD_REMOVED: "Nullable field removed",
  RULE_OPTIONAL_FIELD_REMOVED: "Optional field removed",
  RULE_OPTIONAL_FIELD_ADDED: "Optional field added",
  RULE_NULLABLE_ADDED: "Nullable field added",
  RULE_NULL_INTRODUCED: "Null introduced",
  RULE_FIELD_BECAME_NULLABLE: "Field became nullable",
  RULE_NULLABILITY_REMOVED: "Nullability removed",
  RULE_WIRE_TYPE_CHANGED: "Type changed",
  RULE_STRING_FORMAT_CHANGED: "String format changed",
  RULE_REQUIREDNESS_NARROWED: "Field became required",
  RULE_REQUIRED_TO_OPTIONAL: "Required became optional",
  RULE_ENUM_VALUE_SET_CHANGED: "Enum changed",
  RULE_CONSTRAINT_TIGHTENED: "Constraint tightened",
  RULE_ENDPOINT_ADDED: "Endpoint added",
  RULE_ENDPOINT_REMOVED: "Endpoint removed",
  RULE_PARAMETER_ADDED: "Parameter added",
  RULE_PARAMETER_REMOVED: "Parameter removed",
  RULE_PARAMETER_CHANGED: "Parameter changed",
  RULE_REQUEST_SCHEMA_CHANGED: "Request schema changed",
  RULE_RESPONSE_SCHEMA_CHANGED: "Response schema changed",
  RULE_RESPONSE_STATUS_ADDED: "Response status added",
  RULE_RESPONSE_STATUS_REMOVED: "Response status removed",
  RULE_ADDITIONAL_PROPERTIES_CHANGED: "addl. properties changed",
  RULE_CONTRACT_FORMAT_CHANGED: "Contract format changed",
};

export const RULE_CATALOG: readonly RuleCatalogEntry[] = [
  { id: "RULE_REQUIRED_FIELD_REMOVED", label: RULE_LABELS.RULE_REQUIRED_FIELD_REMOVED, category: "json", description: "A non-null field or declared property present in the baseline was removed from the candidate." },
  { id: "RULE_NULLABLE_FIELD_REMOVED", label: RULE_LABELS.RULE_NULLABLE_FIELD_REMOVED, category: "json", description: "A baseline field whose observed type included null was removed from the candidate." },
  { id: "RULE_OPTIONAL_FIELD_REMOVED", label: RULE_LABELS.RULE_OPTIONAL_FIELD_REMOVED, category: "json", description: "A request field shifted from required to optional, relaxing input requirements." },
  { id: "RULE_OPTIONAL_FIELD_ADDED", label: RULE_LABELS.RULE_OPTIONAL_FIELD_ADDED, category: "json", description: "A new field or property was added in the candidate without requiring null." },
  { id: "RULE_NULLABLE_ADDED", label: RULE_LABELS.RULE_NULLABLE_ADDED, category: "json", description: "A newly added field or property can carry null values." },
  { id: "RULE_NULL_INTRODUCED", label: RULE_LABELS.RULE_NULL_INTRODUCED, category: "json", description: "A previously non-null field became exclusively null in candidate samples." },
  { id: "RULE_FIELD_BECAME_NULLABLE", label: RULE_LABELS.RULE_FIELD_BECAME_NULLABLE, category: "json", description: "A previously non-null field now allows null alongside its original type." },
  { id: "RULE_NULLABILITY_REMOVED", label: RULE_LABELS.RULE_NULLABILITY_REMOVED, category: "json", description: "A previously nullable field no longer includes null in the candidate." },
  { id: "RULE_WIRE_TYPE_CHANGED", label: RULE_LABELS.RULE_WIRE_TYPE_CHANGED, category: "json", description: "The observed or declared JSON value type changed between baseline and candidate." },
  { id: "RULE_STRING_FORMAT_CHANGED", label: RULE_LABELS.RULE_STRING_FORMAT_CHANGED, category: "json", description: "The detected string format (ISO date, day-first date, email, UUID, JWT, or plain) shifted." },
  { id: "RULE_REQUIREDNESS_NARROWED", label: RULE_LABELS.RULE_REQUIREDNESS_NARROWED, category: "json", description: "An optional field became required, or a field's requiredness tightened." },
  { id: "RULE_REQUIRED_TO_OPTIONAL", label: RULE_LABELS.RULE_REQUIRED_TO_OPTIONAL, category: "json", description: "A response or event field that was always present became optional." },
  { id: "RULE_ENUM_VALUE_SET_CHANGED", label: RULE_LABELS.RULE_ENUM_VALUE_SET_CHANGED, category: "openapi", description: "The set of allowed enum values changed between OpenAPI baseline and candidate." },
  { id: "RULE_CONSTRAINT_TIGHTENED", label: RULE_LABELS.RULE_CONSTRAINT_TIGHTENED, category: "openapi", description: "Schema validation bounds or pattern constraints changed in an OpenAPI specification." },
  { id: "RULE_ENDPOINT_ADDED", label: RULE_LABELS.RULE_ENDPOINT_ADDED, category: "openapi", description: "A new HTTP path and method pair appeared in the candidate OpenAPI 3.0 spec." },
  { id: "RULE_ENDPOINT_REMOVED", label: RULE_LABELS.RULE_ENDPOINT_REMOVED, category: "openapi", description: "An existing HTTP path and method pair was removed from the candidate OpenAPI 3.0 spec." },
  { id: "RULE_PARAMETER_ADDED", label: RULE_LABELS.RULE_PARAMETER_ADDED, category: "openapi", description: "A new operation parameter was added to an OpenAPI endpoint." },
  { id: "RULE_PARAMETER_REMOVED", label: RULE_LABELS.RULE_PARAMETER_REMOVED, category: "openapi", description: "An existing operation parameter was removed from an OpenAPI endpoint." },
  { id: "RULE_PARAMETER_CHANGED", label: RULE_LABELS.RULE_PARAMETER_CHANGED, category: "openapi", description: "An OpenAPI parameter's schema, requiredness, or style metadata changed." },
  { id: "RULE_REQUEST_SCHEMA_CHANGED", label: RULE_LABELS.RULE_REQUEST_SCHEMA_CHANGED, category: "openapi", description: "An OpenAPI operation's request body schema or required flag changed." },
  { id: "RULE_RESPONSE_SCHEMA_CHANGED", label: RULE_LABELS.RULE_RESPONSE_SCHEMA_CHANGED, category: "openapi", description: "An OpenAPI operation's response schema changed for a status code." },
  { id: "RULE_RESPONSE_STATUS_ADDED", label: RULE_LABELS.RULE_RESPONSE_STATUS_ADDED, category: "openapi", description: "A new HTTP response status code was declared for an OpenAPI operation." },
  { id: "RULE_RESPONSE_STATUS_REMOVED", label: RULE_LABELS.RULE_RESPONSE_STATUS_REMOVED, category: "openapi", description: "A previously declared HTTP response status code was removed." },
  { id: "RULE_ADDITIONAL_PROPERTIES_CHANGED", label: RULE_LABELS.RULE_ADDITIONAL_PROPERTIES_CHANGED, category: "openapi", description: "An OpenAPI object schema changed its additionalProperties declaration." },
  { id: "RULE_CONTRACT_FORMAT_CHANGED", label: RULE_LABELS.RULE_CONTRACT_FORMAT_CHANGED, category: "contract", description: "The comparison crossed incompatible contract formats (for example JSON samples vs OpenAPI 3.0)." },
];

export const KNOWN_RULE_IDS: readonly string[] = Object.keys(RULE_LABELS);

export function isKnownRuleId(ruleId: string): boolean {
  return Object.hasOwn(RULE_LABELS, ruleId);
}

export function ruleLabel(ruleId: string): string {
  return isKnownRuleId(ruleId) ? RULE_LABELS[ruleId] : ruleId;
}
