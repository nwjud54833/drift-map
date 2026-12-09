import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { load as loadYaml } from "js-yaml";
import { contextLink, prepareBaselineForCli, pullRequestNumber, shouldPromoteOnPush, upsertStickyComment } from "../../../action/run.mjs";

const marker = "<!-- driftmap-contract-review -->";

test("the push gate applies the configured ruleset before deciding on promotion", (t) => {
  const cwd = mkdtempSync(resolve(tmpdir(), "driftmap-push-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(resolve(cwd, "old.json"), '{"id":1,"currency":"USD"}');
  writeFileSync(resolve(cwd, "new.json"), '{"id":1}');
  writeFileSync(resolve(cwd, "rules.json"), JSON.stringify({ rules: { RULE_REQUIRED_FIELD_REMOVED: "warning" } }));
  const runner = fileURLToPath(new URL("../../../action/run.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [runner], { cwd, encoding: "utf8", env: {
    ...process.env, GITHUB_WORKSPACE: cwd, GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main",
    DRIFTMAP_BASELINE_PATH: "old.json", DRIFTMAP_CANDIDATE_PATH: "new.json", DRIFTMAP_CONFIG_PATH: "rules.json",
    DRIFTMAP_FAIL_ON: "breaking", DRIFTMAP_PROMOTE_ON_PUSH: "false", DRIFTMAP_WEBHOOK_URL: "",
  } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /warning/i);
});

test("updates only DriftMap's own sticky pull request comment", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (calls.length === 1) return new Response(JSON.stringify([
      { id: 10, user: { login: "contributor" }, body: marker },
      { id: 11, user: { login: "github-actions[bot]" }, body: marker },
    ]), { status: 200 });
    return new Response("{}", { status: 200 });
  };
  const result = await upsertStickyComment({
    apiUrl: "https://api.github.com/",
    repository: "owner/repo",
    issueNumber: 7,
    token: "test-secret",
    body: `${marker}\nreport`,
    fetchImpl,
  });
  assert.equal(result, "updated");
  assert.equal(calls[1].options.method, "PATCH");
  assert.equal(calls[1].url, "https://api.github.com/repos/owner/repo/issues/comments/11");
  assert.doesNotMatch(calls[1].url, /issues\/7\/comments/);
  assert.equal(calls[0].options.headers.authorization, "Bearer test-secret");
  assert.doesNotMatch(calls[0].url, /test-secret/);
});

test("recreates the sticky report when updating a stale comment returns 404", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (calls.length === 1) return new Response(JSON.stringify([
      { id: 22, user: { login: "github-actions[bot]" }, body: "<!-- driftmap-report -->\nold report" },
    ]), { status: 200 });
    if (calls.length === 2) return new Response("not found", { status: 404 });
    return new Response("{}", { status: 201 });
  };
  const result = await upsertStickyComment({
    apiUrl: "https://api.github.com",
    repository: "owner/repo",
    issueNumber: 9,
    token: "test-secret",
    body: `${marker}\nupdated report`,
    fetchImpl,
  });
  assert.equal(result, "recreated");
  assert.equal(calls.length, 3);
  assert.equal(calls[1].options.method, "PATCH");
  assert.equal(calls[1].url, "https://api.github.com/repos/owner/repo/issues/comments/22");
  assert.equal(calls[2].options.method, "POST");
  assert.equal(calls[2].url, "https://api.github.com/repos/owner/repo/issues/9/comments");
});

test("creates the sticky report when no bot comment exists", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    return calls.length === 1
      ? new Response(JSON.stringify([{ id: 5, user: { login: "contributor" }, body: marker }]), { status: 200 })
      : new Response("{}", { status: 201 });
  };
  const result = await upsertStickyComment({
    apiUrl: "https://api.github.com",
    repository: "owner/repo",
    issueNumber: 8,
    token: "test-secret",
    body: `${marker}\nreport`,
    fetchImpl,
  });
  assert.equal(result, "created");
  assert.equal(calls[1].options.method, "POST");
});

test("reads a pull request number from its event payload", async () => {
  const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "driftmap-action-"));
  try {
    const eventFile = join(dir, "event.json");
    writeFileSync(eventFile, JSON.stringify({ pull_request: { number: 42 } }));
    assert.equal(pullRequestNumber(eventFile), 42);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only promotes a baseline on an explicitly enabled push to main", () => {
  assert.equal(shouldPromoteOnPush({ eventName: "push", ref: "refs/heads/main", enabled: true }), true);
  assert.equal(shouldPromoteOnPush({ eventName: "pull_request", ref: "refs/heads/main", enabled: true }), false);
  assert.equal(shouldPromoteOnPush({ eventName: "push", ref: "refs/heads/feature", enabled: true }), false);
  assert.equal(shouldPromoteOnPush({ eventName: "push", ref: "refs/heads/main", enabled: false }), false);
});

test("moves a signed baseline URL token to the child environment instead of argv", () => {
  const env = {};
  const source = "https://driftmap.in/api/v1/workspaces/00000000-0000-4000-8000-000000000001/baseline?token=read-secret";
  const cliUrl = prepareBaselineForCli(source, env);
  assert.equal(cliUrl, "https://driftmap.in/api/v1/workspaces/00000000-0000-4000-8000-000000000001/baseline");
  assert.equal(env.DRIFTMAP_BASELINE_TOKEN, "read-secret");
  assert.doesNotMatch(cliUrl, /read-secret/);
});

test("Action metadata includes Marketplace branding and optional webhook input", () => {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const action = loadYaml(readFileSync(resolve(repoRoot, "action.yml"), "utf8"));
  assert.equal(action.author, "nwjud54833");
  assert.ok(action.name.length <= 64);
  assert.ok(action.description.length <= 125);
  assert.deepEqual(action.branding, { icon: "shield", color: "purple" });
  assert.equal(action.inputs["webhook-url"].required, false);
});

test("resolves PR and commit context links for notification payloads", async () => {
  const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(resolve(tmpdir(), "driftmap-context-"));
  try {
    const eventFile = resolve(dir, "event.json");
    writeFileSync(eventFile, JSON.stringify({ pull_request: { html_url: "https://github.com/acme/api/pull/9" } }));
    assert.equal(contextLink({ eventName: "pull_request", eventPath: eventFile }), "https://github.com/acme/api/pull/9");
    assert.equal(contextLink({ eventName: "push", repository: "acme/api", sha: "abc123" }), "https://github.com/acme/api/commit/abc123");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
