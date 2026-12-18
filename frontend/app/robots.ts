import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/workbench", "/docs", "/pricing", "/privacy", "/terms"],
      disallow: ["/api/", "/admin"],
    },
    sitemap: "https://driftmap.in/sitemap.xml",
    host: "https://driftmap.in",
  };
}
