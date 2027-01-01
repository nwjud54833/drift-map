import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
test("built connector CLI enforces policy and strips sample values", () => {
  const cwd = mkdtempSync(join(tmpdir(), "driftmap-cli-"));
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../dist/cli.js", import.meta.url)),
        "connectors",
        ...args,
      ],
      { cwd, timeout: 10000, encoding: "utf8" },
    );
  try {
    writeFileSync(join(cwd, "old.json"), '{"id":1,"currency":"private-value"}');
    writeFileSync(join(cwd, "new.json"), '{"id":1}');
    const api = run("api", "api", "old.json", "new.json");
    assert.equal(api.status, 1, api.stderr);
    assert.equal(JSON.parse(api.stdout).summary.breaking, 1);
    assert.ok(!api.stdout.includes("private-value"));
    assert.equal(run("infer", "api", ".env.json").status, 2);
    assert.equal(
      run("infer", "api", "https://example.invalid/schema.json").status,
      2,
    );
    assert.equal(run("snapshot", "postgres", "auth").status, 2);
    assert.equal(run("api", "api", "new.json", "new.json").status, 0);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
