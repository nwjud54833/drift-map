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

import { timeline } from "@/components/studio/history";
it("orders real versions by instant and never scores the first", () => {
  const snap = (id: string, date: string) => ({
    id,
    createdAt: date,
    workspaceId: "1",
    versionLabel: id,
    notes: "",
    samples: [],
    sourceFileName: null,
    contract: infer(id === "1" ? { a: 1, b: 2 } : { a: 2 }),
  });
  const rows = timeline(
    [snap("2", "2026-02-01T00:01Z"), snap("1", "2026-02-01T01:59+02:00")],
    "response",
  );
  expect(rows[0].score).toBeNull();
  expect(rows[1]).toMatchObject({ breaking: 1, previous: "1", score: 80 });
});

import { impact, trace } from "@/components/studio/impact";
it("traces declared consumers once through cycles", () => {
  const d = impact(
    "/a -> service:x\nservice:x -> app:y\napp:y -> service:x\n/abc -> app:z",
    analyze(infer({ a: 1 }), infer({ b: 1 }), "response").rows,
  );
  expect(d.consumers).toEqual(["service:x", "app:y"]);
  expect(trace(d.affected, "app:y")).toEqual(["/a", "service:x", "app:y"]);
  expect(() => impact("unknown", [])).toThrow();
});

import { mock, snippets } from "@/components/studio/mock";
it("simulates JSON without interpreting scripts or unsafe schemas", () => {
  const schema = {
    type: "object",
    properties: { a: { type: "integer", minimum: 4 } },
    required: ["a"],
  };
  expect(mock(schema)).toEqual({ a: 4 });
  expect(() => mock(schema, {})).toThrow();
  expect(() => mock({ type: "string", pattern: "evil" })).toThrow();
  expect(snippets("POST", "/orders", "{}").Fetch).toContain("example.invalid");
});

import { format, summary } from "@/components/studio/report";
it("excludes samples and escapes HTML and formula injection in exports", () => {
  const r = summary(
    analyze(infer({ a: "customer-private" }), infer({ b: 2 }), "response"),
    "=1",
    "<script>",
    [],
  );
  expect(format(r, "html")).not.toContain("<script>");
  expect(format(r, "csv")).toContain("'=1");
  expect(format(r, "json")).not.toContain("customer-private");
});

it("handles 3.1 null unions, security and saved Postman examples without scripts", () => {
  const op = (schema: unknown, security: unknown[] = []) => ({
    openapi: "3.1.0",
    security,
    info: { title: "test", version: "1" },
    paths: {
      "/a": {
        get: {
          responses: {
            "200": {
              description: "ok",
              content: { "application/json": { schema } },
            },
          },
        },
      },
    },
  });
  const report = compare(
    op({ type: "string" }),
    op({ type: ["string", "null"] }, [{ key: [] }]),
  );
  expect(report.changes.map((c) => c.kind)).toEqual(
    expect.arrayContaining(["nullability-changed", "parameter-changed"]),
  );
  expect(() => infer(op({ $ref: "https://example.org" }))).toThrow();
  const collection = {
    info: {
      name: "Demo",
      schema:
        "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    item: [
      {
        request: { method: "GET", url: "https://host/items" },
        event: [{ script: { exec: ["throw Error()"] } }],
        response: [{ code: 200, body: '{"id":1}' }],
      },
    ],
  };
  expect(infer(collection)).toMatchObject({ operations: [{ path: "/items" }] });
  expect(
    infer({
      swagger: "2.0",
      info: { title: "Legacy", version: "1" },
      paths: {
        "/x": {
          get: {
            responses: {
              200: { description: "ok", schema: { type: "string" } },
            },
          },
        },
      },
    }),
  ).toMatchObject({ operations: [{ path: "/x" }] });
});

it("matches only pointer segment boundaries in both directions", () => {
  const rows=analyze(infer({order:{id:1}, lines:[1]}),infer({order:{}, extra:true}),"response").rows
  const model=impact("/order -> app:shop\n/lines/* -> service:orders\n/orders -> app:other",rows)
  expect(model.consumers.sort()).toEqual(["app:shop","service:orders"])
})

it("distinguishes tightening OAuth scopes from relaxing them", () => {
  const spec = (scopes: string[]) => ({
    openapi: "3.1.0", info: { title: "scope", version: "1" },
    paths: { "/items": { get: { security: [{oauth: scopes}], responses: {200:{description:"ok"}} } } },
  });
  expect(() => infer(spec(Array(257).fill("read")))).toThrow();
  const one = spec(["read"]), two = spec(["read","edit"]);
  expect(compare(one, two).breaking).toBe(true);
  expect(compare(two, one).changes[0].severity).toBe("warning");
  expect(compare(two, spec(["edit","read"])).changes).toHaveLength(0);
});
it("compares own properties and escapes required-field pointers", () => {
  const spec = (required: string[], properties: object) => ({
    openapi: "3.1.0", info: { title: "props", version: "1" },
    paths: { "/items": { get: { responses: {200:{description:"ok",content:{"application/json":{schema:{type:"object",properties,required}}}}} } } },
  });
  const keys = {"a/b~": {type:"string"}};
  const results = compare(spec(["a/b~"], {...keys, constructor:{type:"string"}}),spec([], keys));
  expect(results.changes.some(x => x.kind === "property-removed" && x.pointer.endsWith("/constructor"))).toBe(true);
  expect(results.changes.some(x => x.pointer.endsWith("/required/a~1b~0"))).toBe(true);
});
it("rejects impossible mocks and validates Unicode and enum bounds", () => {
  expect(()=>mock({type:"object",required:["missing"]})).toThrow();
  expect(()=>mock({type:"string",nullable:true, enum:["ok"]},null)).toThrow();
  expect(mock({type:"string",maxLength:1},"💡")).toBe("💡");
  expect(mock({type:"integer",minimum:1.1,maximum:2.2})).toBe(2);
});

it("keeps history aligned with Studio without disclosing samples or unchanged rows", () => {
  const spec = infer({ openapi: "3.0.3", info: { title: "Cart", version: "1" }, paths: { "/cart": { get: { responses: { "200": { description: "Cart" } } } } } });
  const base = infer({ customer_id: "private", same: 1 });
  const next = infer({ customerId: "private", same: 1 });
  const snapshots = [base, base, next, spec].map((contract, i) => ({
    id: String(i), versionLabel: "v" + i, createdAt: new Date(i * 1000).toISOString(), contract,
  }));
  const history = timeline(snapshots, "response");
  expect(history[1]).toMatchObject({ score: 100, changes: [] });
  expect(history[3].score).toBeNull();
  for (let i = 1; i < snapshots.length; i++) {
    const full = analyze(snapshots[i - 1].contract, snapshots[i].contract, "response");
    expect(history[i].score).toBe(full.score);
    expect(history[i].changes).toEqual(full.rows
      .filter(row => row.severity !== "unchanged")
      .map(({ pointer, severity, title }) => ({ pointer, severity, title })));
  }
  expect(JSON.stringify(history)).not.toContain("private");
});
