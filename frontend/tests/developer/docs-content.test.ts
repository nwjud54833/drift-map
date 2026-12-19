import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ACTION_PIN_REF, ACTION_PIN_SHA, DOC_ARTICLES, findDocArticle, getAdjacentDocs } from "@/lib/developer/docs-content";
import { RULE_CATALOG, RULE_LABELS } from "@/lib/driftmap/rule-catalog";
import integrations from "@/lib/developer/integrations.json";

describe("developer documentation content", () => {
  it("contains exactly 59 unique, non-empty articles with valid navigation links", () => {
    expect(DOC_ARTICLES).toHaveLength(59);
    const slugs = new Set(DOC_ARTICLES.map((article) => article.slug));
    expect(slugs.size).toBe(59);

    for (const article of DOC_ARTICLES) {
      expect(article.title.trim().length).toBeGreaterThan(0);
      expect(article.lead.trim().length).toBeGreaterThan(0);
      expect(article.detail.trim().length).toBeGreaterThan(0);
      expect(article.sections.length).toBeGreaterThan(0);
      for (const rel of article.relatedSlugs) {
        expect(findDocArticle(rel), `broken relatedSlug "${rel}" in "${article.slug}"`).toBeDefined();
      }
      expect(article.lead + article.detail).not.toContain("0.1.1");
    }

    const first = getAdjacentDocs("");
    expect(first.prev).toBeNull();
    expect(first.next).not.toBeNull();
  });

  it("keeps the rule reference table in parity with RULE_LABELS", () => {
    expect(RULE_CATALOG.map((entry) => entry.id)).toEqual(Object.keys(RULE_LABELS));
    const rulesDoc = findDocArticle("rules");
    expect(rulesDoc).toBeDefined();
    const rows = rulesDoc?.sections[0]?.table?.rows ?? [];
    expect(rows.map((row) => row[0])).toEqual(Object.keys(RULE_LABELS));
  });

  it("pins GitHub Actions to a verified 40-character commit SHA and includes downloadable fixtures", () => {
    expect(ACTION_PIN_SHA).toMatch(/^[0-9a-f]{40}$/);
    const gh = integrations.find((item) => item.id === "github-actions");
    expect(gh?.code).toContain(ACTION_PIN_REF);
    expect(gh?.code).not.toContain("drift-map@v2.5.12");

    for (const file of [
      "payment-webhook-baseline.json",
      "payment-webhook-candidate.json",
      "openapi-catalog-baseline.yaml",
      "openapi-catalog-candidate.yaml",
      "rules.example.json",
    ]) {
      const fullPath = resolve(process.cwd(), "public/developer/examples", file);
      expect(existsSync(fullPath), `missing fixture ${file}`).toBe(true);
      expect(readFileSync(fullPath, "utf8").trim().length).toBeGreaterThan(0);
    }
  });
});
