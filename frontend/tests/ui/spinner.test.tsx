import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Spinner, type SpinnerVariant } from "@/components/ui/spinner";

const EXPECTED_CHILDREN: Record<SpinnerVariant, { rootClass: string; childCount: number }> = {
  plane: { rootClass: "sk-plane", childCount: 0 },
  chase: { rootClass: "sk-chase", childCount: 6 },
  bounce: { rootClass: "sk-bounce", childCount: 2 },
  wave: { rootClass: "sk-wave", childCount: 5 },
  pulse: { rootClass: "sk-pulse", childCount: 0 },
  flow: { rootClass: "sk-flow", childCount: 3 },
  swing: { rootClass: "sk-swing", childCount: 2 },
  circle: { rootClass: "sk-circle", childCount: 12 },
  "circle-fade": { rootClass: "sk-circle-fade", childCount: 12 },
  grid: { rootClass: "sk-grid", childCount: 9 },
  fold: { rootClass: "sk-fold", childCount: 4 },
  wander: { rootClass: "sk-wander", childCount: 4 },
};

describe("SpinKit Spinner primitive", () => {
  it("defaults to the grid variant and renders all 12 SpinKit variants with the exact DOM structure", () => {
    const defaultHtml = renderToStaticMarkup(<Spinner />);
    expect(defaultHtml).toContain('class="sk-grid"');

    for (const [variant, { rootClass, childCount }] of Object.entries(EXPECTED_CHILDREN)) {
      const html = renderToStaticMarkup(<Spinner variant={variant as SpinnerVariant} />);
      expect(html).toContain(`class="${rootClass}"`);
      expect(html).toContain('aria-hidden="true"');
      const innerSpans = html.match(/<span class="sk-[a-z-]+"><\/span>/g) ?? [];
      expect(innerSpans).toHaveLength(childCount);
    }
  });

  it("applies custom --sk-size, --sk-color, centering, and standalone accessible label", () => {
    const html = renderToStaticMarkup(
      <Spinner variant="wave" size={20} color="#00e676" center label="Syncing workspace" />,
    );
    expect(html).toContain('class="sk-wave sk-center"');
    expect(html).toContain("--sk-size:20px");
    expect(html).toContain("--sk-color:#00e676");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Syncing workspace"');
    expect(html).not.toContain('aria-hidden="true"');
  });

  it("imports spinkit.css in the root layout and disables motion under prefers-reduced-motion", () => {
    const layoutSource = readFileSync(resolve(process.cwd(), "app/layout.tsx"), "utf8");
    const cssSource = readFileSync(resolve(process.cwd(), "app/spinkit.css"), "utf8");

    expect(layoutSource).toContain('import "./spinkit.css";');
    expect(cssSource).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
