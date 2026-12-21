export { insights, tokens, recommendation } from "@/lib/contract/insights";
import { insights } from "@/lib/contract/insights";
import { compareContracts } from "@/lib/contract/compare";
import { inferContract } from "@/lib/contract/infer";
import { parseImportArtifact } from "@/lib/workbench/import-artifact";
import { ruleIdFor } from "@/lib/driftmap/rules";
import { isKnownRuleId } from "@/lib/driftmap/rule-catalog";
import type {
  ChangeKind,
  ChangeSeverity,
  ContractDirection,
  ContractNode,
  StoredContract,
} from "@/lib/contract/types";

export interface RateLimitInfo {
  limit?: number;
  remaining?: number;
  reset?: number;
}

export class DriftError extends Error {
  public readonly code: string;
  public readonly status?: number;
  public readonly serverCode?: string;
  public readonly retryAfter?: number;
  public readonly rateLimit?: RateLimitInfo;

  constructor(
    code: string,
    message: string,
    status?: number,
    details?: { serverCode?: string; retryAfter?: number; rateLimit?: RateLimitInfo },
  ) {
    super(message);
    this.name = "DriftError";
    this.code = code;
    this.status = status;
    this.serverCode = details?.serverCode;
    this.retryAfter = details?.retryAfter;
    this.rateLimit = details?.rateLimit;
  }
}

export type Options = {
  insights?: boolean;
  direction?: ContractDirection;
  rules?: Record<string, ChangeSeverity>;
};

export interface ReportChange {
  pointer: string;
  kind: ChangeKind;
  rule: string;
  severity: ChangeSeverity;
  before: string;
  after: string;
  explanation: string;
}

export interface ReportSummary {
  breaking: number;
  warning: number;
  safe: number;
  info: number;
}

export interface Report {
  insights?: ReturnType<typeof insights>;
  summary: ReportSummary;
  changes: ReportChange[];
  breaking: boolean;
}

const VALID_DIRECTIONS: readonly ContractDirection[] = ["request", "response", "event"];
const VALID_SEVERITIES: readonly ChangeSeverity[] = ["breaking", "warning", "safe", "info"];

function describeNode(node: ContractNode | null, side: "baseline" | "candidate"): string {
  if (!node) return side === "baseline" ? "absent" : "missing";
  return node.kinds.join(" | ") || "unknown";
}

function escapeMarkdownCell(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, "<br>")
    .replace(/`/g, "\\`");
}

function toDocumentString(document: unknown): string {
  if (typeof document === "string") return document;
  if (document === null || document === undefined || typeof document !== "object") {
    throw new DriftError("input", "Expected a JSON object, object samples array, or OpenAPI 3.0 or 3.1 document.");
  }
  try {
    const encoded = JSON.stringify(document);
    if (!encoded) {
      throw new DriftError("input", "Unable to serialize input document.");
    }
    return encoded;
  } catch (error) {
    if (error instanceof DriftError) throw error;
    throw new DriftError("input", "Expected a JSON-serializable object, sample array, or OpenAPI 3.0 or 3.1 string.");
  }
}

export function infer(document: unknown): StoredContract {
  const raw = toDocumentString(document);
  try {
    const result = parseImportArtifact(raw);
    if (!result.ok) throw new DriftError("input", result.message);
    return result.artifact.format === "samples"
      ? inferContract(result.artifact.samples)
      : result.artifact.contract;
  } catch (error) {
    if (error instanceof DriftError) throw error;
    throw new DriftError("input", "Expected a JSON object, object samples array, or OpenAPI 3.0 or 3.1 document.");
  }
}

export function compare(
  oldDoc: unknown,
  newDoc: unknown,
  { direction = "response", rules = {}, insights: includeInsights = false }: Options = {},
): Report {
  if (!VALID_DIRECTIONS.includes(direction)) {
    throw new DriftError("options", "Direction must be request, response, or event.");
  }
  if (!rules || typeof rules !== "object" || Array.isArray(rules)) {
    throw new DriftError("options", "Rules must be an object mapping known RULE_* IDs to severities.");
  }
  for (const [ruleId, severity] of Object.entries(rules)) {
    if (!isKnownRuleId(ruleId)) {
      throw new DriftError("options", `Unknown compatibility rule: ${ruleId}`);
    }
    if (!VALID_SEVERITIES.includes(severity)) {
      throw new DriftError("options", `Severity for ${ruleId} must be breaking, warning, safe, or info.`);
    }
  }

  const summary: ReportSummary = { breaking: 0, warning: 0, safe: 0, info: 0 };
  const left = infer(oldDoc), right = infer(newDoc);
  const raw = compareContracts(left, right, direction);
  const changes: ReportChange[] = raw.map((change) => {
    const rule = ruleIdFor(change.kind, direction, change.before, change.after);
    const severity = Object.hasOwn(rules, rule) ? rules[rule] : change.severity;
    summary[severity] += 1;
    return {
      pointer: change.pointer,
      kind: change.kind,
      rule,
      severity,
      before: describeNode(change.before, "baseline"),
      after: describeNode(change.after, "candidate"),
      explanation: change.explanation,
    };
  });

  return { summary, changes, breaking: summary.breaking > 0, ...(includeInsights ? { insights: insights(left,right,raw.map((c,i)=>({...c,severity:changes[i].severity})),direction) } : {}) };
}

export function filter(report: Report, severity: ChangeSeverity): ReportChange[] {
  if (!VALID_SEVERITIES.includes(severity)) {
    throw new DriftError("options", "Severity filter must be breaking, warning, safe, or info.");
  }
  return report.changes.filter((change) => change.severity === severity);
}

export function render(report: Report, format: "markdown" | "json" = "json"): string {
  if (format === "json") return JSON.stringify(report, null, 2);
  if (format !== "markdown") {
    throw new DriftError("options", "Render format must be json or markdown.");
  }
  const rows = report.changes.map(
    (change) =>
      `| ${change.severity.toUpperCase()} | \`${escapeMarkdownCell(change.pointer)}\` | \`${escapeMarkdownCell(change.rule)}\` | ${escapeMarkdownCell(change.before)} | ${escapeMarkdownCell(change.after)} | ${escapeMarkdownCell(change.explanation)} |`,
  );
  if (rows.length === 0) {
    rows.push("| — | — | — | — | — | No structural drift detected. |");
  }
  return [
    `**${report.summary.breaking} breaking** · ${report.summary.warning} warning · ${report.summary.safe} safe · ${report.summary.info} info`,
    "",
    "| Severity | Path | Rule | Baseline | Candidate | Explanation |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}
