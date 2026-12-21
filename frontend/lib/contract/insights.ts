import type {
  ContractChange,
  ContractDirection,
  ContractNode,
  StoredContract,
} from "./types";
import { pointerLabel } from "./normalize";

export function tokens(s: string) {
  return s
    .slice(0, 128)
    .normalize("NFKC")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}
function overlap(a: string[], b: string[]) {
  const l = new Set(a),
    r = new Set(b);
  return (
    (2 * [...l].filter((x) => r.has(x)).length) / Math.max(1, l.size + r.size)
  );
}
function editSimilarity(a: string, b: string) {
  if (a === b) return 1;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        prev + Number(a[i - 1] !== b[j - 1]),
      );
      prev = t;
    }
  }
  return 1 - row[b.length] / Math.max(a.length, b.length);
}
const parent = (p: string) => p.slice(0, p.lastIndexOf("/"));
function shapes(contract: StoredContract) {
  const map = new Map<string, string[]>();
  for (const n of contract.nodes) {
    const k = parent(n.pointer);
    const fields = map.get(k) ?? [];
    if (fields.length < 64)
      fields.push(
        tokens(n.label).join("") + ":" + n.kinds.join("|") + ":" + n.required,
      );
    map.set(k, fields);
  }
  return map;
}
function matchInfo(n: ContractNode, m: Map<string, string[]>) {
  const words = tokens(pointerLabel(n.pointer));
  return {
    path: n.pointer,
    words,
    name: words.join("").slice(0, 48),
    types: n.kinds.filter((k) => k !== "null"),
    shape: m.get(n.pointer) ?? [],
    parent: parent(n.pointer),
  };
}
export function recommendation(
  c: Pick<ContractChange, "kind" | "severity">,
  direction: ContractDirection,
) {
  const input = direction === "request";
  if (c.kind.includes("removed"))
    return input
      ? "Accept the previous input during a deprecation window."
      : "Keep the old field or endpoint until consumers have migrated.";
  if (c.kind === "enum-changed")
    return input
      ? "Accept legacy enum values during rollout."
      : "Add an unknown-value fallback to consumer decoders.";
  if (c.kind === "nullability-changed")
    return input
      ? "Retain previous null handling for existing clients."
      : "Handle null explicitly before reading the value.";
  if (c.kind === "type-changed")
    return "Introduce a versioned field and test the old and new decoders.";
  if (c.severity === "breaking")
    return "Preserve the previous contract in parallel and migrate callers before removal.";
  return c.severity === "warning"
    ? "Check strict client validation against both versions."
    : "Add a regression example to the consumer test suite.";
}
export function compatibilityScore(changes: readonly ContractChange[]) {
  const breaking = changes.filter((c) => c.severity === "breaking").length,
    warnings = changes.filter((c) => c.severity === "warning").length;
  return changes.some((c) => c.kind === "contract-format-changed")
    ? null
    : Math.max(0, 100 - 20 * breaking - 5 * warnings);
}

export function insights(
  before: StoredContract,
  after: StoredContract,
  changes: readonly ContractChange[],
  direction: ContractDirection,
) {
  const bm = shapes(before),
    am = shapes(after);
  const removed = changes.filter(
    (c) => c.before && !c.after && /^(field|property)-removed$/.test(c.kind),
  );
  const added = changes.filter(
    (c) =>
      !c.before &&
      c.after &&
      /^(field-added|property-added|nullability-changed)$/.test(c.kind),
  );
  const targets = added.map((c) => matchInfo(c.after!, am));
  const suggestions: {
    from: string;
    to: string;
    confidence: number;
    ambiguous: boolean;
    evidence: string[];
  }[] = [];
  // Limit fuzzy work. Truncation is reported and never changes compatibility decisions.
  let budget = 12000,
    truncated = false;
  for (const c of removed) {
    if (!targets.length) break;
    if (budget <= 0) {
      truncated = true;
      break;
    }
    const a = matchInfo(c.before!, bm);
    if (!a.name) continue;
    const candidates: typeof suggestions = [];
    for (const b of targets) {
      if (--budget < 0) {
        truncated = true;
        break;
      }
      if (
        !b.name ||
        (a.path.split("/properties/")[0] !== b.path.split("/properties/")[0] &&
          c.kind === "property-removed")
      )
        continue;
      const type = overlap(a.types, b.types);
      if (!type) continue;
      const same = a.parent === b.parent;
      const names = editSimilarity(a.name, b.name),
        common = overlap(a.words, b.words);
      const structure = overlap(a.shape, b.shape);
      if (names < 0.52 && common < 0.45 && structure < 0.8) continue;
      const score = Math.round(
        100 *
          (0.38 * names +
            0.22 * common +
            0.19 * type +
            0.11 * (same ? 1 : overlap(tokens(a.parent), tokens(b.parent))) +
            0.1 * (a.shape.length ? structure : names)),
      );
      if (score < 58 && !(structure >= 0.8 && same)) continue;
      candidates.push({
        from: a.path,
        to: b.path,
        confidence: score,
        ambiguous: false,
        evidence: [
          same ? "Same parent" : "Different parent",
          "Name " + Math.round(names * 100) + "%",
          "Tokens " + Math.round(common * 100) + "%",
          "Type overlap " + Math.round(type * 100) + "%",
          ...(a.shape.length
            ? ["Child shape " + Math.round(structure * 100) + "%"]
            : []),
        ],
      });
    }
    candidates.sort(
      (x, y) => y.confidence - x.confidence || x.to.localeCompare(y.to),
    );
    for (const item of candidates.slice(0, 3)) {
      if (item.confidence + 5 < candidates[0].confidence) break;
      item.ambiguous =
        (candidates[1]?.confidence ?? -10) + 5 >= candidates[0].confidence ||
        item.confidence < 75;
      suggestions.push(item);
    }
  }
  const seen = new Set<string>(),
    duplicates = new Set<string>();
  for (const s of suggestions) {
    if (seen.has(s.to)) duplicates.add(s.to);
    seen.add(s.to);
  }
  for (const s of suggestions)
    if (duplicates.has(s.to) || truncated) s.ambiguous = true;
  return {
    score: compatibilityScore(changes),
    formula:
      "100 minus 20 per breaking and 5 per warning, minimum 0. Advisory only.",
    suggestions,
    truncated,
    fixes: changes.map((c) => recommendation(c, direction)),
  };
}
