import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiFlowDiagram } from "@/components/motion/api-flow-diagram";
import { CodeBlockReveal } from "@/components/motion/code-block-reveal";
import { PageMotion } from "@/components/motion/page-motion";
import { ScrollReveal } from "@/components/motion/scroll-reveal";
import { EXAMPLE_DIFF_PRESETS } from "@/lib/workbench/example-presets";
import { compareExample } from "@/lib/workbench/landing-comparison";

const examples = EXAMPLE_DIFF_PRESETS.filter((preset) => !preset.yaml).map(
  ({ name, direction, baseline, candidate }) => ({
    name,
    direction,
    before: baseline,
    after: candidate,
    result: compareExample(baseline, candidate, direction),
  }),
);

describe("GSAP motion layer SSR accessibility", () => {
  it("renders real breaking and compatible schema findings in ApiFlowDiagram", () => {
    const html = renderToStaticMarkup(<ApiFlowDiagram examples={examples} />);
    expect(html).toContain('id="api-flow"');
    expect(html).toContain("Old Schema · v1");
    expect(html).toContain("New Schema · v2");
    expect(html).toContain("/data/currency");
    expect(html).toContain("Breaking drift");
    expect(html).toContain("Red = breaking change");
    expect(html).not.toContain('style="opacity:0"');
  });

  it("renders Order Fulfillment compatible findings without claiming breaking changes", () => {
    const orderExample = examples.find((ex) => ex.name.toLowerCase().includes("order"));
    expect(orderExample).toBeDefined();
    const html = renderToStaticMarkup(<ApiFlowDiagram examples={[orderExample!]} />);
    expect(html).toContain("Compatible");
    expect(html).toContain("Green = compatible change");
    expect(html).not.toContain("Breaking drift");
  });

  it("keeps wrapped content visible during SSR across ScrollReveal, CodeBlockReveal, and PageMotion", () => {
    const revealHtml = renderToStaticMarkup(
      <ScrollReveal>
        <p data-motion-item>Accessible section</p>
      </ScrollReveal>,
    );
    const codeHtml = renderToStaticMarkup(
      <CodeBlockReveal>
        <pre>
          <code>npx driftmap-cli diff</code>
        </pre>
      </CodeBlockReveal>,
    );
    const pageHtml = renderToStaticMarkup(
      <PageMotion variant="auth">
        <main className="auth-page">Sign in content</main>
      </PageMotion>,
    );

    expect(revealHtml).toContain("Accessible section");
    expect(revealHtml).not.toContain("opacity:0");
    expect(codeHtml).toContain("npx driftmap-cli diff");
    expect(codeHtml).not.toContain("opacity:0");
    expect(pageHtml).toContain("Sign in content");
    expect(pageHtml).toContain('data-page-motion="auth"');
  });
});
