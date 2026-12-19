import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingV4 } from "@/components/driftmap/landing-v4";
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

  it("gates the Sell Micro SaaS listing link behind NEXT_PUBLIC_SHOW_LISTING_LINK", () => {
    const prev = process.env.NEXT_PUBLIC_SHOW_LISTING_LINK;
    try {
      delete process.env.NEXT_PUBLIC_SHOW_LISTING_LINK;
      expect(renderToStaticMarkup(<LandingV4 />)).not.toContain("Listed on Sell Micro SaaS");
      process.env.NEXT_PUBLIC_SHOW_LISTING_LINK = "on";
      const html = renderToStaticMarkup(<LandingV4 />);
      expect(html).toContain("Listed on Sell Micro SaaS");
      expect(html).toContain('href="https://sellmicrosaas.com/listing/https-driftmap-in-saas/"');
      expect(html).toContain('target="_blank"');
      expect(html).toContain('rel="noopener noreferrer"');
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_SHOW_LISTING_LINK;
      else process.env.NEXT_PUBLIC_SHOW_LISTING_LINK = prev;
    }
  });
});
