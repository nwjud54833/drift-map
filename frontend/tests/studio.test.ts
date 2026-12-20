import { it, expect } from "vitest";
import { infer, compare } from "@/lib/developer/engine";
import { analyze } from "@/components/studio/analysis";
it("suggests normalized moves without suppressing breaking decisions", () => {
  const r = compare(
    { customer: { orderId: 2 } },
    { order_id: 2 },
    { insights: true },
  );
  expect(r.breaking).toBe(true);
  expect(r.insights?.suggestions[0]).toMatchObject({
    from: "/customer/orderId",
    to: "/order_id",
  });
  expect(r.insights?.score).toBeLessThan(100);
  expect(compare({ x: 1 }, { x: 1 })).not.toHaveProperty("insights");
});
it("retains ambiguous alternatives, rejects unrelated types and exposes no values", () => {
  const a = infer({ orderId: "sensitive" }),
    b = infer({
      a: { orderId: "sensitive" },
      b: { orderId: "sensitive" },
      order_id: 123,
    });
  const r = analyze(a, b, "response");
  expect(r.suggestions).toHaveLength(2);
  expect(r.suggestions.every((x) => x.ambiguous)).toBe(true);
  expect(JSON.stringify(r)).not.toContain("sensitive");
  expect(analyze(a, a, "response").score).toBe(100);
});

it("treats a mixed request enum replacement as a breaking removal", () => {
  const spec = (values: string[]) => ({
    openapi: "3.0.3",
    info: { title: "Test", version: "1" },
    paths: {
      "/a": {
        get: {
          parameters: [
            {
              name: "sort",
              in: "query",
              schema: { type: "string", enum: values },
            },
          ],
          responses: { "200": { description: "OK" } },
        },
      },
    },
  });
  expect(compare(spec(["A", "B"]), spec(["A", "C"])).changes).toContainEqual(
    expect.objectContaining({ kind: "enum-changed", severity: "breaking" }),
  );
});
