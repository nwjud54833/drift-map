import type { Finding } from "@/lib/driftmap/presentation";
import type { ContractDirection, ContractNode } from "@/lib/contract/types";
import { headings } from "./shared";
export function prepare(findings: Finding[], selected: Finding | null, direction: ContractDirection) {
  const summary = { breaking: 0, warning: 0, safe: 0, info: 0 };
  for (const f of findings) summary[f.severity]++;
  const items = selected
    ? [selected, ...findings.filter((f) => f !== selected).slice(0, 11)]
    : findings.slice(0, 12);
  const aliases = new Map<string, string>();
  function alias(name: string) {
    if (!aliases.has(name)) aliases.set(name, "p" + (aliases.size + 1));
    return aliases.get(name)!;
  }
  const path = (pointer: string) =>
    pointer
      .split("/")
      .slice(1, 21)
      .map((v) => (v === "*" ? "*" : alias(v)))
      .join("/");
  const evidence = items.map((f, i) => {
    const method =
      f.pointer
        .match(/^\/paths\/[^/]+\/(get|put|post|delete|patch|head|options|trace)(?:\/|$)/i)?.[1]
        ?.toUpperCase() ?? null;
    function shape(n: ContractNode | null) {
      if (!n) return null;
      const declared = n.totalSamples === 0;
      return {
        types: n.kinds,
        format: n.sampleFormat ?? null,
        required: declared
          ? (f.kind === "requiredness-changed" || f.pointer.endsWith("/required")) &&
            typeof n.examples[0] === "boolean"
            ? n.examples[0]
            : null
          : n.required,
        nullable:
          declared && f.kind === "nullability-changed" && typeof n.examples[0] === "boolean"
            ? n.examples[0]
            : declared && !n.kinds.includes("null")
              ? null
              : n.kinds.includes("null"),
        present: declared ? null : (n.presentInItems ?? n.presentInSamples),
        total: declared ? null : (n.totalItems ?? n.totalSamples),
      };
    }
    return {
      id: "F" + (i + 1),
      pointer: "/" + path(f.pointer),
      kind: f.kind,
      rule: f.ruleId,
      severity: f.severity,
      method,
      enumChange:
        f.kind === "enum-changed"
          ? ((
              {
                "Enum values constrained": "constrained",
                "Enum constraint removed": "unrestricted",
                "Enum values removed": "removed",
                "Enum values added": "added",
              } as Record<string, string>
            )[f.title] ?? null)
          : null,
      before: shape(f.change.before),
      after: shape(f.change.after),
    };
  });
  return { direction, summary, evidence, omitted: findings.length - evidence.length };
}
export type Context = ReturnType<typeof prepare>;
export function validateLine(raw: string, context: { evidence: { id: string; pointer: string }[] }) {
  const obj = JSON.parse(raw);
  if (
    !headings.includes(obj?.section) ||
    typeof obj.text !== "string" ||
    !obj.text.trim() ||
    obj.text.length > 16000 ||
    !Array.isArray(obj.refs) ||
    !obj.refs.length ||
    obj.refs.length > 12
  )
    throw Error("Invalid section");
  const ids = new Set(context.evidence.map((e) => e.id));
  const fields = new Set(
    context.evidence.filter((e) => obj.refs.includes(e.id)).flatMap((e) => e.pointer.split("/")),
  );
  if (
    obj.text.split("```").length % 2 === 0 ||
    !obj.refs.every((v: unknown) => typeof v === "string" && ids.has(v)) ||
    [...obj.text.matchAll(/\bF\d+\b/g)].some(([v]) => !ids.has(v) || !obj.refs.includes(v)) ||
    [...obj.text.matchAll(/\bp\d+\b/g)].some(([v]) => !fields.has(v)) ||
    /(?:^|[\s"'(`])\/[a-z0-9_]|https?:\/\/|\b(?:GET|POST|PATCH|DELETE|PUT)\s+\/|\d+(?:\.\d+)?\s*%|safe to deploy/i.test(
      obj.text,
    )
  )
    throw Error("Unverified evidence");
  return "## " + obj.section + " · " + obj.refs.join(", ") + "\n" + obj.text;
}
