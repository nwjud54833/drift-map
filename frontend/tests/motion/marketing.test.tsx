import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { marketingRoute } from "@/components/motion/marketing-scroll";
import { ProductTour } from "@/components/motion/product-tour";
import { SilverNet } from "@/components/motion/silver-net";
import { buildTour } from "@/lib/motion/tour";
import { compareExample } from "@/lib/workbench/landing-comparison";
import { DiagnosticPreview, InstallGuide } from "@/app/downloads/interactive";
import manifest from "@/lib/downloads/manifest.json";

describe("public experience", () => {
  const tour = buildTour();
  it("limits scroll enhancement to public marketing routes", () => {
    for (const path of ["/", "/pricing", "/downloads", "/downloads/cli", "/downloads/vscode"]) expect(marketingRoute(path)).toBe(true);
    for (const path of ["/workbench","/signup","/signin","/account","/admin","/downloads/private","/billing","/settings/developer-access"]) expect(marketingRoute(path)).toBe(false);
  });
  it("renders both order inputs and eight chapters without JavaScript", () => {
    const html = renderToStaticMarkup(<ProductTour data={tour}/>);
    expect(html).toContain("order.v1.json");
    expect(html).toContain("order.v2.json");
    expect(html.match(/aria-controls="order-evidence"/g)).toHaveLength(8);
    expect(html.match(/aria-controls="tour-detail"/g)).toHaveLength(8);
    expect(html).not.toContain("opacity:0");
    expect(html.replace(/<[^>]*>/g,"").replaceAll("&quot;",'"')).toContain('"customer_id": 12');
  });
  it("does not silently accept a rename or fabricate a migration", () => {
    expect(tour.rename).toMatchObject({ from: "/customer_id", to: "/customerId" });
    expect(tour.summary.breaking).toBe(3);
    expect(tour.history[1].breaking).toBe(2);
    expect(tour.rows.find(r => r.pointer === "/total")?.fix).toContain("versioned");
    expect(tour.guidance).toContain("old property");
    expect(tour.guidance).not.toContain("Possible rename");
    expect(tour.report).toBe(compareExample(tour.before, tour.after, "response").markdown);
  });
  it("traces declared consumer edges, a generated sample and GraphQL removal", () => {
    expect(tour.paths[1]).toEqual(["/currency","service:checkout","app:receipts"]);
    expect(tour.graphql).toMatchObject({pointer:"/graphql/Order/currency",severity:"breaking"});
    expect(JSON.parse(tour.sample)).toMatchObject({currency:"USD",total:1});
  });
  it("provides the static sky before WebGL initialization", () => {
    const html=renderToStaticMarkup(<SilverNet/>);
    expect(html).toContain("<svg");
    expect(html).not.toContain("canvas");
  });
  it("identifies the exact archive and makes no installation claim", () => {
    for (const tool of ["cli","vscode"] as const) {
      const html=renderToStaticMarkup(<InstallGuide tool={tool}/>);
      expect(html).toContain(manifest[tool].name);
      expect(html).toContain(manifest[tool].version);
      expect(html).not.toMatch(/installed successfully/i);
    }
    expect(renderToStaticMarkup(<DiagnosticPreview/>)).toContain("currency removed");
  });
});
