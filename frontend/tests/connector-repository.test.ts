import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, vi } from "vitest";
import { githubReview } from "@/lib/connectors/github";
import { installationIO } from "@/lib/connectors/github-installation";

it("reads exact local Git objects and restricts the Check Run to the current PR", async () => {
  const dir = mkdtempSync(join(tmpdir(), "driftmap-contract-"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=disabled",
        ...args,
      ],
      { cwd: dir, encoding: "utf8" },
    ).trim();
  try {
    git("init", "-q");
    function commit(text: string) {
      writeFileSync(join(dir, "api.json"), text);
      git("add", "api.json");
      git("commit", "-qm", "Synthetic contract");
      return git("rev-parse", "HEAD");
    }
    const base = commit('{"id":1,"currency":"private-example"}'),
      head = commit('{"id":1}');
    const repository = { id: 33, full_name: "fixture/synthetic" };
    const pull = {
      state: "open",
      number: 1,
      base: { repo: repository, sha: base },
      head: { repo: repository, sha: head },
    };
    const body = Buffer.from(
      JSON.stringify({
        installation: { id: 9 },
        repository,
        number: 1,
        action: "opened",
        pull_request: pull,
      }),
    );
    const secret = randomBytes(32).toString("hex"),
      signature =
        "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
    let active = true;
    const checks: string[] = [];
    vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
      expect(options.redirect).toBe("error");
      const prefix = "https://api.github.com/repos/fixture/synthetic/";
      expect(url.startsWith(prefix)).toBe(true);
      const path = url.slice(prefix.length);
      if (path === "pulls/1") return Response.json(pull);
      if (path === "check-runs") {
        checks.push(String(options.body));
        return Response.json({ id: 3 });
      }
      const sha = path.split("=")[1];
      expect([base, head]).toContain(sha);
      expect(path).toBe("contents/api.json?ref=" + sha);
      return new Response(git("show", sha + ":api.json"));
    });
    const run = () =>
      githubReview(
        body,
        signature,
        secret,
        {
          repository,
          installation: 9,
          failOn: "breaking",
          contract: "api.json",
        },
        installationIO({
          async token() {
            return active ? "fixture" : null;
          },
          async reserve() {
            return true;
          },
        }),
        new AbortController().signal,
      );
    await run();
    expect(JSON.parse(checks[0])).toMatchObject({
      head_sha: head,
      conclusion: "failure",
    });
    expect(checks[0]).not.toContain("private-example");
    pull.head.sha = base;
    await expect(run()).rejects.toThrow("stale_pull_request");
    active = false;
    await expect(run()).rejects.toThrow("installation_inactive");
    expect(checks).toHaveLength(1);
  } finally {
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  }
});
