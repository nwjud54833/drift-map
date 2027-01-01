import { describe, it, expect } from "vitest";
import { createHmac, randomBytes } from "node:crypto";
import {
  apiSnapshot,
  compareApi,
  compareSchemas,
  connectors,
  parseSchema,
  validateScope,
} from "@/lib/connectors/catalog";
import { compareMongo, mongoSnapshot } from "@/lib/connectors/mongo";
import { githubReview } from "@/lib/connectors/github";
import { snapshot } from "@/lib/connectors/local";
import { setupConnector } from "@/lib/connectors/setup";
import { discoverMongo, discoverRest } from "@/lib/connectors/discovery";
import { vi } from "vitest";

it("only generates fixed base-controlled CI and validated shell commands", () => {
  expect(() => setupConnector("postgres", "a;exit", "database")).toThrow();
  const plan = setupConnector("mongodb", "orders", "validator");
  expect(plan.snapshots).toHaveLength(2);
  expect(plan.workflow).toContain("trusted/tools/installed");
  expect(plan.workflow).not.toMatch(/secrets|pull_request_target|npm run/);
  expect(setupConnector("supabase", "public", "api").snapshots[0]).toContain(
    "snapshot postgrest",
  );
});
it("rejects mismatched providers and forwards cancellation without credentials", async () => {
  vi.stubEnv("DRIFTMAP_LOCAL_PORT", "32123");
  vi.stubEnv("DRIFTMAP_LOCAL_PASSWORD", "fixture-password");
  const ctrl = new AbortController();
  ctrl.abort();
  try {
    await expect(discoverMongo("../admin")).rejects.toThrow();
    await expect(discoverRest("public", ctrl.signal)).rejects.toThrow();
    const fetcher = vi.fn(async () =>
      Response.json(
        {
          swagger: "2.0",
          paths: {
            "/orders": {
              get: { responses: { "200": { description: "visible" } } },
            },
          },
          definitions: {
            orders: {
              properties: { default: { type: "string", default: "sensitive" } },
            },
          },
        },
        { headers: { "content-type": "application/openapi+json" } },
      ),
    );
    vi.stubGlobal("fetch", fetcher);
    const spec = await discoverRest("public");
    expect(spec.definitions.orders.properties.default.type).toBe("string");
    expect(JSON.stringify(spec)).not.toContain("sensitive");
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain(
      "fixture-password",
    );
    expect(fetcher).toHaveBeenCalledWith(
      "http://127.0.0.1:32123/",
      expect.objectContaining({ redirect: "error" }),
    );
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
const col = {
  name: "id",
  type: "integer",
  defaultHash: null,
  nullable: false,
  generated: false,
};
const rel = {
  name: "orders",
  kind: "table",
  definition: null,
  rls: true,
  constraints: [],
  indexes: [],
  dependsOn: [],
  columns: [col],
};
const db = {
  version: 1,
  layer: "database",
  connector: "postgres",
  schema: "public",
  exposed: false,
  relations: [rel],
};
const json = JSON.stringify;
const old = json(db);
const change = (data: object) =>
  json({ ...db, relations: [{ ...rel, ...data }] });
describe("connector registry", () => {
  it("compares independently and maps only declared impact", () => {
    const report = compareSchemas(old, change({ columns: [] }), [
      { relation: "orders", column: "id", apiPointer: "/order_id" },
    ]);
    expect(report.layer).toBe("database");
    expect(report.findings[0].impacts).toEqual(["API /order_id"]);
    expect(report.passed).toBe(false);
    expect(
      compareSchemas(old, change({ columns: [] })).findings[0].impacts,
    ).toEqual([]);
    expect(compareApi("api", '{"id":1}', "{}").summary.breaking).toBe(1);
  });
  it.each([
    "pg_catalog",
    "auth",
    "storage",
    "vault",
    "information_schema",
    "a;DROP",
    "..",
    "127.0.0.1",
    "pg_temp_1",
  ])("rejects %s", (s) => expect(() => validateScope(s)).toThrow());
  it("rejects unexpected catalog fields and obsolete versions", () => {
    for (const v of [
      { version: 2 },
      { sql: "SELECT 1" },
      { exposed: true },
      { relations: [rel, rel] },
    ])
      expect(() => parseSchema(json({ ...db, ...v }))).toThrow();
    expect(() =>
      compareSchemas(old, json({ ...db, schema: "other" })),
    ).toThrow();
    expect(() =>
      compareSchemas(old, json({ ...db, connector: "mysql" })),
    ).toThrow();
    expect(() => parseSchema(" ".repeat(524289))).toThrow();
  });
  it("rejects connection attempts with invalid provider or schema", async () => {
    await expect(snapshot("api", "public", false)).rejects.toThrow();
    await expect(snapshot("postgres", "public;drop", false)).rejects.toThrow();
  });
  it("compares nullable, required, widening and narrowing changes", () => {
    expect(
      compareSchemas(
        old,
        change({ columns: [{ ...col, type: "bigint" }] }),
        [],
        "warning",
      ).passed,
    ).toBe(false);
    expect(
      compareSchemas(old, change({ columns: [{ ...col, type: "text" }] }))
        .summary.breaking,
    ).toBe(1);
    expect(
      compareSchemas(old, change({ columns: [col, { ...col, name: "added" }] }))
        .summary.breaking,
    ).toBe(1);
    expect(
      compareSchemas(
        old,
        change({ columns: [col, { ...col, name: "added", nullable: true }] }),
      ).summary.safe,
    ).toBe(1);
    expect(compareSchemas(old, old).findings).toHaveLength(0);
  });
  it("requires exported API evidence for framework and cloud adapters", () => {
    const spec = json({
      openapi: "3.0.3",
      info: { title: "Orders", version: "1" },
      paths: {
        "/orders": { get: { responses: { "200": { description: "OK" } } } },
      },
    });
    const adapters = connectors().filter((c) =>
      ["Cloud", "Framework"].includes(c.group),
    );
    expect(adapters).toHaveLength(13);
    for (const c of adapters) {
      expect(apiSnapshot(c.id, spec).format).toBe("openapi");
      expect(() => apiSnapshot(c.id, '{"id":1}')).toThrow();
    }
    expect(() => apiSnapshot("postgres", spec)).toThrow();
    expect(() =>
      apiSnapshot(
        "api",
        spec.replace(
          '{"description":"OK"}',
          '{"$ref":"https://example.com/schema"}',
        ),
      ),
    ).toThrow();
  });
  it("keeps sample inference distinct from collection validation", () => {
    const properties = { id: { bsonType: "int" } };
    expect(
      compareMongo(
        json({ $jsonSchema: { properties } }),
        json({ $jsonSchema: { properties, required: ["id"] } }),
        "validator",
      ).summary.breaking,
    ).toBe(1);
    const sample = compareMongo(
      '[{"id":1}]',
      '[{"name":"example"}]',
      "samples",
    );
    expect(sample.summary.breaking).toBe(0);
    expect(sample.summary.warning).toBeGreaterThan(0);
    expect(() => mongoSnapshot('{"$where":"bad"}', "validator")).toThrow();
    expect(() =>
      mongoSnapshot('{"$ref":"file:///tmp/test"}', "schema"),
    ).toThrow();
  });
});
it("rejects MySQL views with hidden columns or an empty definition", () => {
  const view = { ...rel, kind: "view", definition: "b".repeat(64) };
  for (const item of [
    { ...view, columns: [] },
    {
      ...view,
      definition:
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    },
  ]) {
    expect(() =>
      parseSchema(
        json({
          version: 1,
          layer: "database",
          connector: "mysql",
          exposed: false,
          schema: "orders",
          relations: [item],
        }),
      ),
    ).toThrow("incomplete_catalog");
  }
});
it("checks HMAC, installation, repository, replay and revocation before reads", async () => {
  const secret = randomBytes(32).toString("hex"),
    repository = { id: 1, full_name: "demo/contract" };
  const body = Buffer.from(
    json({
      action: "opened",
      number: 8,
      installation: { id: 2 },
      repository,
      pull_request: {
        base: { repo: repository, sha: "a".repeat(40) },
        head: { repo: repository, sha: "b".repeat(40) },
      },
    }),
  );
  const mac =
    "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  const binding = {
    installation: 2,
    repository,
    contract: "api.json",
    failOn: "breaking" as const,
  };
  let active = true,
    reads = 0,
    calls = 0;
  const io = {
    async claim() {
      if (!active) return false;
      active = false;
      return true;
    },
    async read() {
      return reads++ ? "{}" : '{"currency":"USD"}';
    },
    async publish() {
      calls++;
    },
  };
  const signal = new AbortController().signal;
  expect(() =>
    githubReview(body, "sha256=" + "0".repeat(64), secret, binding, io, signal),
  ).toThrow();
  expect(() =>
    githubReview(
      body,
      mac,
      secret,
      { ...binding, installation: 9 },
      io,
      signal,
    ),
  ).toThrow();
  expect(() =>
    githubReview(
      body,
      mac,
      secret,
      { ...binding, contract: "../api.json" },
      io,
      signal,
    ),
  ).toThrow();
  expect(reads).toBe(0);
  expect(
    (await githubReview(body, mac, secret, binding, io, signal)).conclusion,
  ).toBe("failure");
  await expect(
    githubReview(body, mac, secret, binding, io, signal),
  ).rejects.toThrow();
  expect(calls).toBe(1);
  expect(reads).toBe(2);
});
