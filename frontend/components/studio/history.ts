import type { ContractSnapshot, ContractDirection } from "@/lib/contract/types";
import { analyze } from "./analysis";
export function timeline(
  items: Pick<
    ContractSnapshot,
    "id" | "versionLabel" | "createdAt" | "contract"
  >[],
  direction: ContractDirection,
) {
  const ordered = items
    .slice()
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  return ordered.map((s, i) => {
    const prev = ordered[i - 1],
      diff = prev ? analyze(prev.contract, s.contract, direction) : null;
    const changes =
      diff?.rows
        .filter((r) => r.severity !== "unchanged")
        .map(({ pointer, severity, title }) => ({
          pointer,
          severity,
          title,
        })) ?? [];
    return {
      id: s.id,
      label: s.versionLabel,
      previous: prev?.id,
      from: prev?.versionLabel,
      date: new Date(s.createdAt).toISOString(),
      score: diff?.score ?? null,
      breaking: changes.filter((c) => c.severity === "breaking").length,
      changes,
    };
  });
}
