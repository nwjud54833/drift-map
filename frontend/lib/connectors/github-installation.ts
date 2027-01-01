import type { Binding, InstallationIO } from "./github";

// Implement these operations inside the trusted host. A binding belongs to one
// installation, repository and configuration. Never use a user or app-wide token.
export interface InstallationStore {
  token(binding: Binding, signal: AbortSignal): Promise<string | null>;
  reserve(
    binding: Binding,
    pr: number,
    base: string,
    head: string,
    signal: AbortSignal,
  ): Promise<boolean>;
}

async function bounded(response: Response, max: number) {
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length")) > max
  ) {
    await response.body?.cancel();
    throw Error("github_unavailable");
  }
  const reader = response.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) throw Error("github_response_limit");
      chunks.push(value);
    }
    return new TextDecoder("utf8", { fatal: true }).decode(
      Buffer.concat(chunks),
    );
  } finally {
    await reader.cancel();
  }
}

// One instance per delivery. Bindings are parsed and authorized by githubReview.
export function installationIO(store: InstallationStore): InstallationIO {
  let authorized:
    | { binding: Binding; pr: number; base: string; head: string }
    | undefined;
  async function request(
    b: Binding,
    path: string,
    signal: AbortSignal,
    body?: object,
    raw = false,
  ) {
    const token = await store.token(b, signal);
    if (!token) throw Error("installation_inactive");
    const response = await fetch(
      "https://api.github.com/repos/" + b.repository.full_name + path,
      {
        method: body ? "POST" : "GET",
        redirect: "error",
        cache: "no-store",
        signal,
        headers: {
          Authorization: "Bearer " + token,
          Accept: raw
            ? "application/vnd.github.raw+json"
            : "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    return bounded(response, raw ? 262144 : 1048576);
  }
  async function current(
    b: Binding,
    pr: number,
    base: string,
    head: string,
    signal: AbortSignal,
  ) {
    const result = JSON.parse(await request(b, "/pulls/" + pr, signal));
    if (
      result.state !== "open" ||
      result.number !== pr ||
      result.base?.repo?.id !== b.repository.id ||
      result.head?.repo?.id !== b.repository.id ||
      result.base.sha !== base ||
      result.head.sha !== head
    )
      throw Error("stale_pull_request");
  }
  return {
    async claim(b, pr, base, head, signal) {
      if (authorized) return false;
      await current(b, pr, base, head, signal);
      if (!(await store.reserve(b, pr, base, head, signal))) return false;
      authorized = { binding: b, pr, base, head };
      return true;
    },
    async read(b, sha, signal) {
      if (
        authorized?.binding !== b ||
        ![authorized.head, authorized.base].includes(sha)
      )
        throw Error("scope_mismatch");
      return request(
        b,
        "/contents/" + b.contract + "?ref=" + sha,
        signal,
        undefined,
        true,
      );
    },
    async publish(b, pr, head, result, signal) {
      if (
        authorized?.binding !== b ||
        authorized.pr !== pr ||
        authorized.head !== head
      )
        throw Error("scope_mismatch");
      await current(b, pr, authorized.base, head, signal);
      await request(b, "/check-runs", signal, {
        name: "DriftMap compatibility",
        head_sha: head,
        status: "completed",
        conclusion: result.conclusion,
        output: {
          title: "Contract comparison · PR #" + pr,
          summary: result.summary + "\n\nPolicy threshold · " + b.failOn,
        },
      });
    },
  };
}
