import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import extras from "@/lib/downloads/extras.json";
import { workflow } from "@/lib/downloads/commands";
import { Catalog } from "@/app/downloads/catalog";
import { compare, infer } from "@/lib/developer/engine";
it("provides eight downloadable tools and templates with exact hashes", () => {
  const html = renderToStaticMarkup(<Catalog full />);
  expect(html.match(/<details/g)).toHaveLength(8);
  for (const artifact of Object.values(extras)) {
    const bytes = readFileSync("public/downloads/" + artifact.name);
    expect(bytes.length).toBe(artifact.bytes);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      artifact.sha256,
    );
    expect(html).toContain(artifact.sha256);
    expect(html).toContain('href="/downloads/' + artifact.name + '"');
  }
  expect(
    readFileSync("public/downloads/" + extras.action.name, "utf8").trim(),
  ).toBe(workflow);
  expect(workflow).toContain("sha256sum -c -");
  expect(workflow).not.toMatch(/pull-requests: write|nwjud54833\/drift-map@/);
  expect(workflow).toContain("persist-credentials: false");
});
it("uses importable samples and preserves the real breaking example", () => {
  for (const item of [extras.openapi, extras.postman]) {
    const spec = infer(readFileSync("public/downloads/" + item.name, "utf8"));
    expect("operations" in spec && spec.operations[0].path).toBe("/orders");
  }
  const pair = ["old", "new"].map((k) =>
    readFileSync("public/downloads/examples/" + k + ".json", "utf8"),
  );
  expect(compare(pair[0], pair[1]).summary.breaking).toBe(1);
});
