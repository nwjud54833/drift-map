import { parsePayloadText } from "@/lib/contract/parse";
import { buildMarkdownReportFromDiff } from "@/lib/contract/export";
import { inferContract } from "@/lib/contract/infer";
import { compareContracts, buildDiff } from "@/lib/contract/compare";
import type { ContractDirection } from "@/lib/contract/types";

export function compareExample(before: string, after: string, direction: ContractDirection) {
  const left = parsePayloadText(before);
  const right = parsePayloadText(after);
  const baseline = inferContract(left);
  const candidate = inferContract(right);
  const changes = compareContracts(baseline, candidate, direction);
  const diff = buildDiff("baseline", "candidate", direction, changes);
  return {
    markdown: buildMarkdownReportFromDiff({
      workspaceName: "DriftMap example",
      baselineLabel: "Baseline",
      candidateLabel: "Candidate",
      baselineSamples: left.length,
      candidateSamples: right.length,
      direction,
      diff,
    }),
    findings: changes.map(({ id, pointer, severity, title, explanation, before, after }) => ({
      id, pointer, severity, title, explanation,
      baselineValue: before ? JSON.stringify(before.examples[0]) ?? before.kinds.join(" | ") : null,
      candidateValue: after ? JSON.stringify(after.examples[0]) ?? after.kinds.join(" | ") : null,
      before: before?.kinds.join(" | ") ?? "absent",
      after: after?.kinds.join(" | ") ?? "absent",
    })),
    summary: diff.summary,
    samples: left.length + right.length,
    paths: new Set([...baseline.nodes, ...candidate.nodes].map(node => node.pointer)).size,
  };
}
