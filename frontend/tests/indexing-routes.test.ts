import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

describe("search indexing routes", () => {
  it("allows public pages and disallows API and admin routes", () => {
    expect(robots()).toEqual({
      rules: { userAgent: "*", allow: ["/", "/docs", "/pricing", "/privacy", "/terms"], disallow: ["/api/", "/admin", "/workbench"] },
      sitemap: "https://driftmap.in/sitemap.xml",
      host: "https://driftmap.in",
    });
  });

  it("lists public pages and excludes the private Workbench", () => {
    expect(sitemap().map(({ url }) => url)).toEqual([
      "https://driftmap.in/",
      "https://driftmap.in/pricing",
      "https://driftmap.in/downloads",
      "https://driftmap.in/downloads/vscode",
      "https://driftmap.in/downloads/cli",
      "https://driftmap.in/docs",
      "https://driftmap.in/docs/playground",
      "https://driftmap.in/docs/api-reference",
      "https://driftmap.in/docs/integrations",
      "https://driftmap.in/integrations",
      "https://driftmap.in/integrations/mcp",
      "https://driftmap.in/docs/sdk/javascript",
      "https://driftmap.in/docs/sdk/python",
      "https://driftmap.in/privacy",
      "https://driftmap.in/terms",
    ]);
  });
});
