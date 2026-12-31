import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
test("STDIO entry works with main-thread sockets blocked and a minimal environment", () => {
  const block =
    "import {Socket} from 'node:net';Socket.prototype.connect=function(){process.exit(66)};globalThis.fetch=()=>process.exit(67)";
  const input =
    [
      {
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          clientInfo: { name: "local", version: "1" },
          capabilities: {},
        },
      },
      { method: "notifications/initialized" },
      {
        id: 2,
        method: "tools/call",
        params: {
          name: "compare_contracts",
          arguments: { baseline: '{"id":1}', candidate: "{}" },
        },
      },
    ]
      .map((r) => JSON.stringify({ jsonrpc: "2.0", ...r }))
      .join("\n") + "\n";
  const res = spawnSync(
    process.execPath,
    [
      "--import",
      "data:text/javascript," + encodeURIComponent(block),
      process.argv[2] ?? "dist/server.js",
    ],
    { env: {}, input, encoding: "utf8", timeout: 15000 },
  );
  assert.equal(res.status, 0);
  assert.equal(res.stderr, "");
  const responses = res.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(
    responses.find((r) => r.id === 2).result.structuredContent.summary.breaking,
    1,
  );
});
