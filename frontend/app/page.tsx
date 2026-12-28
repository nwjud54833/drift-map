import { buildTour } from "@/lib/motion/tour";
import { ProductTour } from "@/components/motion/product-tour";
import Link from "next/link";
import { LandingFaq } from "@/components/driftmap/landing-faq";
import { WorkbenchScene } from "@/components/driftmap/workbench-scene";
import { ApiFlowDiagram } from "@/components/motion/api-flow-diagram";
import { EXAMPLE_DIFF_PRESETS } from "@/lib/workbench/example-presets";
import { compareExample } from "@/lib/workbench/landing-comparison";
import "./landing-stage.css";
import { LandingV4 } from "@/components/driftmap/landing-v4";
import { SEO_METADATA } from "@/lib/seo/metadata";
import { FAQ_PAGE_SCHEMA, SOFTWARE_APPLICATION_SCHEMA, serializeJsonLd } from "@/lib/seo/structured-data";

export const metadata = SEO_METADATA.home;

const examples = [
  ...EXAMPLE_DIFF_PRESETS.filter(preset => !preset.yaml),
  {
    name: "Customer Profile API",
    direction: "response" as const,
    baseline: JSON.stringify([{customer: {email: "taylor@example.com", age: 34}}, {customer: {email:"sam@example.com", age: 29}}]),
    candidate: JSON.stringify([{customer: {age: null, loyalty_tier: "gold"}}, {customer: {age: 29}}]),
  },
].map(preset => ({
  name: preset.name, direction: preset.direction,
  before: JSON.stringify(JSON.parse(preset.baseline), null, 2),
  after: JSON.stringify(JSON.parse(preset.candidate), null, 2),
  result: compareExample(preset.baseline, preset.candidate, preset.direction),
}));

const tour = buildTour();

export default function HomePage() {
  return (
    <>
      <LandingV4
        faq={<div>{process.env.DRIFTMAP_AI_LANDING==="on"&&<section className="mx-auto max-w-3xl px-6 py-10"><h2 className="text-2xl">DriftMap Intelligence</h2><p className="my-3">Explore a finding, plan a migration and prepare regression tests in the Workbench. Local Analysis works without a model key.</p><Link className="underline" href="/docs/ai">Explore contract intelligence</Link></section>}<LandingFaq /></div>}
        scene={<WorkbenchScene examples={examples} />}
        visualizer={<><ProductTour data={tour} /><ApiFlowDiagram examples={examples} /></>}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(SOFTWARE_APPLICATION_SCHEMA) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(FAQ_PAGE_SCHEMA) }} />
    </>
  );
}
