import { test } from "node:test";
import assert from "node:assert/strict";
import { connect } from "./client.mjs";
test("connector tools use inline content only and reject cross-schema comparisons", async () => {
  const s = await connect();
  try {
    const catalog = await s.call("list_connectors", {});
    assert.equal(catalog.structuredContent.connectors.length, 18);
    const snapshot = {
      version: 1,
      layer: "database",
      connector: "postgres",
      schema: "public",
      exposed: false,
      relations: [],
    };
    const setup = await s.call("connector_setup", {
      provider: "postgres",
      scope: "public",
      mode: "database",
    });
    assert.equal(setup.structuredContent.snapshots.length, 2);
    assert.match(setup.structuredContent.workflow, /contents: read/);
    const swagger = JSON.stringify({
      swagger: "2.0",
      info: { title: "PostgREST", version: "1" },
      paths: {
        "/orders": { get: { responses: { 200: { description: "ok" } } } },
      },
    });
    const api = await s.call("normalize_snapshot", {
      kind: "api",
      provider: "supabase",
      document: swagger,
    });
    assert.equal(api.structuredContent.layer, "api");
    const baseline = JSON.stringify(snapshot);
    const norm = await s.call("normalize_snapshot", {
      provider: "postgres",
      document: baseline,
      kind: "database",
    });
    assert.equal(norm.structuredContent.layer, "database");
    const mismatch = await s.call("compare_schemas", {
      baseline,
      candidate: JSON.stringify({ ...snapshot, schema: "tenant" }),
    });
    assert.equal(mismatch.isError, true);
    const ok = await s.call("compare_schemas", {
      baseline,
      candidate: baseline,
    });
    assert.equal(ok.structuredContent.passed, true);
    const mongo = await s.call("compare_schemas", {
      mode: "samples",
      baseline: '[{"id":1}]',
      candidate: '[{"foo":1}]',
      failOn: "warning",
    });
    assert.equal(mongo.structuredContent.passed, false);
    assert.equal(
      (
        await s.call("normalize_snapshot", {
          kind: "database",
          provider: "postgres",
          document: "../private.json",
        })
      ).isError,
      true,
    );
  } finally {
    await s.client.close();
  }
});
