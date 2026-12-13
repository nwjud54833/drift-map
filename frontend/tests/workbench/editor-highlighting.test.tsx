import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import JsonInputEditor from "@/components/workbench/json-input-editor";

describe("code editor highlighting", () => {
  it.each([
    ["formatted JSON", '{\n  "ready" : false,\n  "count": 1e-3\n}'],
    ["OpenAPI YAML", "openapi: 3.0.0\ninfo:\n  title: Example\n"],
  ])("does not mark valid %s text as invalid", (_, value) => {
    const html = renderToStaticMarkup(<JsonInputEditor id="example" label="Example" value={value} onChange={() => {}} />);
    expect(html).toContain('wrap="off"');
    if (value.startsWith("openapi")) expect(html).toContain('class="je-token je-key">openapi</span>');
    expect(html).not.toContain("je-token je-invalid");
    if (value.startsWith("{")) expect(html).toContain('class="je-token je-boolean">false</span>');
  });
});
