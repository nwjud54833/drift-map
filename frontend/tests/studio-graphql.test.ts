import { it, expect } from "vitest";
import { buildSchema, introspectionFromSchema } from "graphql";
import { compareGraphql } from "@/components/studio/graphql";
const a = "type Query { find(id: ID): [A!]! } type A { id: ID name: String }";
it("compares introspection JSON and SDL without executing a query", () => {
  const json = JSON.stringify({
    data: introspectionFromSchema(buildSchema(a)),
  });
  expect(compareGraphql(json, a).rows).toEqual([]);
  const r = compareGraphql(
    json,
    "type Query { find(id: ID!, options: String!): [A]! } type A { id: ID @deprecated }",
  );
  expect(r.rows.filter((x) => x.severity === "breaking")).toHaveLength(4);
  expect(r.rows.find((x) => x.pointer.endsWith("A/id"))?.severity).toBe("info");
});
it("checks input defaults, enums, unions, interface and operation changes", () => {
  const x =
    a +
    " interface Node { id: ID } enum E { A B } input Filter { k: Int! = 0 } union Items = A type Mutation { x: Int } type Subscription { price: Int }";
  const y =
    a.replace("type A", "type A implements Node") +
    " interface Node { id: ID } enum E { B C } input Filter { k: Int! } union Items = A | Query type Mutation { x: String }";
  const changes = compareGraphql(x, y).rows;
  for (const path of ["E/A", "Filter/k", "Mutation/x", "@subscription"])
    expect(
      changes.find((c) => c.pointer === "/graphql/" + path)?.severity,
    ).toBe("breaking");
  expect(changes.filter((c) => c.severity === "warning")).toHaveLength(3);
  expect(
    compareGraphql(
      "type Query { f(a: String!): String }",
      "type Query { f(a: String): String! }",
    ).score,
  ).toBe(100);
});
it("rejects operations, malformed schema and oversized input", () => {
  for (const doc of [
    a + " query X { find { id } }",
    "type Query {",
    "{}",
    " ".repeat(2097153),
  ])
    expect(() => compareGraphql(a, doc)).toThrow();
});
