import * as v from "vscode";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const AUTH_PROVIDER_ID = "driftmap";
export const DEFAULT_AUTH_HOST = "https://driftmap.in";
export const AUTH_HOST = DEFAULT_AUTH_HOST;
export const VSCODE_CALLBACK_URI = "vscode://driftmap.driftmap/auth-callback";
const SECRET_KEY = "driftmap.developer.credential.v1";
const CALLBACK_TIMEOUT_MS = 120_000;

/**
 * Resolves the DriftMap auth server origin strictly from the process environment
 * (never from workspace settings, so untrusted repos cannot redirect sign-in).
 * HTTPS is required except for explicit loopback development hosts.
 */
export function resolveAuthHost(raw?: string): string {
  const candidate = (raw ?? process.env.DRIFTMAP_HOST ?? DEFAULT_AUTH_HOST).trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("Invalid DRIFTMAP_HOST URL.");
  }
  const isLoopback =
    parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]" || parsed.hostname === "localhost";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback)) {
    throw new Error("DRIFTMAP_HOST must use HTTPS (HTTP is allowed only for loopback testing).");
  }
  if (parsed.username || parsed.password || parsed.hash || parsed.search || parsed.pathname !== "/") {
    throw new Error("DRIFTMAP_HOST must be an origin URL without path, query, or credentials.");
  }
  return parsed.origin;
}

export type ConnectionState =
  | "local"
  | "signing-in"
  | "connected"
  | "expired"
  | "offline";

export interface StoredSessionRecord {
  host?: string;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number;
  sessionId: string;
  accountId: string;
  accountLabel: string;
  planName: string;
  workspaceId: string | null;
  workspaceName: string | null;
  scopes: string[];
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  role: string;
}

export function generatePkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier, "ascii").digest("base64url");
  const state = randomBytes(24).toString("base64url");
  return { verifier, challenge, state };
}

export function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function isValidAuthCallbackUri(uri: { scheme: string; authority: string; path: string }): boolean {
  return (
    uri.scheme === "vscode" &&
    uri.authority === "driftmap.driftmap" &&
    uri.path === "/auth-callback"
  );
}

function isValidTokenPair(data: Record<string, unknown>): data is Record<string, unknown> & {
  access_token: string;
  refresh_token: string;
} {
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

function isStoredRecord(value: unknown): value is StoredSessionRecord {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.accessToken === "string" &&
    /^dma_[A-Za-z0-9_-]{20,256}$/.test(r.accessToken) &&
    typeof r.refreshToken === "string" &&
    /^dmr_[A-Za-z0-9_-]{20,256}$/.test(r.refreshToken) &&
    typeof r.accessExpiresAt === "number" &&
    Number.isFinite(r.accessExpiresAt) &&
    typeof r.sessionId === "string" &&
    typeof r.accountId === "string" &&
    typeof r.accountLabel === "string" &&
    typeof r.planName === "string" &&
    Array.isArray(r.scopes)
  );
}

/**
 * Official VS Code AuthenticationProvider backed solely by SecretStorage.
 * Tokens are never persisted to settings.json, globalState, workspaceState, or logs.
 */
export class DriftMapAuthProvider implements v.AuthenticationProvider, v.UriHandler, v.Disposable {
  private readonly sessionChangeEmitter = new v.EventEmitter<v.AuthenticationProviderAuthenticationSessionsChangeEvent>();
  private readonly stateChangeEmitter = new v.EventEmitter<ConnectionState>();
  readonly onDidChangeSessions = this.sessionChangeEmitter.event;
  readonly onDidChangeState = this.stateChangeEmitter.event;

  private pending: {
    state: string;
    verifier: string;
    resolve: (code: string) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  private inflightRefresh: Promise<StoredSessionRecord | null> | null = null;
  private state: ConnectionState = "local";
  private cached: StoredSessionRecord | null = null;

  constructor(private readonly ctx: v.ExtensionContext) {}

  get connectionState(): ConnectionState {
    return this.state;
  }

  get currentRecord(): StoredSessionRecord | null {
    return this.cached;
  }

  private setState(next: ConnectionState) {
    this.state = next;
    this.stateChangeEmitter.fire(next);
  }

  async restore(): Promise<StoredSessionRecord | null> {
    try {
      const raw = await this.ctx.secrets.get(SECRET_KEY);
      if (!raw) {
        this.cached = null;
        this.setState("local");
        return null;
      }
      const parsed: unknown = JSON.parse(raw);
      const expectedHost = resolveAuthHost();
      if (
        !isStoredRecord(parsed) ||
        (parsed.host !== undefined && parsed.host !== expectedHost)
      ) {
        await this.ctx.secrets.delete(SECRET_KEY);
        this.cached = null;
        this.setState("local");
        return null;
      }
      this.cached = parsed;
      this.setState(parsed.accessExpiresAt > Date.now() + 30_000 ? "connected" : "expired");
      return parsed;
    } catch {
      this.cached = null;
      this.setState("local");
      return null;
    }
  }

  private toVsCodeSession(record: StoredSessionRecord): v.AuthenticationSession {
    return {
      id: record.sessionId,
      accessToken: record.accessToken,
      account: { id: record.accountId, label: record.accountLabel },
      scopes: record.scopes,
    };
  }

  async getSessions(): Promise<v.AuthenticationSession[]> {
    const rec = this.cached ?? (await this.restore());
    return rec ? [this.toVsCodeSession(rec)] : [];
  }

  handleUri(uri: v.Uri): void {
    if (!isValidAuthCallbackUri(uri) || !this.pending) return;
    const params = new URLSearchParams(uri.query);
    const state = params.get("state") ?? "";
    const code = params.get("code") ?? "";
    const error = params.get("error") ?? "";
    if (!constantTimeMatch(state, this.pending.state)) return;

    const current = this.pending;
    this.pending = null;
    clearTimeout(current.timer);
    if (error || !code || !/^[A-Za-z0-9_-]{8,256}$/.test(code)) current.reject(new Error("Sign-in was canceled or denied."));
    else current.resolve(code);
  }

  private assertTrustedForCloud(): void {
    if (!v.workspace.isTrusted) {
      throw new Error("Cloud actions are disabled in untrusted workspaces. Trust this workspace or continue offline.");
    }
  }

  async createSession(scopes: readonly string[]): Promise<v.AuthenticationSession> {
    this.assertTrustedForCloud();
    if (this.pending) {
      throw new Error("A DriftMap sign-in flow is already in progress.");
    }

    const pkce = generatePkce();
    const effectiveScopes = scopes.length
      ? [...scopes]
      : ["profile:read", "workspaces:read", "contracts:read", "comparisons:read", "reports:read"];

    const authHost = resolveAuthHost();
    const authUrl = new URL(`${authHost}/auth/developer`);
    authUrl.searchParams.set("client_id", "vscode");
    authUrl.searchParams.set("redirect_uri", VSCODE_CALLBACK_URI);
    authUrl.searchParams.set("code_challenge", pkce.challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("state", pkce.state);
    authUrl.searchParams.set("scope", effectiveScopes.join(" "));
    authUrl.searchParams.set("device_label", `${v.env.appName} (${process.platform})`);
    authUrl.searchParams.set("platform", process.platform);

    this.setState("signing-in");
    const codePromise = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending?.state === pkce.state) {
          this.pending = null;
          reject(new Error("DriftMap sign-in timed out. Try signing in again."));
        }
      }, CALLBACK_TIMEOUT_MS);
      this.pending = { state: pkce.state, verifier: pkce.verifier, resolve, reject, timer };
    });

    try {
      const opened = await v.env.openExternal(v.Uri.parse(authUrl.toString()));
      if (!opened) throw new Error("Could not open your browser to sign in to DriftMap.");
      const code = await codePromise;

      const tokenRes = await fetch(`${authHost}/api/developer/auth/token`, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          code,
          code_verifier: pkce.verifier,
          redirect_uri: VSCODE_CALLBACK_URI,
          client_id: "vscode",
        }),
      });
      const tokenData = (await tokenRes.json().catch(() => ({}))) as Record<string, unknown>;
      if (!tokenRes.ok || !isValidTokenPair(tokenData)) {
        throw new Error(String(tokenData.error_description ?? "Token exchange failed."));
      }

      const meRes = await fetch(`${authHost}/api/developer/me`, {
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!meRes.ok) throw new Error("Unable to load your DriftMap account profile.");
      const me = (await meRes.json()) as {
        account: { id: string; email?: string; name?: string };
        plan: { name: string };
        workspace: { id: string; name: string } | null;
      };

      const record: StoredSessionRecord = {
        host: authHost,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        accessExpiresAt: Date.now() + safeTtlSeconds(tokenData.expires_in) * 1000,
        sessionId: String(tokenData.session_id ?? "vscode"),
        accountId: me.account.id,
        accountLabel: me.account.email ?? me.account.name ?? "DriftMap account",
        planName: me.plan.name,
        workspaceId: me.workspace?.id ?? null,
        workspaceName: me.workspace?.name ?? null,
        scopes: effectiveScopes,
      };
      await this.ctx.secrets.store(SECRET_KEY, JSON.stringify(record));
      this.cached = record;
      this.setState("connected");
      const session = this.toVsCodeSession(record);
      this.sessionChangeEmitter.fire({ added: [session], removed: [], changed: [] });
      return session;
    } catch (error) {
      if (this.pending?.state === pkce.state) {
        clearTimeout(this.pending.timer);
        this.pending = null;
      }
      this.setState(this.cached ? "expired" : "local");
      throw error;
    }
  }

  async refreshIfNeeded(force = false): Promise<StoredSessionRecord | null> {
    if (!v.workspace.isTrusted) return null;
    const rec = this.cached ?? (await this.restore());
    if (!rec) return null;
    if (!force && rec.accessExpiresAt > Date.now() + 30_000) return rec;
    if (this.inflightRefresh) return this.inflightRefresh;

    this.inflightRefresh = (async () => {
      try {
        const authHost = rec.host ?? resolveAuthHost();
        if (authHost !== resolveAuthHost()) {
          await this.clearLocal(rec);
          this.setState("local");
          return null;
        }
        const res = await fetch(`${authHost}/api/developer/auth/token`, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(15_000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ grant_type: "refresh_token", refresh_token: rec.refreshToken }),
        });
        if (!res.ok) {
          if (res.status === 401 || res.status === 400 || res.status === 403) {
            await this.clearLocal(rec);
            this.setState("expired");
            return null;
          }
          this.setState("offline");
          return rec;
        }
        const data = (await res.json()) as Record<string, unknown>;
        if (!isValidTokenPair(data)) {
          this.setState("expired");
          return null;
        }
        const next: StoredSessionRecord = {
          ...rec,
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          accessExpiresAt: Date.now() + safeTtlSeconds(data.expires_in) * 1000,
        };
        await this.ctx.secrets.store(SECRET_KEY, JSON.stringify(next));
        this.cached = next;
        this.setState("connected");
        this.sessionChangeEmitter.fire({
          added: [],
          removed: [],
          changed: [this.toVsCodeSession(next)],
        });
        return next;
      } catch {
        this.setState("offline");
        return rec;
      } finally {
        this.inflightRefresh = null;
      }
    })();
    return this.inflightRefresh;
  }

  async listWorkspaces(): Promise<{ currentId: string | null; workspaces: WorkspaceSummary[] }> {
    this.assertTrustedForCloud();
    const rec = await this.refreshIfNeeded();
    if (!rec) throw new Error("Sign in to DriftMap first.");
    const authHost = resolveAuthHost();
    const res = await fetch(`${authHost}/api/developer/workspaces`, {
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${rec.accessToken}` },
    });
    if (!res.ok) throw new Error("Could not load workspaces.");
    const data = (await res.json()) as {
      currentWorkspaceId: string | null;
      workspaces: WorkspaceSummary[];
    };
    return { currentId: data.currentWorkspaceId, workspaces: data.workspaces };
  }

  async switchWorkspace(target: WorkspaceSummary): Promise<void> {
    this.assertTrustedForCloud();
    const rec = await this.refreshIfNeeded();
    if (!rec) throw new Error("Sign in to DriftMap first.");
    const authHost = resolveAuthHost();
    const res = await fetch(`${authHost}/api/developer/workspaces`, {
      method: "PATCH",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${rec.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ workspace: target.id }),
    });
    if (!res.ok) throw new Error("Could not switch workspace.");
    const next: StoredSessionRecord = {
      ...rec,
      workspaceId: target.id,
      workspaceName: target.name,
    };
    await this.ctx.secrets.store(SECRET_KEY, JSON.stringify(next));
    this.cached = next;
    this.setState("connected");
  }

  private async clearLocal(rec: StoredSessionRecord | null) {
    await this.ctx.secrets.delete(SECRET_KEY);
    this.cached = null;
    if (rec) {
      this.sessionChangeEmitter.fire({
        added: [],
        removed: [this.toVsCodeSession(rec)],
        changed: [],
      });
    }
  }

  async removeSession(): Promise<boolean> {
    const rec = this.cached ?? (await this.restore());
    let remoteRevoked = false;
    if (rec) {
      try {
        const authHost = rec.host ?? resolveAuthHost();
        const res = await fetch(`${authHost}/api/developer/auth/revoke`, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: rec.refreshToken, reason: "logout" }),
        });
        remoteRevoked = res.ok;
      } catch {
        remoteRevoked = false;
      }
    }
    await this.clearLocal(rec);
    this.setState("local");
    return remoteRevoked;
  }

  dispose(): void {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error("DriftMap extension deactivated."));
      this.pending = null;
    }
    this.sessionChangeEmitter.dispose();
    this.stateChangeEmitter.dispose();
  }
}
