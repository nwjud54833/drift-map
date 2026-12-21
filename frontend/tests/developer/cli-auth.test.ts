import { describe, expect, it, vi } from "vitest";
import {
  generatePkcePair,
  normalizeHost,
  redactSecrets,
  runAuthCommand,
  waitForLoopbackCallback,
  type AuthDeps,
  type CredentialStore,
  type StoredCredential,
} from "../../bin/auth";

function createMemoryStore(initial?: StoredCredential): CredentialStore & { map: Map<string, StoredCredential> } {
  const map = new Map<string, StoredCredential>();
  if (initial) map.set(initial.host, initial);
  return {
    kind: "MemoryTestStore",
    map,
    async get(host) {
      return map.get(host) ?? null;
    },
    async set(host, cred) {
      map.set(host, cred);
    },
    async delete(host) {
      map.delete(host);
    },
  };
}

function makeDeps(store: CredentialStore, fetchImpl: typeof fetch, env: Record<string, string | undefined> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const deps: AuthDeps = {
    store,
    fetchImpl,
    openBrowser: vi.fn(),
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    sleep: async () => undefined,
    env,
  };
  return { deps, out, err };
}

describe("CLI developer auth", () => {
  it("enforces HTTPS host origins and redacts DriftMap tokens", () => {
    expect(normalizeHost("https://driftmap.in/")).toBe("https://driftmap.in");
    expect(normalizeHost("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
    expect(() => normalizeHost("http://driftmap.in")).toThrow(/HTTPS/);
    expect(() => normalizeHost("https://driftmap.in/path")).toThrow(/origin/);
    expect(redactSecrets("Bearer dma_1234567890abcdef")).toBe("Bearer dma_[REDACTED]");
  });

  it("binds loopback callback on 127.0.0.1, rejects invalid state, and closes after first valid hit", async () => {
    const pkce = generatePkcePair();
    const cb = await waitForLoopbackCallback(pkce.state, 5000);
    expect(cb.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);

    const badPath = await fetch(cb.redirectUri.replace("/callback", "/other"));
    expect(badPath.status).toBe(404);

    const badState = await fetch(`${cb.redirectUri}?code=dmc_abc&state=wrong`);
    expect(badState.status).toBe(400);

    const ok = await fetch(`${cb.redirectUri}?code=dmc_goodcode123456&state=${pkce.state}`);
    expect(ok.status).toBe(200);
    const result = await cb.wait;
    expect(result.code).toBe("dmc_goodcode123456");
  });

  it("supports headless device flow, stores credentials, and never prints tokens", async () => {
    const store = createMemoryStore();
    let pollCount = 0;
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const target = String(url);
      if (target.endsWith("/auth/device")) {
        return Response.json({
          device_code: "dmd_devicecode123456789",
          user_code: "ABCD-EFGH",
          verification_uri: "https://driftmap.in/auth/developer?mode=device",
          expires_in: 600,
          interval: 2,
        });
      }
      if (target.endsWith("/auth/token")) {
        pollCount++;
        if (pollCount === 1) {
          return Response.json({ error: "authorization_pending" }, { status: 400 });
        }
        return Response.json({
          access_token: "dma_secretAccessTokenValue123",
          refresh_token: "dmr_secretRefreshTokenValue456",
          expires_in: 900,
          session_id: "sess-1",
          workspace_id: "ws-1",
        });
      }
      if (target.endsWith("/developer/me")) {
        return Response.json({
          account: { id: "u-1", email: "dev@example.com" },
          plan: { name: "Free" },
          workspace: { id: "ws-1", name: "Engineering", role: "owner" },
        });
      }
      return Response.json({}, { status: 404 });
    }) as typeof fetch;

    const { deps, out, err } = makeDeps(store, fetchMock);
    const code = await runAuthCommand(["login", "--device"], deps);
    expect(code).toBe(0);
    expect(err).toEqual([]);
    const combined = out.join("\n");
    expect(combined).toContain("ABCD-EFGH");
    expect(combined).toContain("dev@example.com");
    expect(combined).not.toContain("dma_secretAccessTokenValue123");
    expect(combined).not.toContain("dmr_secretRefreshTokenValue456");
    expect(store.map.get("https://driftmap.in")?.accessToken).toBe("dma_secretAccessTokenValue123");
  });

  it("refreshes expired access tokens with single-flight concurrency and clears local store on offline logout", async () => {
    const store = createMemoryStore({
      host: "https://driftmap.in",
      accessToken: "dma_expired",
      refreshToken: "dmr_old",
      accessExpiresAt: Date.now() - 10_000,
    });
    let refreshes = 0;
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const target = String(url);
      if (target.endsWith("/auth/token")) {
        refreshes++;
        await new Promise((r) => setTimeout(r, 20));
        return Response.json({
          access_token: "dma_fresh123456789",
          refresh_token: "dmr_fresh123456789",
          expires_in: 900,
        });
      }
      if (target.endsWith("/developer/me")) {
        return Response.json({
          account: { email: "dev@example.com" },
          plan: { name: "Pro" },
          workspace: null,
        });
      }
      throw new Error("network down");
    }) as typeof fetch;

    const a = makeDeps(store, fetchMock);
    const b = makeDeps(store, fetchMock);
    const [ea, eb] = await Promise.all([
      runAuthCommand(["whoami"], a.deps),
      runAuthCommand(["whoami"], b.deps),
    ]);
    expect(ea).toBe(0);
    expect(eb).toBe(0);
    expect(refreshes).toBe(1);
    expect(store.map.get("https://driftmap.in")?.refreshToken).toBe("dmr_fresh123456789");

    // Offline logout removes local credentials cleanly and clearly warns about remote revocation.
    const lo = makeDeps(store, fetchMock);
    expect(await runAuthCommand(["logout"], lo.deps)).toBe(0);
    expect(store.map.size).toBe(0);
    expect(lo.out.join("\n")).toContain("Remote revocation could not be reached");
  });

  it("supports ephemeral DRIFTMAP_TOKEN for CI/CD and workspace commands", async () => {
    const store = createMemoryStore();
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get("authorization");
      expect(auth).toBe("Bearer dmp_citoken1234567890abcdef");
      if (String(url).endsWith("/developer/workspaces")) {
        return Response.json({
          currentWorkspaceId: "ws-1",
          workspaces: [{ id: "ws-1", name: "Checkout", role: "owner" }],
        });
      }
      return Response.json({
        account: { email: "ci@example.com" },
        plan: { name: "Team" },
        workspace: { id: "ws-1", name: "Checkout", role: "owner" },
      });
    }) as typeof fetch;

    const { deps, out } = makeDeps(store, fetchMock, {
      DRIFTMAP_TOKEN: "dmp_citoken1234567890abcdef",
    });
    expect(await runAuthCommand(["whoami"], deps)).toBe(0);
    expect(await runAuthCommand(["workspace", "list"], deps)).toBe(0);
    expect(out.join("\n")).toContain("Checkout");
    expect(out.join("\n")).not.toContain("dmp_citoken1234567890abcdef");
    expect(store.map.size).toBe(0);
  });
});
