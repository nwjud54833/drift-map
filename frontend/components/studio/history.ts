import type { ContractSnapshot, ContractDirection } from "@/lib/contract/types";
import { compareContracts } from "@/lib/contract/compare";
import { compatibilityScore } from "@/lib/contract/insights";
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
      diff = prev ? compareContracts(prev.contract, s.contract, direction) : null;
    const changes =
      diff?.map(({ pointer, severity, title }) => ({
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
      score: diff ? compatibilityScore(diff) : null,
      breaking: changes.filter((c) => c.severity === "breaking").length,
      changes,
    };
  });
}
