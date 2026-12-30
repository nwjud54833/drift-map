import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const fixtures = fileURLToPath(new URL("../../../frontend/tests/cli/fixtures/", import.meta.url));
const args = ["compare", ...["baseline","candidate"].map(part => join(fixtures, "pair1-" + part + ".json"))];

test("importing the bundle with a virtual entry does not run main", () => {
  const result = spawnSync(process.execPath, ["--input-type=module","-e",
    'process.argv[1]="virtual-runner"; await import(' + JSON.stringify(pathToFileURL(cli).href) + ')'], {encoding:"utf8"});
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "");
});

test("linked npm entry behaves like direct execution", t => {
  const dir = mkdtempSync(join(tmpdir(), "driftmap-entry-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const bin = join(dir, "node_modules", ".bin");
  mkdirSync(bin, {recursive:true});
  let link = join(bin, "driftmap-cli");
  try {
    symlinkSync(cli, link, "file");
  } catch (e) {
    if (process.platform !== "win32" || e.code !== "EPERM") throw e;
    // Non-developer Windows accounts can link directories but not files.
    symlinkSync(dirname(cli), link, "junction");
    link = join(link, "cli.js");
    t.diagnostic("Windows junction fallback");
  }
  for (const path of [cli, link]) {
    const r = spawnSync(process.execPath, [path, ...args], {encoding:"utf8"});
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /RESULT: FAIL/);
    assert.equal(r.stderr, "");
  }
});
