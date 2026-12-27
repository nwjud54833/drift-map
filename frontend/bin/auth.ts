import { execFileSync } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { hostname, platform as osPlatform } from "node:os";

export const DEFAULT_AUTH_HOST = "https://driftmap.in";
const CALLBACK_TIMEOUT_MS = 120_000;
const REQUEST_TIMEOUT_MS = 15_000;
const KEYRING_SERVICE = "DriftMap:CLI";

export interface StoredCredential {
  host: string;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number;
  sessionId?: string;
  workspaceId?: string | null;
}

export interface CredentialStore {
  readonly kind: string;
  get(host: string): Promise<StoredCredential | null>;
  set(host: string, cred: StoredCredential): Promise<void>;
  delete(host: string): Promise<void>;
}

export function normalizeHost(raw?: string): string {
  const candidate = (raw || process.env.DRIFTMAP_HOST || DEFAULT_AUTH_HOST).trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("Invalid DriftMap host URL.");
  }
  const isLoopback = parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]" || parsed.hostname === "localhost";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback)) {
    throw new Error("DriftMap host must use HTTPS (HTTP is allowed only for loopback testing).");
  }
  if (parsed.username || parsed.password || parsed.hash || parsed.search || parsed.pathname !== "/") {
    throw new Error("DriftMap host must be an origin URL without path, query, or credentials.");
  }
  return parsed.origin;
}

export function redactSecrets(input: string): string {
  return input.replace(/\b(dma|dmr|dmc|dmd|dmp)_[A-Za-z0-9_-]{8,}\b/g, "$1_[REDACTED]");
}

function keyTarget(host: string): string {
  return `${KEYRING_SERVICE}:${host}`;
}

function encodeCredential(cred: StoredCredential): string {
  return Buffer.from(JSON.stringify(cred), "utf8").toString("base64");
}

function isValidReturnedTokenPair(
  data: Record<string, unknown>,
): data is Record<string, unknown> & { access_token: string; refresh_token: string } {
  return (
    typeof data.access_token === "string" &&
    /^dma_[A-Za-z0-9_-]{20,256}$/.test(data.access_token) &&
    typeof data.refresh_token === "string" &&
    /^dmr_[A-Za-z0-9_-]{20,256}$/.test(data.refresh_token)
  );
}

function safeTtlSeconds(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.trunc(n), 86_400) : 900;
}

function decodeCredential(raw: string): StoredCredential | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = trimmed.startsWith("{")
      ? JSON.parse(trimmed)
      : JSON.parse(Buffer.from(trimmed, "base64").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const c = parsed as Record<string, unknown>;
  if (
    typeof c.host !== "string" ||
    typeof c.accessToken !== "string" ||
    typeof c.refreshToken !== "string" ||
    typeof c.accessExpiresAt !== "number" ||
    !Number.isFinite(c.accessExpiresAt)
  ) {
    return null;
  }
  return c as unknown as StoredCredential;
}

/**
 * Native OS credential store (Windows Credential Manager, macOS Keychain,
 * Linux Secret Service). Tokens are always passed via stdin, never argv.
 * Never falls back to plaintext files on disk.
 */
export function createOsCredentialStore(): CredentialStore {
  const p = osPlatform();
  if (p === "win32") {
    const psHeader = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace DriftMapWin32 {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public UInt32 Flags; public UInt32 Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public UInt32 CredentialBlobSize; public IntPtr CredentialBlob;
    public UInt32 Persist; public UInt32 AttributeCount; public IntPtr Attributes;
    public string TargetAlias; public string UserName;
  }
  public static class CredMan {
    [DllImport("advapi32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    public static extern bool CredWriteW(ref CREDENTIAL cred, UInt32 flags);
    [DllImport("advapi32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    public static extern bool CredReadW(string target, UInt32 type, UInt32 flags, out IntPtr credPtr);
    [DllImport("advapi32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    public static extern bool CredDeleteW(string target, UInt32 type, UInt32 flags);
    [DllImport("advapi32.dll")]
    public static extern void CredFree(IntPtr credPtr);
  }
}
'@
`;
    const runPs = (script: string, stdin?: string) => {
      // A Windows PowerShell process can exit 0 before the command runs.
      // Only retry a silent exit. All three operations use the same key and payload.
      const done = ":driftmap-complete";
      for (let attempt = 0; attempt < 2; attempt++) {
        const output = execFileSync("powershell.exe", [
          "-NoProfile", "-NonInteractive", "-Command", script + "\n[Console]::Out.Write('" + done + "')",
        ], {
          input: stdin,
          encoding: "utf8",
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
          timeout: 10_000,
        });
        if (output.endsWith(done)) return output.slice(0, -done.length);
        if (output.length) break;
      }
      throw new Error("Windows Credential Manager did not confirm the operation.");
    };

    return {
      kind: "Windows Credential Manager",
      async get(host) {
        const target = keyTarget(host).replace(/'/g, "''");
        const script = `${psHeader}
$ptr = [IntPtr]::Zero
if ([DriftMapWin32.CredMan]::CredReadW('${target}', 1, 0, [ref]$ptr)) {
  try {
    $c = [System.Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][DriftMapWin32.CREDENTIAL])
    $bytes = New-Object byte[] $c.CredentialBlobSize
    [System.Runtime.InteropServices.Marshal]::Copy($c.CredentialBlob, $bytes, 0, $c.CredentialBlobSize)
    [Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($bytes))
  } finally { [DriftMapWin32.CredMan]::CredFree($ptr) }
}`;
        try {
          const out = runPs(script).trim();
          return out ? decodeCredential(out) : null;
        } catch {
          return null;
        }
      },
      async set(host, cred) {
        const target = keyTarget(host).replace(/'/g, "''");
        const payload = encodeCredential(cred);
        if (Buffer.byteLength(payload, "utf8") > 2400) {
          throw new Error("Credential payload exceeds Windows Credential Manager size limit.");
        }
        const script = `${psHeader}
$secret = [Console]::In.ReadToEnd()
if ($secret.Length -ne ${payload.length}) { throw 'Incomplete credential input' }
$bytes = [System.Text.Encoding]::UTF8.GetBytes($secret)
$ptr = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($bytes.Length)
try {
  [System.Runtime.InteropServices.Marshal]::Copy($bytes, 0, $ptr, $bytes.Length)
  $c = New-Object DriftMapWin32.CREDENTIAL
  $c.Type = 1; $c.TargetName = '${target}'; $c.UserName = 'driftmap-cli'
  $c.CredentialBlobSize = [UInt32]$bytes.Length; $c.CredentialBlob = $ptr; $c.Persist = 2
  if (-not [DriftMapWin32.CredMan]::CredWriteW([ref]$c, 0)) { throw 'CredWriteW failed' }
} finally { [System.Runtime.InteropServices.Marshal]::FreeHGlobal($ptr) }`;
        try {
          runPs(script, payload);
        } catch {
          throw new Error(
            "Unable to store credentials in Windows Credential Manager. Set DRIFTMAP_TOKEN for headless/CI usage.",
          );
        }
      },
      async delete(host) {
        const target = keyTarget(host).replace(/'/g, "''");
        try {
          runPs(`${psHeader}[void][DriftMapWin32.CredMan]::CredDeleteW('${target}', 1, 0)`);
        } catch {
          // Best-effort delete if absent.
        }
      },
    };
  }

  if (p === "darwin") {
    return {
      kind: "macOS Keychain",
      async get(host) {
        try {
          const out = execFileSync(
            "/usr/bin/security",
            ["find-generic-password", "-s", keyTarget(host), "-a", "driftmap-cli", "-w"],
            { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10_000 },
          ).trim();
          return out ? decodeCredential(out) : null;
        } catch {
          return null;
        }
      },
      async set(host, cred) {
        const payload = encodeCredential(cred);
        const target = keyTarget(host);
        if (!/^DriftMap:CLI:https?:\/\/[A-Za-z0-9.:\[\]-]+$/.test(target)) {
          throw new Error("Invalid credential storage target.");
        }
        const cmd = `add-generic-password -U -s "${target}" -a "driftmap-cli" -w "${payload}"\n`;
        try {
          execFileSync("/usr/bin/security", ["-i"], {
            input: cmd,
            encoding: "utf8",
            stdio: ["pipe", "pipe", "pipe"],
            timeout: 10_000,
          });
        } catch {
          throw new Error(
            "Unable to store credentials in macOS Keychain. Set DRIFTMAP_TOKEN for headless/CI usage.",
          );
        }
      },
      async delete(host) {
        try {
          execFileSync(
            "/usr/bin/security",
            ["delete-generic-password", "-s", keyTarget(host), "-a", "driftmap-cli"],
            { stdio: ["ignore", "ignore", "ignore"], timeout: 10_000 },
          );
        } catch {
          // Best-effort delete if absent.
        }
      },
    };
  }

  // Linux Secret Service (libsecret / secret-tool). No plaintext fallback.
  return {
    kind: "Linux Secret Service",
    async get(host) {
      try {
        const out = execFileSync("secret-tool", ["lookup", "service", keyTarget(host), "account", "driftmap-cli"], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 10_000,
        }).trim();
        return out ? decodeCredential(out) : null;
      } catch {
        return null;
      }
    },
    async set(host, cred) {
      try {
        execFileSync(
          "secret-tool",
          ["store", "--label=DriftMap CLI", "service", keyTarget(host), "account", "driftmap-cli"],
          { input: encodeCredential(cred), encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 10_000 },
        );
      } catch {
        throw new Error(
          "No OS keyring available (secret-tool missing or locked). DriftMap will not store plaintext tokens; set DRIFTMAP_TOKEN instead.",
        );
      }
    },
    async delete(host) {
      try {
        execFileSync("secret-tool", ["clear", "service", keyTarget(host), "account", "driftmap-cli"], {
          stdio: ["ignore", "ignore", "ignore"],
          timeout: 10_000,
        });
      } catch {
        // Best-effort delete if absent.
      }
    },
  };
}

export function generatePkcePair() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier, "ascii").digest("base64url");
  const state = randomBytes(24).toString("base64url");
  return { verifier, challenge, state };
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

function defaultOpenBrowser(url: string) {
  if (/[\x00-\x1f\x7f]/.test(url)) return;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  const isLoopback = parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]" || parsed.hostname === "localhost";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback)) return;

  const p = osPlatform();
  try {
    if (p === "win32") {
      execFileSync("rundll32", ["url.dll,FileProtocolHandler", parsed.toString()], { stdio: "ignore", windowsHide: true });
    } else if (p === "darwin") {
      execFileSync("open", [parsed.toString()], { stdio: "ignore" });
    } else {
      execFileSync("xdg-open", [parsed.toString()], { stdio: "ignore" });
    }
  } catch {
    // User can open the printed URL manually.
  }
}

export interface AuthDeps {
  store: CredentialStore;
  fetchImpl: typeof fetch;
  openBrowser: (url: string) => void;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  env: Record<string, string | undefined>;
}

export function defaultAuthDeps(): AuthDeps {
  return {
    store: createOsCredentialStore(),
    fetchImpl: fetch,
    openBrowser: defaultOpenBrowser,
    stdout: (line) => process.stdout.write(line + "\n"),
    stderr: (line) => process.stderr.write(line + "\n"),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    env: process.env,
  };
}

async function fetchJson(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit = {},
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { ...init, redirect: "error", signal: controller.signal });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function waitForLoopbackCallback(expectedState: string, timeoutMs = CALLBACK_TIMEOUT_MS) {
  let handled = false;
  let resolveResult!: (value: { code?: string; error?: string }) => void;
  let rejectResult!: (reason: Error) => void;
  const result = new Promise<{ code?: string; error?: string }>((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/callback") {
      res.writeHead(404, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
      res.end("Not found");
      return;
    }
    if (handled) {
      res.writeHead(409, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
      res.end("Callback already processed.");
      return;
    }
    const state = url.searchParams.get("state") ?? "";
    const code = url.searchParams.get("code") ?? "";
    const error = url.searchParams.get("error") ?? "";
    if (!safeEqual(state, expectedState)) {
      res.writeHead(400, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
      res.end("Invalid state parameter.");
      return;
    }
    handled = true;
    clearTimeout(timer);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(
      error
        ? "<!doctype html><title>DriftMap CLI</title><p>Authorization denied. You can close this window.</p>"
        : "<!doctype html><title>DriftMap CLI</title><p>Authentication complete. Return to your terminal and close this window.</p>",
    );
    server.close();
    if (error) resolveResult({ error });
    else if (code && /^[A-Za-z0-9_-]{8,256}$/.test(code)) resolveResult({ code });
    else resolveResult({ error: "missing_code" });
  });

  const timer = setTimeout(() => {
    if (!handled) {
      handled = true;
      server.close();
      rejectResult(new Error("Authentication timed out. Run driftmap login again."));
    }
  }, timeoutMs);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    clearTimeout(timer);
    server.close();
    throw new Error("Could not bind loopback callback port.");
  }
  return {
    redirectUri: `http://127.0.0.1:${addr.port}/callback`,
    wait: result,
    close: () => {
      clearTimeout(timer);
      server.close();
    },
  };
}

// Single-flight refresh guard prevents concurrent commands from double-spending a refresh token.
const inflightRefreshes = new Map<string, Promise<string>>();

async function resolveBearerToken(host: string, deps: AuthDeps): Promise<{ token: string; source: "env" | "keyring" }> {
  const envToken = deps.env.DRIFTMAP_TOKEN?.trim();
  if (envToken) return { token: envToken, source: "env" };

  const cred = await deps.store.get(host);
  if (!cred || cred.host !== host) {
    throw new Error("Not signed in. Run `driftmap login` or set DRIFTMAP_TOKEN.");
  }
  if (!/^dma_[A-Za-z0-9_-]{8,256}$/.test(cred.accessToken) || !/^dmr_[A-Za-z0-9_-]{8,256}$/.test(cred.refreshToken)) {
    await deps.store.delete(host);
    throw new Error("Stored credential is invalid. Run `driftmap login` to sign in again.");
  }
  if (cred.accessExpiresAt > Date.now() + 30_000) {
    return { token: cred.accessToken, source: "keyring" };
  }

  let pending = inflightRefreshes.get(host);
  if (!pending) {
    pending = (async () => {
      const res = await fetchJson(deps.fetchImpl, `${host}/api/developer/auth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grant_type: "refresh_token", refresh_token: cred.refreshToken }),
      });
      if (!res.ok) {
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          await deps.store.delete(host);
          throw new Error("Session expired or revoked. Run `driftmap login` to sign in again.");
        }
        throw new Error(`Unable to refresh session right now (HTTP ${res.status}). Retry shortly.`);
      }
      if (!isValidReturnedTokenPair(res.data)) {
        throw new Error("Server returned an invalid token response.");
      }
      const next: StoredCredential = {
        host,
        accessToken: res.data.access_token,
        refreshToken: res.data.refresh_token,
        accessExpiresAt: Date.now() + safeTtlSeconds(res.data.expires_in) * 1000,
        sessionId: typeof res.data.session_id === "string" ? res.data.session_id : cred.sessionId,
        workspaceId: typeof res.data.workspace_id === "string" ? res.data.workspace_id : cred.workspaceId,
      };
      await persistCredential(host, next, deps);
      return next.accessToken;
    })().finally(() => inflightRefreshes.delete(host));
    inflightRefreshes.set(host, pending);
  }
  return { token: await pending, source: "keyring" };
}

function flagValue(argv: string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  if (idx === -1) return undefined;
  const val = argv[idx + 1];
  if (val === undefined || val.startsWith("--")) {
    throw new Error(`Option ${flag} requires a value.`);
  }
  return val;
}

function hasFlag(argv: string[], flag: string): boolean {
  return argv.includes(flag);
}

function deviceMeta() {
  return {
    deviceLabel: `${hostname().slice(0, 48)} · CLI`,
    platform: `${osPlatform()} ${process.version}`,
  };
}

async function persistCredential(host: string, next: StoredCredential, deps: AuthDeps) {
  try {
    await deps.store.set(host, next);
    const saved = await deps.store.get(host);
    if (saved?.host === host && saved.accessToken === next.accessToken &&
        saved.refreshToken === next.refreshToken && saved.accessExpiresAt === next.accessExpiresAt) return;
  } catch {
    // Never relay native error output, which could include credential data.
  }
  const revoked = await fetchJson(deps.fetchImpl, `${host}/api/developer/auth/revoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: next.refreshToken, reason: "logout" }),
  }).then((res) => res.ok).catch(() => false);
  throw new Error("Unable to verify OS keyring storage. " + (revoked
    ? "The new session was revoked."
    : "Revoke the session in Developer Access before retrying."));
}

async function saveTokenResponse(host: string, data: Record<string, unknown>, deps: AuthDeps) {
  if (!isValidReturnedTokenPair(data)) {
    throw new Error("Server returned an incomplete token response.");
  }
  await persistCredential(host, {
    host,
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    accessExpiresAt: Date.now() + safeTtlSeconds(data.expires_in) * 1000,
    sessionId: typeof data.session_id === "string" ? data.session_id : undefined,
    workspaceId: typeof data.workspace_id === "string" ? data.workspace_id : null,
  }, deps);
}

async function printIdentity(host: string, token: string, deps: AuthDeps) {
  const res = await fetchJson(deps.fetchImpl, `${host}/api/developer/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(String(res.data.error_description ?? "Unable to fetch account details."));
  }
  const account = (res.data.account ?? {}) as { email?: string; name?: string };
  const plan = (res.data.plan ?? {}) as { name?: string };
  const ws = (res.data.workspace ?? null) as { name?: string; role?: string } | null;
  deps.stdout(`Account: ${account.email ?? account.name ?? "Unknown"}`);
  if (ws) deps.stdout(`Workspace: ${ws.name} (${ws.role})`);
  deps.stdout(`Plan: ${plan.name ?? "Free"}`);
}

export async function runAuthCommand(argv: string[], deps: AuthDeps = defaultAuthDeps()): Promise<number | null> {
  const cmd = argv[0];
  if (!cmd || !["login", "logout", "whoami", "auth", "workspace"].includes(cmd)) {
    return null;
  }

  try {
    const host = normalizeHost(flagValue(argv, "--host"));

    if (cmd === "login") {
      if (hasFlag(argv, "--help")) {
        deps.stdout("Usage: driftmap login [--device] [--host <origin>] [--scopes <space-separated>]");
        return 0;
      }
      const scopes = flagValue(argv, "--scopes");
      const meta = deviceMeta();
      deps.stdout("DriftMap CLI\n");

      if (hasFlag(argv, "--device")) {
        const start = await fetchJson(deps.fetchImpl, `${host}/api/developer/auth/device`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            client_id: "cli",
            ...(scopes ? { scope: scopes } : {}),
            device_label: meta.deviceLabel,
            platform: meta.platform,
          }),
        });
        if (!start.ok || typeof start.data.device_code !== "string" || typeof start.data.user_code !== "string") {
          throw new Error(String(start.data.error_description ?? "Could not start device authorization."));
        }
        const verificationUri = typeof start.data.verification_uri === "string" ? start.data.verification_uri : "";
        if (!verificationUri.startsWith(`${host}/`)) {
          throw new Error("Server returned an unexpected verification URL.");
        }
        deps.stdout(`Open: ${verificationUri}`);
        deps.stdout(`Code: ${start.data.user_code}\n`);
        deps.stdout("Waiting for approval...");

        const deviceCode = start.data.device_code;
        let intervalMs = Math.max(2, Number(start.data.interval ?? 5)) * 1000;
        const deadline = Date.now() + safeTtlSeconds(start.data.expires_in ?? 600) * 1000;

        while (Date.now() < deadline) {
          await deps.sleep(intervalMs);
          const poll = await fetchJson(deps.fetchImpl, `${host}/api/developer/auth/token`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              grant_type: "urn:ietf:params:oauth:grant-type:device_code",
              device_code: deviceCode,
            }),
          });
          if (poll.ok) {
            await saveTokenResponse(host, poll.data, deps);
            deps.stdout("\nAuthentication successful.\n");
            await printIdentity(host, String(poll.data.access_token), deps);
            deps.stdout("\nRun driftmap whoami to view your account.");
            return 0;
          }
          const code = String(poll.data.error ?? "");
          if (code === "authorization_pending") continue;
          if (code === "slow_down") {
            intervalMs = Math.min(intervalMs + 5_000, 60_000);
            continue;
          }
          throw new Error(String(poll.data.error_description ?? "Device authorization failed."));
        }
        throw new Error("Device authorization expired. Run `driftmap login --device` again.");
      }

      const pkce = generatePkcePair();
      const listener = await waitForLoopbackCallback(pkce.state);
      let outcome: { code?: string; error?: string };
      try {
        const authUrl = new URL(`${host}/auth/developer`);
        authUrl.searchParams.set("client_id", "cli");
        authUrl.searchParams.set("redirect_uri", listener.redirectUri);
        authUrl.searchParams.set("code_challenge", pkce.challenge);
        authUrl.searchParams.set("code_challenge_method", "S256");
        authUrl.searchParams.set("state", pkce.state);
        authUrl.searchParams.set("device_label", meta.deviceLabel);
        authUrl.searchParams.set("platform", meta.platform);
        if (scopes) authUrl.searchParams.set("scope", scopes);

        deps.stdout("Opening your browser to authenticate...");
        deps.openBrowser(authUrl.toString());
        outcome = await listener.wait;
      } finally {
        listener.close();
      }
      if (outcome.error || !outcome.code) {
        throw new Error("Authorization was denied or incomplete.");
      }
      const exchanged = await fetchJson(deps.fetchImpl, `${host}/api/developer/auth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          code: outcome.code,
          code_verifier: pkce.verifier,
          redirect_uri: listener.redirectUri,
          client_id: "cli",
        }),
      });
      if (!exchanged.ok) {
        throw new Error(String(exchanged.data.error_description ?? "Token exchange failed."));
      }
      await saveTokenResponse(host, exchanged.data, deps);
      deps.stdout("\nAuthentication successful.\n");
      await printIdentity(host, String(exchanged.data.access_token), deps);
      deps.stdout("\nRun driftmap whoami to view your account.");
      return 0;
    }

    if (cmd === "logout" || (cmd === "auth" && argv[1] === "revoke")) {
      const cred = await deps.store.get(host);
      let remoteRevoked = false;
      if (cred) {
        try {
          const res = await fetchJson(deps.fetchImpl, `${host}/api/developer/auth/revoke`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token: cred.refreshToken, reason: cmd === "logout" ? "logout" : "user_revoked" }),
          });
          remoteRevoked = res.ok;
        } catch {
          remoteRevoked = false;
        }
        await deps.store.delete(host);
      }
      if (!cred) {
        deps.stdout("No stored CLI session found. (Unset DRIFTMAP_TOKEN manually if set.)");
        return 0;
      }
      deps.stdout(
        remoteRevoked
          ? "Signed out and revoked the remote session."
          : "Removed local credentials. Remote revocation could not be reached — revoke the session at /settings/developer-access.",
      );
      return 0;
    }

    if (cmd === "whoami" || (cmd === "auth" && argv[1] === "status")) {
      const { token, source } = await resolveBearerToken(host, deps);
      await printIdentity(host, token, deps);
      deps.stdout(`Credential source: ${source === "env" ? "DRIFTMAP_TOKEN environment variable" : deps.store.kind}`);
      return 0;
    }

    if (cmd === "auth" && argv[1] === "sessions") {
      const { token } = await resolveBearerToken(host, deps);
      const res = await fetchJson(deps.fetchImpl, `${host}/api/developer/sessions`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(String(res.data.error_description ?? "Unable to list sessions."));
      const sessions = (res.data.sessions ?? []) as {
        id: string;
        clientKind: string;
        deviceLabel: string;
        lastUsedAt: string;
      }[];
      if (!sessions.length) {
        deps.stdout("No active developer sessions.");
        return 0;
      }
      for (const s of sessions) {
        deps.stdout(`${s.id}  [${s.clientKind}]  ${s.deviceLabel}  last used ${s.lastUsedAt}`);
      }
      return 0;
    }

    if (cmd === "workspace") {
      const sub = argv[1];
      const { token } = await resolveBearerToken(host, deps);
      if (sub === "list" || sub === "current") {
        const res = await fetchJson(deps.fetchImpl, `${host}/api/developer/workspaces`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(String(res.data.error_description ?? "Unable to load workspaces."));
        const current = res.data.currentWorkspaceId as string | null;
        const workspaces = (res.data.workspaces ?? []) as { id: string; name: string; role: string }[];
        if (sub === "current") {
          const active = workspaces.find((w) => w.id === current) ?? workspaces[0];
          deps.stdout(active ? `${active.name} (${active.id}, ${active.role})` : "No accessible workspace.");
          return 0;
        }
        if (!workspaces.length) {
          deps.stdout("No cloud workspaces found.");
          return 0;
        }
        for (const w of workspaces) {
          const marker = w.id === current ? "*" : " ";
          deps.stdout(`${marker} ${w.name}  (${w.id})  [${w.role}]`);
        }
        return 0;
      }
      if (sub === "switch" && argv[2]) {
        const res = await fetchJson(deps.fetchImpl, `${host}/api/developer/workspaces`, {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ workspace: argv[2] }),
        });
        if (!res.ok) throw new Error(String(res.data.error_description ?? "Unable to switch workspace."));
        const ws = (res.data.workspace ?? {}) as { id?: string; name?: string };
        deps.stdout(`Switched active workspace to ${ws.name} (${ws.id}).`);
        return 0;
      }
      deps.stderr("Usage: driftmap workspace <list|current|switch <id-or-name>> [--host <origin>]");
      return 2;
    }

    deps.stderr("Unknown auth subcommand. Use: login, logout, whoami, auth <status|revoke|sessions>, workspace <list|current|switch>.");
    return 2;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Authentication error.";
    deps.stderr(redactSecrets(message));
    return 1;
  }
}
