import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  createOsCredentialStore,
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
  const openBrowser = vi.fn();
  const sleep = vi.fn(async (_ms: number) => undefined);
  const deps: AuthDeps = {
    store,
    fetchImpl,
    openBrowser,
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    sleep,
    env,
  };
  return { deps, out, err, openBrowser, sleep };
}

describe("CLI developer auth", () => {
  it("enforces HTTPS host origins, IPv6 loopback, and redacts all DriftMap token prefixes", () => {
    expect(normalizeHost("https://driftmap.in/")).toBe("https://driftmap.in");
    expect(normalizeHost("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
    expect(normalizeHost("http://[::1]:3000")).toBe("http://[::1]:3000");
    expect(normalizeHost("http://localhost:3000")).toBe("http://localhost:3000");
    expect(() => normalizeHost("http://driftmap.in")).toThrow(/HTTPS/);
    expect(() => normalizeHost("ftp://driftmap.in")).toThrow(/HTTPS/);
    expect(() => normalizeHost("javascript:alert(1)")).toThrow(/HTTPS/);
    expect(() => normalizeHost("not a url")).toThrow(/Invalid/);
    expect(() => normalizeHost("https://driftmap.in/path")).toThrow(/origin/);
    expect(() => normalizeHost("https://user:pass@driftmap.in")).toThrow(/origin/);
    expect(() => normalizeHost("https://driftmap.in?x=1")).toThrow(/origin/);
    expect(() => normalizeHost("https://driftmap.in#frag")).toThrow(/origin/);

    for (const p of ["dma", "dmr", "dmc", "dmd", "dmp"]) {
      expect(redactSecrets(`Bearer ${p}_1234567890abcdef`)).toBe(`Bearer ${p}_[REDACTED]`);
    }
  });

  it("rejects --host flag passed without a value instead of falling back to production", async () => {
    const store = createMemoryStore();
    const fetchMock = vi.fn() as typeof fetch;
    const { deps, err } = makeDeps(store, fetchMock);
    expect(await runAuthCommand(["whoami", "--host"], deps)).toBe(1);
    expect(err.join("\n")).toMatch(/requires a value/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("binds loopback callback on 127.0.0.1, rejects invalid path/state/code, blocks duplicates, and times out cleanly", async () => {
    const pkce = generatePkcePair();
    const cb = await waitForLoopbackCallback(pkce.state, 5000);
    expect(cb.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);

    const badPath = await fetch(cb.redirectUri.replace("/callback", "/other"));
    expect(badPath.status).toBe(404);

    const badState = await fetch(`${cb.redirectUri}?code=dmc_abc123456789&state=wrong`);
    expect(badState.status).toBe(400);

    const ok = await fetch(`${cb.redirectUri}?code=dmc_goodcode123456&state=${pkce.state}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");

    // Server closes immediately after first valid hit, so a duplicate callback cannot succeed.
    await expect(fetch(`${cb.redirectUri}?code=dmc_replaycode12345&state=${pkce.state}`)).rejects.toThrow();

    const result = await cb.wait;
    expect(result.code).toBe("dmc_goodcode123456");

    // Invalid code characters rejected as missing_code.
    const pkce2 = generatePkcePair();
    const cb2 = await waitForLoopbackCallback(pkce2.state, 5000);
    await fetch(`${cb2.redirectUri}?code=${encodeURIComponent("bad code!<script>")}&state=${pkce2.state}`);
    expect((await cb2.wait).error).toBe("missing_code");

    // Timeout rejects cleanly and closes server.
    const cb3 = await waitForLoopbackCallback(generatePkcePair().state, 60);
    await expect(cb3.wait).rejects.toThrow(/timed out/i);
  });

  it("completes browser PKCE S256 login, sets redirect:error, verifies challenge, and closes listener if openBrowser throws", async () => {
    const store = createMemoryStore();
    let capturedVerifier = "";
    let capturedChallenge = "";
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe("error");
      const target = String(url);
      if (target.endsWith("/auth/token")) {
        const body = JSON.parse(String(init?.body)) as { code: string; code_verifier: string; grant_type: string };
        expect(body.grant_type).toBe("authorization_code");
        expect(body.code).toBe("dmc_browserCode123456789");
        capturedVerifier = body.code_verifier;
        expect(createHash("sha256").update(capturedVerifier, "ascii").digest("base64url")).toBe(capturedChallenge);
        return Response.json({
          access_token: "dma_browserAccessToken1234567890",
          refresh_token: "dmr_browserRefreshToken1234567890",
          expires_in: 900,
          session_id: "sess-browser",
          workspace_id: "ws-1",
        });
      }
      if (target.endsWith("/developer/me")) {
        return Response.json({
          account: { id: "u-1", email: "browser@example.com" },
          plan: { name: "Free" },
          workspace: { id: "ws-1", name: "Engineering", role: "owner" },
        });
      }
      return Response.json({}, { status: 404 });
    }) as typeof fetch;

    const { deps, out, err, openBrowser } = makeDeps(store, fetchMock);
    openBrowser.mockImplementation((rawUrl: string) => {
      const u = new URL(rawUrl);
      expect(u.pathname).toBe("/auth/developer");
      expect(u.searchParams.get("code_challenge_method")).toBe("S256");
      capturedChallenge = u.searchParams.get("code_challenge") ?? "";
      const redirect = u.searchParams.get("redirect_uri") ?? "";
      const state = u.searchParams.get("state") ?? "";
      void fetch(`${redirect}?code=dmc_browserCode123456789&state=${encodeURIComponent(state)}`);
    });

    expect(await runAuthCommand(["login"], deps)).toBe(0);
    expect(err).toEqual([]);
    expect(out.join("\n")).toContain("browser@example.com");
    expect(out.join("\n")).not.toContain("dma_browserAccessToken1234567890");
    expect(out.join("\n")).not.toContain("dmr_browserRefreshToken1234567890");

    // If openBrowser throws synchronously, listener closes cleanly and command fails gracefully.
    const failing = makeDeps(createMemoryStore(), fetchMock);
    let leakedRedirect = "";
    failing.openBrowser.mockImplementation((rawUrl: string) => {
      leakedRedirect = new URL(rawUrl).searchParams.get("redirect_uri") ?? "";
      throw new Error("no browser binary");
    });
    expect(await runAuthCommand(["login"], failing.deps)).toBe(1);
    await expect(fetch(leakedRedirect)).rejects.toThrow();
  });

  it("rejects a silent keyring write after PKCE and revokes the new session without printing it", async () => {
    const store = createMemoryStore();
    store.set = async () => {};
    const refresh = "dmr_" + "x".repeat(32);
    let revoked = false;
    const { deps, openBrowser, out, err } = makeDeps(store, async (url, init) => {
      if (String(url).endsWith("/auth/revoke")) {
        revoked = init?.method === "POST" && JSON.parse(String(init.body)).token === refresh;
        return Response.json({ revoked });
      }
      return Response.json({
        access_token: "dma_" + "y".repeat(32),
        refresh_token: refresh,
        workspace_id: null,
      });
    });
    openBrowser.mockImplementation((url: string) => {
      const params = new URL(url).searchParams;
      void fetch(params.get("redirect_uri") + "?code=dmc_testcode123456&state=" + params.get("state"));
    });
    expect(await runAuthCommand(["login"], deps)).toBe(1);
    expect(revoked).toBe(true);
    expect(err.join(" ")).toMatch(/new session was revoked/i);
    expect([...out, ...err].join(" ")).not.toMatch(/Authentication successful|dma_|dmr_/);
  });

  it("fails closed when keyring refresh returns a stale record and cleanup is offline", async () => {
    const store = createMemoryStore({
      host: "https://driftmap.in",
      accessToken: "dma_" + "a".repeat(32),
      refreshToken: "dmr_" + "b".repeat(32),
      accessExpiresAt: 0,
    });
    store.set = async () => {};
    const { deps, out, err } = makeDeps(store, async (url) => {
      if (String(url).endsWith("/auth/revoke")) throw new Error("Offline");
      return Response.json({ access_token: "dma_" + "c".repeat(32), refresh_token: "dmr_" + "d".repeat(32) });
    });
    expect(await runAuthCommand(["whoami"], deps)).toBe(1);
    expect(err.join(" ")).toMatch(/Revoke the session in Developer Access/);
    expect([...out, ...err].join(" ")).not.toMatch(/Account:|dma_|dmr_/);
  });

  it("handles browser authorization denial cleanly", async () => {
    const store = createMemoryStore();
    const fetchMock = vi.fn() as typeof fetch;
    const { deps, err, openBrowser } = makeDeps(store, fetchMock);
    openBrowser.mockImplementation((rawUrl: string) => {
      const u = new URL(rawUrl);
      void fetch(`${u.searchParams.get("redirect_uri")}?error=access_denied&state=${encodeURIComponent(u.searchParams.get("state") ?? "")}`);
    });
    expect(await runAuthCommand(["login"], deps)).toBe(1);
    expect(err.join("\n")).toMatch(/denied/i);
    expect(store.map.size).toBe(0);
  });

  it("supports headless device flow with slow_down backoff, denial, expiry, and verification_uri origin check", async () => {
    const store = createMemoryStore();
    let pollCount = 0;
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe("error");
      const target = String(url);
      if (target.endsWith("/auth/device")) {
        return Response.json({
          device_code: "dmd_devicecode1234567890123",
          user_code: "ABCD-EFGH",
          verification_uri: "https://driftmap.in/auth/developer?mode=device",
          expires_in: 600,
          interval: 2,
        });
      }
      if (target.endsWith("/auth/token")) {
        pollCount++;
        if (pollCount === 1) return Response.json({ error: "authorization_pending" }, { status: 400 });
        if (pollCount === 2) return Response.json({ error: "slow_down" }, { status: 400 });
        return Response.json({
          access_token: "dma_secretAccessTokenValue123456",
          refresh_token: "dmr_secretRefreshTokenValue45678",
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

    const { deps, out, err, sleep } = makeDeps(store, fetchMock);
    expect(await runAuthCommand(["login", "--device"], deps)).toBe(0);
    expect(err).toEqual([]);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([2000, 2000, 7000]);
    const combined = out.join("\n");
    expect(combined).toContain("ABCD-EFGH");
    expect(combined).not.toContain("dma_secretAccessTokenValue123456");
    expect(combined).not.toContain("dmr_secretRefreshTokenValue45678");

    // Reject phishing verification_uri pointing at a different origin.
    const phishFetch = vi.fn(async () =>
      Response.json({
        device_code: "dmd_devicecode1234567890123",
        user_code: "WXYZ-2345",
        verification_uri: "https://evil.example/auth/developer?mode=device",
        expires_in: 600,
        interval: 2,
      }),
    ) as typeof fetch;
    const phish = makeDeps(createMemoryStore(), phishFetch);
    expect(await runAuthCommand(["login", "--device"], phish.deps)).toBe(1);
    expect(phish.err.join("\n")).toMatch(/unexpected verification URL/i);

    // Device denial stops polling.
    const denyFetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).endsWith("/auth/device")) {
        return Response.json({
          device_code: "dmd_devicecode1234567890123",
          user_code: "KLMN-6789",
          verification_uri: "https://driftmap.in/auth/developer?mode=device",
          expires_in: 600,
          interval: 2,
        });
      }
      return Response.json({ error: "access_denied", error_description: "Authorization was denied." }, { status: 400 });
    }) as typeof fetch;
    const denied = makeDeps(createMemoryStore(), denyFetch);
    expect(await runAuthCommand(["login", "--device"], denied.deps)).toBe(1);
    expect(denied.err.join("\n")).toMatch(/denied/i);
  });

  it("refreshes expired access tokens with single-flight concurrency, preserves store on 503, and clears on 401/403", async () => {
    const store = createMemoryStore({
      host: "https://driftmap.in",
      accessToken: "dma_expiredTokenValue1234567",
      refreshToken: "dmr_oldRefreshTokenValue12345",
      accessExpiresAt: Date.now() - 10_000,
    });
    let refreshes = 0;
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe("error");
      const target = String(url);
      if (target.endsWith("/auth/token")) {
        refreshes++;
        await new Promise((r) => setTimeout(r, 20));
        return Response.json({
          access_token: "dma_freshAccessTokenValue1234567",
          refresh_token: "dmr_freshRefreshTokenValue123456",
          expires_in: Number.NaN,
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
    const updated = store.map.get("https://driftmap.in")!;
    expect(updated.refreshToken).toBe("dmr_freshRefreshTokenValue123456");
    expect(Number.isFinite(updated.accessExpiresAt)).toBe(true);

    // Offline logout clears local credentials and warns about remote revocation.
    const lo = makeDeps(store, fetchMock);
    expect(await runAuthCommand(["logout"], lo.deps)).toBe(0);
    expect(store.map.size).toBe(0);
    expect(lo.out.join("\n")).toContain("Remote revocation could not be reached");

    // Transient 503 preserves stored credential.
    const store503 = createMemoryStore({
      host: "https://driftmap.in",
      accessToken: "dma_expiredTokenValue1234567",
      refreshToken: "dmr_keepMeRefreshValue12345",
      accessExpiresAt: Date.now() - 10_000,
    });
    const fetch503 = vi.fn(async () => Response.json({}, { status: 503 })) as typeof fetch;
    const r503 = makeDeps(store503, fetch503);
    expect(await runAuthCommand(["whoami"], r503.deps)).toBe(1);
    expect(store503.map.size).toBe(1);

    // 403 suspended/revoked clears stored credential immediately.
    const fetch403 = vi.fn(async () => Response.json({ error: "suspended" }, { status: 403 })) as typeof fetch;
    const r403 = makeDeps(store503, fetch403);
    expect(await runAuthCommand(["whoami"], r403.deps)).toBe(1);
    expect(store503.map.size).toBe(0);
  });

  it("isolates credentials strictly by host origin and fails safely when keyring write fails or server sends malformed tokens", async () => {
    const mismatched = createMemoryStore({
      host: "https://other.example",
      accessToken: "dma_otherOriginToken12345678",
      refreshToken: "dmr_otherOriginRefresh1234567",
      accessExpiresAt: Date.now() + 60_000,
    });
    // Simulate a buggy store returning the wrong origin's record.
    mismatched.get = async () => mismatched.map.get("https://other.example") ?? null;
    const fetchMock = vi.fn() as typeof fetch;
    const iso = makeDeps(mismatched, fetchMock);
    expect(await runAuthCommand(["whoami"], iso.deps)).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();

    // Keyring write failure surfaces error with no plaintext fallback.
    const failingStore: CredentialStore = {
      kind: "BrokenKeyring",
      async get() { return null; },
      async set() { throw new Error("No OS keyring available"); },
      async delete() { return undefined; },
    };
    const badFetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).endsWith("/auth/device")) {
        return Response.json({
          device_code: "dmd_devicecode1234567890123",
          user_code: "ABCD-EFGH",
          verification_uri: "https://driftmap.in/auth/developer?mode=device",
          expires_in: 600,
          interval: 2,
        });
      }
      return Response.json({
        access_token: "dma_goodAccessTokenValue123456",
        refresh_token: "dmr_goodRefreshTokenValue123456",
        expires_in: 900,
      });
    }) as typeof fetch;
    const failRun = makeDeps(failingStore, badFetch);
    expect(await runAuthCommand(["login", "--device"], failRun.deps)).toBe(1);
    expect(failRun.err.join("\n")).toMatch(/keyring/i);

    // Malformed token response (missing dma_/dmr_ prefix) rejected.
    const malformedFetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).endsWith("/auth/device")) {
        return Response.json({
          device_code: "dmd_devicecode1234567890123",
          user_code: "ABCD-EFGH",
          verification_uri: "https://driftmap.in/auth/developer?mode=device",
          expires_in: 600,
          interval: 2,
        });
      }
      return Response.json({ access_token: "bad", refresh_token: "bad" });
    }) as typeof fetch;
    const malStore = createMemoryStore();
    const malRun = makeDeps(malStore, malformedFetch);
    expect(await runAuthCommand(["login", "--device"], malRun.deps)).toBe(1);
    expect(malStore.map.size).toBe(0);
  });

  it("supports DRIFTMAP_TOKEN, workspace list/current/switch, auth sessions, online logout, and error redaction", async () => {
    const store = createMemoryStore({
      host: "https://driftmap.in",
      accessToken: "dma_storedAccessToken123456789",
      refreshToken: "dmr_storedRefreshToken12345678",
      accessExpiresAt: Date.now() + 60_000,
    });
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe("error");
      const target = String(url);
      if (target.endsWith("/auth/revoke")) return Response.json({ revoked: true });
      if (target.endsWith("/developer/sessions")) {
        return Response.json({
          sessions: [{ id: "s-1", clientKind: "cli", deviceLabel: "Dev Laptop", lastUsedAt: "2026-12-22T00:00:00Z" }],
        });
      }
      if (target.endsWith("/developer/workspaces")) {
        if (init?.method === "PATCH") {
          return Response.json({ workspace: { id: "ws-2", name: "Payments" } });
        }
        return Response.json({
          currentWorkspaceId: "ws-1",
          workspaces: [
            { id: "ws-1", name: "Checkout", role: "owner" },
            { id: "ws-2", name: "Payments", role: "editor" },
          ],
        });
      }
      return Response.json({
        account: { email: "ci@example.com" },
        plan: { name: "Team" },
        workspace: { id: "ws-1", name: "Checkout", role: "owner" },
      });
    }) as typeof fetch;

    const ci = makeDeps(createMemoryStore(), fetchMock, {
      DRIFTMAP_TOKEN: "dmp_citoken1234567890abcdef",
    });
    expect(await runAuthCommand(["whoami"], ci.deps)).toBe(0);
    expect(await runAuthCommand(["workspace", "list"], ci.deps)).toBe(0);
    expect(await runAuthCommand(["workspace", "current"], ci.deps)).toBe(0);
    expect(await runAuthCommand(["workspace", "switch", "ws-2"], ci.deps)).toBe(0);
    expect(await runAuthCommand(["auth", "sessions"], ci.deps)).toBe(0);
    expect(ci.out.join("\n")).toContain("Checkout");
    expect(ci.out.join("\n")).toContain("Payments");
    expect(ci.out.join("\n")).toContain("Dev Laptop");
    expect(ci.out.join("\n")).not.toContain("dmp_citoken1234567890abcdef");

    // Online logout revokes remotely and clears keyring.
    const lo = makeDeps(store, fetchMock);
    expect(await runAuthCommand(["logout"], lo.deps)).toBe(0);
    expect(lo.out.join("\n")).toContain("Signed out and revoked the remote session.");
    expect(store.map.size).toBe(0);

    // Network error redacts any embedded token.
    const leakyFetch = vi.fn(async () => {
      throw new Error("failed with dmp_leakySecretToken123456789");
    }) as typeof fetch;
    const leaky = makeDeps(createMemoryStore(), leakyFetch, {
      DRIFTMAP_TOKEN: "dmp_leakySecretToken123456789",
    });
    expect(await runAuthCommand(["whoami"], leaky.deps)).toBe(1);
    expect(leaky.err.join("\n")).toContain("dmp_[REDACTED]");
    expect(leaky.err.join("\n")).not.toContain("dmp_leakySecretToken123456789");
  });

  it.runIf(process.platform === "win32")(
    "round-trips credentials through real Windows Credential Manager with base64 encoding and cleans up",
    async () => {
      const osStore = createOsCredentialStore();
      expect(osStore.kind).toBe("Windows Credential Manager");
      const targetHost = "https://selftest-51619.invalid";
      const sample: StoredCredential = {
        host: targetHost,
        accessToken: "dma_winCredRoundtripAccess123456",
        refreshToken: "dmr_winCredRoundtripRefresh12345",
        accessExpiresAt: Date.now() + 60_000,
        sessionId: 'sess-"special"\\chars',
        workspaceId: null,
      };
      try {
        await osStore.set(targetHost, sample);
        const loaded = await osStore.get(targetHost);
        expect(loaded).toEqual(sample);
      } finally {
        await osStore.delete(targetHost);
      }
      expect(await osStore.get(targetHost)).toBeNull();
    },
    20_000,
  );

  it.runIf(process.platform === "darwin" && process.env.DRIFTMAP_TEST_OS_KEYRING === "1")(
    "round-trips credentials through real macOS Keychain with base64 encoding and cleans up",
    async () => {
      const osStore = createOsCredentialStore();
      expect(osStore.kind).toBe("macOS Keychain");
      const targetHost = "https://selftest-51620.invalid";
      const sample: StoredCredential = {
        host: targetHost,
        accessToken: "dma_macKeychainRoundtripAccess1234",
        refreshToken: "dmr_macKeychainRoundtripRefresh123",
        accessExpiresAt: Date.now() + 60_000,
        sessionId: 'sess-"special"\\chars',
        workspaceId: null,
      };
      try {
        await osStore.set(targetHost, sample);
        const loaded = await osStore.get(targetHost);
        expect(loaded).toEqual(sample);
      } finally {
        await osStore.delete(targetHost);
      }
      expect(await osStore.get(targetHost)).toBeNull();
    },
    20_000,
  );

  it.runIf(process.platform === "linux" && process.env.DRIFTMAP_TEST_OS_KEYRING === "1")(
    "round-trips credentials through real Linux Secret Service with base64 encoding and cleans up",
    async () => {
      const osStore = createOsCredentialStore();
      expect(osStore.kind).toBe("Linux Secret Service");
      const targetHost = "https://selftest-51620.invalid";
      const sample: StoredCredential = {
        host: targetHost,
        accessToken: "dma_linuxSecretRoundtripAccess123",
        refreshToken: "dmr_linuxSecretRoundtripRefresh12",
        accessExpiresAt: Date.now() + 60_000,
        sessionId: 'sess-"special"\\chars',
        workspaceId: null,
      };
      try {
        await osStore.set(targetHost, sample);
        const loaded = await osStore.get(targetHost);
        expect(loaded).toEqual(sample);
      } finally {
        await osStore.delete(targetHost);
      }
      expect(await osStore.get(targetHost)).toBeNull();
    },
    20_000,
  );

  it.runIf(process.platform === "linux" && process.env.DRIFTMAP_TEST_NO_KEYRING === "1")(
    "fails gracefully without plaintext fallback when Linux Secret Service is unavailable",
    async () => {
      const osStore = createOsCredentialStore();
      await expect(
        osStore.set("https://selftest-nokeyring.invalid", {
          host: "https://selftest-nokeyring.invalid",
          accessToken: "dma_noKeyringAccessToken12345678",
          refreshToken: "dmr_noKeyringRefreshToken1234567",
          accessExpiresAt: Date.now() + 60_000,
        }),
      ).rejects.toThrow(/No OS keyring available/i);
    },
    20_000,
  );
});
