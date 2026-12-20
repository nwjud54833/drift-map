import { compareContracts } from "@/lib/contract/compare";
import { insights } from "@/lib/contract/insights";
import type { StoredContract, ContractDirection } from "@/lib/contract/types";
export function analyze(
  a: StoredContract,
  b: StoredContract,
  direction: ContractDirection,
) {
  const changes = compareContracts(a, b, direction);
  const { fixes, ...meta } = insights(a, b, changes, direction);
  const byPath = new Set(changes.map((x) => x.pointer));
  const describe = (n: (typeof a.nodes)[number] | null) =>
    n
      ? n.kinds.join(" | ") +
        (n.totalSamples ? (n.required ? " · required" : " · optional") : "")
      : "—";
  const rows = changes.map((c, i) => ({
    pointer: c.pointer,
    severity: c.severity as string,
    title: c.title,
    explanation: c.explanation,
    left: describe(c.before),
    right: describe(c.after),
    fix: fixes[i],
  }));
  const old = new Map(a.nodes.map((n) => [n.pointer, n]));
  for (const n of b.nodes) {
    const l = old.get(n.pointer);
    if (
      l &&
      !byPath.has(n.pointer) &&
      describe(l) === describe(n) &&
      !("kind" in a)
    )
      rows.push({
        pointer: n.pointer,
        severity: "unchanged",
        left: describe(l),
        right: describe(n),
        title: "Same shape",
        explanation: "No type or presence change.",
        fix: "",
      });
  }
  return { ...meta, rows };
}
export type Analysis = ReturnType<typeof analyze>;
