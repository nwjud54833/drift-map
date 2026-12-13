import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WorkbenchScene } from "@/components/driftmap/workbench-scene";
import { EXAMPLE_DIFF_PRESETS } from "@/lib/workbench/example-presets";
import { compareExample } from "@/lib/workbench/landing-comparison";

const examples = EXAMPLE_DIFF_PRESETS.filter(preset => !preset.yaml).map(({ name, direction, baseline, candidate }) => ({
  name, direction, before: baseline, after: candidate, result: compareExample(baseline, candidate, direction),
}));

describe("interactive landing comparison", () => {
  it("links the terrain to real breaking paths in the payment example", () => {
    const html = renderToStaticMarkup(<WorkbenchScene examples={examples} />);
    expect(html.match(/class="map-pin"/g)).toHaveLength(2);
    expect(html).toContain("/data/currency");
    expect(html).toContain("number → object");
    expect(html).toContain("Breaking changes detected");
  });

  it("removes breaking markers for the order example", () => {
    const html = renderToStaticMarkup(<WorkbenchScene examples={[examples[1]]} />);
    expect(html).not.toContain('class="map-pin"');
    expect(html).toContain("No breaking changes");
    expect(html).toContain("warning");
    expect(html).toContain("safe");
  });

  it("reports identical samples and rejects malformed input", () => {
    const { before, direction } = examples[0];
    expect(compareExample(before, before, direction).findings).toEqual([]);
    expect(() => compareExample(before, "{", direction)).toThrow();
  });
});
