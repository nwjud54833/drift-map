import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: "https://driftmap.in/", changeFrequency: "weekly", priority: 1 },
    { url: "https://driftmap.in/pricing", changeFrequency: "weekly", priority: 0.8 },
    { url: "https://driftmap.in/downloads", changeFrequency: "monthly", priority: 0.7 },
    { url: "https://driftmap.in/downloads/vscode", changeFrequency: "monthly", priority: 0.7 },
    { url: "https://driftmap.in/downloads/cli", changeFrequency: "monthly", priority: 0.7 },
    { url: "https://driftmap.in/docs", changeFrequency: "weekly", priority: 0.8 },
    { url: "https://driftmap.in/docs/playground", changeFrequency: "weekly", priority: 0.7 },
    { url: "https://driftmap.in/docs/api-reference", changeFrequency: "weekly", priority: 0.7 },
    { url: "https://driftmap.in/docs/integrations", changeFrequency: "weekly", priority: 0.7 },
    { url: "https://driftmap.in/integrations", changeFrequency: "monthly", priority: 0.7 },
    { url: "https://driftmap.in/integrations/mcp", changeFrequency: "monthly", priority: 0.7 },
    { url: "https://driftmap.in/docs/sdk/javascript", changeFrequency: "monthly", priority: 0.6 },
    { url: "https://driftmap.in/docs/sdk/python", changeFrequency: "monthly", priority: 0.6 },
    { url: "https://driftmap.in/privacy", changeFrequency: "yearly", priority: 0.3 },
    { url: "https://driftmap.in/terms", changeFrequency: "yearly", priority: 0.3 },
  ];
}
