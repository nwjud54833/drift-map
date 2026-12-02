import { describe, expect, it } from "vitest";
import { inferContract } from "@/lib/contract/infer";
import { buildDiff, compareContracts } from "@/lib/contract/compare";
import type { ContractChange, ContractSnapshot, OpenApiContract, PayloadSample } from "@/lib/contract/types";
import { buildPrImpactSummary } from "@/lib/workbench/pr-summary";

function samples(values: PayloadSample["value"][]): PayloadSample[] {
  return values.map((value, index) => ({
    id: `sample-${index}`,
    label: `sample-${index}`,
    value,
    source: "paste",
    capturedAt: "2026-12-01T00:00:00.000Z",
  }));
}

describe("buildPrImpactSummary", () => {
  it("builds a Breaking Changes Detected PR summary with counts, ordered bullets, and footer link", () => {
    const baseline = inferContract(samples([{ orderId: "o-1", customer: { email: "a@b.co" }, total: 120 }]));
    const candidate = inferContract(
      samples([
        { orderId: "o-1", customer: {}, total: "120", note: "ok", requiredTag: "v1" },
        { orderId: "o-1", customer: {}, total: "120", requiredTag: "v1" },
      ]),
    );
    const changes = compareContracts(baseline, candidate, "response");
    const diff = buildDiff("base-1", "cand-1", "response", changes);

    const markdown = buildPrImpactSummary({
      workspaceName: "Orders API",
      baselineLabel: "v1.0",
      candidateLabel: "v1.1",
      direction: "response",
      diff,
    });

    expect(markdown).toContain("### 🚨 Breaking Changes Detected");
    expect(markdown).toContain("`Orders API` (`v1.0` → `v1.1` · `response`)");
    expect(markdown).toContain(`**${diff.summary.breaking}** breaking`);
    expect(markdown).toContain(`**${diff.summary.warning}** warning`);
    expect(markdown).toContain(`**${diff.summary.warning + diff.summary.safe + diff.summary.info}** non-breaking`);
    expect(markdown).toContain(`**${diff.summary.total}** total changes`);
    expect(markdown).toContain("- **BREAKING** `/customer/email`");
    expect(markdown).toContain("- **BREAKING** `/total`");
    expect(markdown).toContain("- **WARNING** `/requiredTag`");
    expect(markdown).toContain("- **SAFE** `/note`");
    expect(markdown.indexOf("/customer/email")).toBeLessThan(markdown.indexOf("/note"));
    expect(markdown).toContain("[DriftMap Workbench](https://driftmap.in/workbench)");
  });

  it("builds a No Breaking Changes PR summary for safe/empty comparisons and includes OpenAPI paths", () => {
    const emptyDiff = buildDiff("b1", "c1", "response", []);
    const emptyMarkdown = buildPrImpactSummary({
      workspaceName: "Billing API",
      baselineLabel: "v2.0",
      candidateLabel: "v2.0",
      direction: "response",
      diff: emptyDiff,
    });

    expect(emptyMarkdown).toContain("### ✅ No Breaking Changes");
    expect(emptyMarkdown).toContain("**0** breaking · **0** warning · **0** non-breaking (0 safe, 0 info) · **0** total changes");
    expect(emptyMarkdown).toContain("No contract path changes detected between baseline and candidate.");
    expect(emptyMarkdown).toContain("https://driftmap.in/workbench");

    const openApiBaseline: OpenApiContract = {
      kind: "openapi",
      version: "3.0",
      title: "Orders",
      document: {},
      operations: [],
      nodes: [],
    };
    const safeDiff = buildDiff("oa-1", "oa-2", "response", [
      {
        id: "oa-change",
        pointer: "/paths/~1v2~1orders/get",
        kind: "endpoint-added",
        severity: "safe",
        title: "Endpoint added",
        explanation: "Added a new read endpoint.",
        before: null,
        after: {
          pointer: "/paths/~1v2~1orders/get",
          label: "get",
          kinds: ["object"],
          presentInSamples: 0,
          totalSamples: 0,
          required: false,
          examples: [],
        },
      },
    ]);
    void (openApiBaseline as unknown as ContractSnapshot);
    const openApiMarkdown = buildPrImpactSummary({
      workspaceName: "Orders Spec",
      baselineLabel: "openapi-v1",
      candidateLabel: "openapi-v2",
      direction: "response",
      diff: safeDiff,
    });

    expect(openApiMarkdown).toContain("### ✅ No Breaking Changes");
    expect(openApiMarkdown).toContain("- **SAFE** `/paths/~1v2~1orders/get` — Endpoint added");
  });

  it("sanitizes backticks and truncates very large change lists cleanly", () => {
    const manyChanges: ContractChange[] = Array.from({ length: 28 }, (_, index) => ({
      id: `c-${index}`,
      pointer: `/field_${index}\`name`,
      kind: "field-added",
      severity: "safe",
      title: "Field\nadded",
      explanation: "Safe addition",
      before: null,
      after: {
        pointer: `/field_${index}`,
        label: `field_${index}`,
        kinds: ["string"],
        presentInSamples: 1,
        totalSamples: 1,
        required: false,
        examples: [],
      },
    }));
    const diff = buildDiff("b", "c", "response", manyChanges);
    const markdown = buildPrImpactSummary({
      workspaceName: "Big`Workspace\nName",
      baselineLabel: "b",
      candidateLabel: "c",
      direction: "response",
      diff,
    });

    expect(markdown).toContain("`Big'Workspace Name`");
    expect(markdown).toContain("`/field_0'name` — Field added");
    expect(markdown).toContain("… and 3 more changes.");
  });
});
