import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("local Geist font configuration", () => {
  it("loads GeistSans and GeistMono from the local geist package instead of next/font/google", () => {
    const layoutSource = readFileSync(resolve(process.cwd(), "app/layout.tsx"), "utf8");
    const globalsSource = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");

    expect(layoutSource).toContain('import { GeistSans } from "geist/font/sans"');
    expect(layoutSource).toContain('import { GeistMono } from "geist/font/mono"');
    expect(layoutSource).toContain("${GeistSans.variable}");
    expect(layoutSource).toContain("${GeistMono.variable}");
    expect(layoutSource).not.toMatch(/\bGeist\b|\bGeist_Mono\b/);
    expect(globalsSource).toContain("--font-geist: var(--font-geist-sans)");
  });
});
