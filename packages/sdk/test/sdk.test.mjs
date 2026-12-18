import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DriftError, Workspace, compare, filter, infer, render } from "../dist/index.js";

const require = createRequire(import.meta.url);
const cjs = require("../dist/index.cjs");
const here = dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ID = "6f9619ff-8b86-4d3a-a5a5-6d2a7e5b6c10";

test("generated declaration files are self-contained with zero @/ imports", () => {
  for (const name of ["index.d.ts", "index.d.cts"]) {
    const dts = readFileSync(join(here, "..", "dist", name), "utf8");
    assert.doesNotMatch(dts, /import\(["']@\//);
    assert.match(dts, /export declare class Workspace/);
    assert.match(dts, /export interface StoredWorkspace|export interface Workspace/);
  }
});

test("ESM and CJS entry points expose the same contract API", () => {
  for (const key of ["DriftError", "Workspace", "infer", "compare", "filter", "render"]) {
    assert.equal(typeof cjs[key], "function");
  }
  const report = cjs.compare({ id: 1, name: "Ada" }, { id: 1 });
  assert.equal(report.breaking, true);
  assert.equal(report.summary.breaking, 1);
});

test("infer parses JSON objects, sample arrays, and OpenAPI 3.0 YAML", () => {
  const fromObject = infer({ id: 1, currency: "USD" });
  assert.ok(Array.isArray(fromObject.nodes));
  const fromArray = infer([{ id: 1 }, { id: 2, note: "hi" }]);
  assert.ok(fromArray.nodes.some((n) => n.pointer === "/note" && n.required === false));
  const fromOpenApi = infer(
    "openapi: 3.0.3\ninfo:\n  title: Test\n  version: '1'\npaths:\n  /items:\n    get:\n      responses:\n        '200':\n          description: OK\n",
  );
  assert.equal(fromOpenApi.kind, "openapi");
});

test("compare rejects invalid directions, unknown rules, and non-JSON values", () => {
  assert.throws(() => compare({ id: 1 }, { id: 1 }, { direction: "invalid" }), { name: "DriftError", code: "options" });
  assert.throws(() => compare({ id: 1 }, { id: 1 }, { rules: { RULE_DOES_NOT_EXIST: "warning" } }), {
    name: "DriftError",
    code: "options",
  });
  assert.throws(() => infer(123), { name: "DriftError", code: "input" });
  assert.throws(() => infer(null), { name: "DriftError", code: "input" });
});

test("compare supports rule overrides, filter, and safe markdown rendering", () => {
  const report = compare(
    { "<script>|x": 1, id: 1 },
    { id: 1 },
    { direction: "response", rules: { RULE_REQUIRED_FIELD_REMOVED: "warning" } },
  );
  assert.equal(report.breaking, false);
  assert.equal(report.summary.warning, 1);
  assert.equal(filter(report, "warning").length, 1);
  const md = render(report, "markdown");
  assert.match(md, /\| Severity \| Path \| Rule \| Baseline \| Candidate \| Explanation \|/);
  assert.match(md, /&lt;script&gt;\\\|x/);
  assert.doesNotMatch(md, /<script>/);
  const json = JSON.parse(render(report, "json"));
  assert.equal(json.summary.warning, 1);
});

test("Workspace validates UUIDs, base URLs, timeouts, and token format", () => {
  assert.throws(() => new Workspace("not-a-uuid"), { name: "DriftError", code: "options" });
  assert.throws(() => new Workspace(WORKSPACE_ID, { baseUrl: "http://example.com" }), {
    name: "DriftError",
    code: "options",
  });
  assert.throws(() => new Workspace(WORKSPACE_ID, { timeoutMs: 0 }), { name: "DriftError", code: "options" });
  const ws = new Workspace(WORKSPACE_ID, { baseUrl: "http://127.0.0.1:3000" });
  return assert.rejects(() => ws.read("bad token!"), { name: "DriftError", code: "auth" });
});

test("Workspace.read and .promote send bearer headers and handle structured HTTP errors", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    if (init.method === "GET") {
      return new Response(
        JSON.stringify({
          baseline: {
            workspaceId: WORKSPACE_ID,
            workspaceName: "Payments",
            direction: "response",
            snapshotId: WORKSPACE_ID,
            versionLabel: "v1",
            contract: { rootKinds: ["object"], nodes: [], fingerprint: "fp", generatedAt: "2026-12-19T00:00:00Z", inferenceVersion: 1 },
            samples: [{ id: 1 }],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({ status: "promoted", snapshot: { id: WORKSPACE_ID, versionLabel: "main", createdAt: "2026-12-19T00:00:00Z" } }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const ws = new Workspace(WORKSPACE_ID, { fetch: fakeFetch });
  const baseline = await ws.read("read_token_123");
  assert.equal(baseline.workspaceName, "Payments");
  assert.equal(calls[0].init.headers.Authorization, "Bearer read_token_123");
  assert.equal(calls[0].init.headers["Content-Type"], undefined);
  assert.equal(calls[0].init.redirect, "error");

  const promoted = await ws.promote("promote_token_456", JSON.stringify({ id: 1 }), {
    versionLabel: "main 2026-12-19",
    commitSha: "030827cd",
    actor: "github-actions[bot]",
    idempotencyKey: "key-123",
  });
  assert.equal(promoted.status, "promoted");
  assert.equal(calls[1].init.headers["Idempotency-Key"], "key-123");
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    document: "{\"id\":1}",
    versionLabel: "main 2026-12-19",
    commitSha: "030827cd",
    actor: "github-actions[bot]",
  });

  const rateLimited = new Workspace(WORKSPACE_ID, {
    fetch: async () =>
      new Response(JSON.stringify({ error: "Rate limited", code: "rate" }), {
        status: 429,
        headers: {
          "content-type": "application/json",
          "retry-after": "12",
          "ratelimit-limit": "30",
          "ratelimit-remaining": "0",
          "ratelimit-reset": "12",
        },
      }),
  });
  await assert.rejects(
    () => rateLimited.read("read_token_123"),
    (err) => {
      assert.ok(err instanceof DriftError);
      assert.equal(err.status, 429);
      assert.equal(err.serverCode, "rate");
      assert.equal(err.retryAfter, 12);
      assert.deepEqual(err.rateLimit, { limit: 30, remaining: 0, reset: 12 });
      assert.equal(err.message, "Rate limited");
      return true;
    },
  );
});
