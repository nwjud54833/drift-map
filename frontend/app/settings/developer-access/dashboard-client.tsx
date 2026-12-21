"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, KeyRound, RefreshCw, Shield, Trash2 } from "lucide-react";
import {
  DEVELOPER_SCOPES,
  SCOPE_DESCRIPTIONS,
  TOKEN_POLICY,
  type DeveloperScope,
} from "@/lib/developer/identity-constants";

type SessionRow = {
  id: string;
  clientKind: string;
  clientName: string;
  deviceLabel: string;
  platform: string | null;
  scopes: string[];
  workspaceId: string | null;
  workspaceName: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
};

type TokenRow = {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  workspaceId: string | null;
  workspaceName: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
  revocationReason: string | null;
};

type EventRow = {
  id: string;
  event: string;
  clientKind: string | null;
  targetId: string | null;
  scopes: string[];
  metadata: Record<string, unknown>;
  createdAt: string;
};

type Props = {
  email: string;
  initial: {
    sessions: SessionRow[];
    tokens: TokenRow[];
    events: EventRow[];
    workspaces: { id: string; name: string; role: string }[];
    ciGrantCount: number;
  };
};

const TABS = [
  ["overview", "Overview"],
  ["apps", "Connected Applications"],
  ["sessions", "Active Sessions"],
  ["tokens", "Personal Access Tokens"],
  ["automation", "Automation Credentials"],
  ["activity", "Security Activity"],
] as const;

type TabId = (typeof TABS)[number][0];

function fmt(iso: string | null) {
  if (!iso) return "Never";
  return new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

export function DeveloperAccessDashboard({ email, initial }: Props) {
  const [tab, setTab] = useState<TabId>("overview");
  const [sessions, setSessions] = useState(initial.sessions);
  const [tokens, setTokens] = useState(initial.tokens);
  const [events, setEvents] = useState(initial.events);
  const [name, setName] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [expiresInDays, setExpiresInDays] = useState<number>(TOKEN_POLICY.patDefaultTtlDays);
  const [selectedScopes, setSelectedScopes] = useState<DeveloperScope[]>([
    "profile:read",
    "workspaces:read",
    "comparisons:read",
  ]);
  const [revealedSecret, setRevealedSecret] = useState<{ label: string; value: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const activeCli = sessions.filter((s) => s.clientKind === "cli");
  const activeVsc = sessions.filter((s) => s.clientKind === "vscode");
  const activeTokens = tokens.filter((t) => !t.revokedAt && new Date(t.expiresAt) > new Date());

  async function refreshAll() {
    const [sRes, tRes, eRes] = await Promise.all([
      fetch("/api/developer/sessions"),
      fetch("/api/developer/tokens"),
      fetch("/api/developer/security/activity"),
    ]);
    if (sRes.ok) setSessions(((await sRes.json()) as { sessions: SessionRow[] }).sessions);
    if (tRes.ok) setTokens(((await tRes.json()) as { tokens: TokenRow[] }).tokens);
    if (eRes.ok) setEvents(((await eRes.json()) as { events: EventRow[] }).events);
  }

  async function revokeSessions(payload: { sessionId?: string; clientKind?: "cli" | "vscode" | "all" }, label: string) {
    if (!window.confirm(`Revoke ${label}? Active tools will need to sign in again.`)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/developer/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { revokedCount?: number; error_description?: string };
      if (!res.ok) {
        setError(data.error_description ?? "Could not revoke session(s).");
        return;
      }
      setMessage(`Revoked ${data.revokedCount ?? 0} session(s).`);
      await refreshAll();
    } catch {
      setError("Network error while revoking session(s).");
    } finally {
      setBusy(false);
    }
  }

  async function createToken(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    setRevealedSecret(null);
    try {
      const res = await fetch("/api/developer/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          scopes: selectedScopes,
          workspaceId: workspaceId || null,
          expiresInDays,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { token?: string; metadata?: TokenRow; error_description?: string };
      if (!res.ok || !data.token || !data.metadata) {
        setError(data.error_description ?? "Could not create token.");
        return;
      }
      setRevealedSecret({ label: data.metadata.name, value: data.token });
      setName("");
      setMessage("Personal access token created. Copy it now — it will not be shown again.");
      await refreshAll();
    } catch {
      setError("Network error while creating token.");
    } finally {
      setBusy(false);
    }
  }

  async function rotateToken(tokenId: string, label: string) {
    if (!window.confirm(`Rotate "${label}"? The previous token will stop working immediately.`)) return;
    setBusy(true);
    setError("");
    setRevealedSecret(null);
    try {
      const res = await fetch("/api/developer/tokens", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tokenId }),
      });
      const data = (await res.json().catch(() => ({}))) as { token?: string; metadata?: TokenRow; error_description?: string };
      if (!res.ok || !data.token || !data.metadata) {
        setError(data.error_description ?? "Could not rotate token.");
        return;
      }
      setRevealedSecret({ label: data.metadata.name, value: data.token });
      setMessage("Token rotated. Copy the new token now — it will not be shown again.");
      await refreshAll();
    } catch {
      setError("Network error while rotating token.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeToken(tokenId: string, label: string) {
    if (!window.confirm(`Revoke "${label}"? Automation using this token will immediately lose access.`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/developer/tokens", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tokenId }),
      });
      const data = (await res.json().catch(() => ({}))) as { error_description?: string };
      if (!res.ok) {
        setError(data.error_description ?? "Could not revoke token.");
        return;
      }
      setMessage(`Revoked "${label}".`);
      await refreshAll();
    } catch {
      setError("Network error while revoking token.");
    } finally {
      setBusy(false);
    }
  }

  async function copySecret(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("Clipboard unavailable. Select and copy the token manually.");
    }
  }

  function toggleScope(scope: DeveloperScope) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  }

  return (
    <>
      <header className="da-header">
        <div>
          <div className="da-kicker">
            <Shield size={14} aria-hidden />
            Account security
          </div>
          <h1>Developer Access</h1>
          <p className="da-muted">
            Manage CLI sessions, VS Code connections, and scoped personal access tokens for{" "}
            <strong>{email}</strong>.
          </p>
        </div>
        <div className="da-actions">
          <Link href="/downloads" className="da-btn-secondary">
            Downloads
          </Link>
          <Link href="/account" className="da-btn-secondary">
            Account settings
          </Link>
        </div>
      </header>

      <div className="da-tabs" role="tablist" aria-label="Developer access sections">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {message && (
        <div className="da-banner" role="status" style={{ marginBottom: 16 }}>
          {message}
        </div>
      )}
      {error && (
        <div className="da-error" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      {revealedSecret && (
        <section className="da-card" style={{ marginBottom: 20 }}>
          <h2>Copy your new token: {revealedSecret.label}</h2>
          <p className="da-muted" style={{ margin: "6px 0 12px" }}>
            This secret is shown <strong>only once</strong>. DriftMap stores only its SHA-256 digest.
          </p>
          <div className="da-secret-box">
            <code>{revealedSecret.value}</code>
            <button
              type="button"
              className="da-btn-secondary"
              onClick={() => copySecret(revealedSecret.value)}
            >
              {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </section>
      )}

      {tab === "overview" && (
        <>
          <div className="da-stats">
            <div className="da-stat">
              <span>Active CLI sessions</span>
              <strong>{activeCli.length}</strong>
            </div>
            <div className="da-stat">
              <span>Active VS Code sessions</span>
              <strong>{activeVsc.length}</strong>
            </div>
            <div className="da-stat">
              <span>Active PATs</span>
              <strong>{activeTokens.length}</strong>
            </div>
            <div className="da-stat">
              <span>Workspace CI grants</span>
              <strong>{initial.ciGrantCount}</strong>
            </div>
          </div>
          <section className="da-card">
            <h2>Security posture & recommendations</h2>
            <ul className="da-list" style={{ marginTop: 14 }}>
              <li className="da-row">
                <div>
                  <strong>Short-lived opaque tokens with rotation</strong>
                  <p className="da-muted">
                    CLI and VS Code sessions issue 15-minute access tokens and rotate 30-day refresh tokens.
                    Reusing a spent refresh token automatically revokes the session family.
                  </p>
                </div>
                <span className="da-chip">Active</span>
              </li>
              <li className="da-row">
                <div>
                  <strong>Least-privilege automation credentials</strong>
                  <p className="da-muted">
                    Prefer workspace-restricted personal access tokens with 30-day expiration for GitHub Actions.
                    Never commit tokens to repositories.
                  </p>
                </div>
                <button type="button" className="da-btn-secondary" onClick={() => setTab("tokens")}>
                  Manage tokens
                </button>
              </li>
            </ul>
          </section>
        </>
      )}

      {tab === "apps" && (
        <section className="da-list">
          {(["cli", "vscode"] as const).map((kind) => {
            const list = kind === "cli" ? activeCli : activeVsc;
            const scopes = Array.from(new Set(list.flatMap((s) => s.scopes)));
            return (
              <div className="da-row" key={kind}>
                <div>
                  <strong>{kind === "cli" ? "DriftMap CLI" : "DriftMap for Visual Studio Code"}</strong>
                  <div className="da-row-meta">
                    <span>{list.length} active session(s)</span>
                    {list[0] && <span>Last active {fmt(list[0].lastUsedAt)}</span>}
                  </div>
                  {scopes.length > 0 && (
                    <div className="da-row-meta">
                      {scopes.map((sc) => (
                        <span className="da-chip" key={sc}>
                          {sc}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                {list.length > 0 && (
                  <button
                    type="button"
                    className="da-btn-danger"
                    disabled={busy}
                    onClick={() =>
                      revokeSessions(
                        { clientKind: kind },
                        kind === "cli" ? "all CLI sessions" : "all VS Code sessions",
                      )
                    }
                  >
                    Revoke all
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}

      {tab === "sessions" && (
        <section>
          <div className="da-actions" style={{ marginBottom: 16 }}>
            <button
              type="button"
              className="da-btn-danger"
              disabled={busy || activeCli.length === 0}
              onClick={() => revokeSessions({ clientKind: "cli" }, "all CLI sessions")}
            >
              Revoke all CLI
            </button>
            <button
              type="button"
              className="da-btn-danger"
              disabled={busy || activeVsc.length === 0}
              onClick={() => revokeSessions({ clientKind: "vscode" }, "all VS Code sessions")}
            >
              Revoke all VS Code
            </button>
            <button
              type="button"
              className="da-btn-danger"
              disabled={busy || sessions.length === 0}
              onClick={() => revokeSessions({ clientKind: "all" }, "all developer sessions")}
            >
              Revoke all developer sessions
            </button>
          </div>
          {sessions.length === 0 ? (
            <div className="da-empty">No active CLI or VS Code sessions.</div>
          ) : (
            <div className="da-list">
              {sessions.map((s) => (
                <div className="da-row" key={s.id}>
                  <div>
                    <strong>{s.deviceLabel}</strong>{" "}
                    <span className="da-chip">{s.clientKind}</span>
                    {s.platform && <span className="da-chip" style={{ marginLeft: 6 }}>{s.platform}</span>}
                    <div className="da-row-meta">
                      <span>Created {fmt(s.createdAt)}</span>
                      <span>Last used {fmt(s.lastUsedAt)}</span>
                      <span>Expires {fmt(s.expiresAt)}</span>
                      {s.workspaceName && <span>Workspace: {s.workspaceName}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="da-btn-danger"
                    disabled={busy}
                    onClick={() => revokeSessions({ sessionId: s.id }, s.deviceLabel)}
                  >
                    <Trash2 size={14} aria-hidden />
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "tokens" && (
        <div className="da-list" style={{ gap: 24 }}>
          <form className="da-card" onSubmit={createToken}>
            <h2>Create personal access token</h2>
            <div className="da-meta-grid" style={{ marginTop: 14, background: "transparent", border: 0, padding: 0 }}>
              <div className="da-field">
                <label htmlFor="pat-name">Token name</label>
                <input
                  id="pat-name"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="GitHub Actions — Checkout API"
                />
              </div>
              <div className="da-field">
                <label htmlFor="pat-expiry">Expiration (days)</label>
                <input
                  id="pat-expiry"
                  type="number"
                  min={1}
                  max={TOKEN_POLICY.patMaxTtlDays}
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="da-field">
              <label htmlFor="pat-workspace">Workspace restriction</label>
              <select
                id="pat-workspace"
                value={workspaceId}
                onChange={(e) => setWorkspaceId(e.target.value)}
              >
                <option value="">All accessible workspaces</option>
                {initial.workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name} ({ws.role})
                  </option>
                ))}
              </select>
            </div>
            <div className="da-field">
              <label>Permitted scopes</label>
              <div className="da-scopes-grid">
                {DEVELOPER_SCOPES.map((scope) => (
                  <label className="da-scope-check" key={scope}>
                    <input
                      type="checkbox"
                      checked={selectedScopes.includes(scope)}
                      onChange={() => toggleScope(scope)}
                    />
                    <span>
                      <code>{scope}</code>
                      <span className="da-muted" style={{ display: "block" }}>
                        {SCOPE_DESCRIPTIONS[scope]}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <button
              type="submit"
              className="da-btn-primary"
              disabled={busy || !name.trim() || selectedScopes.length === 0}
            >
              <KeyRound size={15} aria-hidden />
              Generate token
            </button>
          </form>

          {tokens.length === 0 ? (
            <div className="da-empty">No personal access tokens issued yet.</div>
          ) : (
            <div className="da-list">
              {tokens.map((t) => {
                const active = !t.revokedAt && new Date(t.expiresAt) > new Date();
                return (
                  <div className="da-row" key={t.id}>
                    <div>
                      <strong>{t.name}</strong>{" "}
                      <span className="da-chip">{t.tokenPrefix}…</span>{" "}
                      <span className="da-chip">{active ? "Active" : t.revokedAt ? "Revoked" : "Expired"}</span>
                      <div className="da-row-meta">
                        <span>Expires {fmt(t.expiresAt)}</span>
                        <span>Last used {fmt(t.lastUsedAt)}</span>
                        <span>Scope: {t.workspaceName ?? "All workspaces"}</span>
                      </div>
                      <div className="da-row-meta">
                        {t.scopes.map((sc) => (
                          <span className="da-chip" key={sc}>
                            {sc}
                          </span>
                        ))}
                      </div>
                    </div>
                    {active && (
                      <div className="da-actions">
                        <button
                          type="button"
                          className="da-btn-secondary"
                          disabled={busy}
                          onClick={() => rotateToken(t.id, t.name)}
                        >
                          <RefreshCw size={14} aria-hidden />
                          Rotate
                        </button>
                        <button
                          type="button"
                          className="da-btn-danger"
                          disabled={busy}
                          onClick={() => revokeToken(t.id, t.name)}
                        >
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === "automation" && (
        <section className="da-card">
          <h2>GitHub Actions & CI/CD credentials</h2>
          <p className="da-muted" style={{ margin: "8px 0 14px" }}>
            Pass a scoped personal access token via repository secrets. Never print or commit tokens.
            DriftMap also preserves {initial.ciGrantCount} existing workspace-scoped baseline grant(s) issued from the Workbench.
          </p>
          <code className="da-code">{`env:
  DRIFTMAP_TOKEN: \${{ secrets.DRIFTMAP_TOKEN }}
run: |
  npx driftmap-cli whoami
  npx driftmap-cli workspace list`}</code>
          <p className="da-muted" style={{ marginTop: 12 }}>
            Minimum recommended scopes for read-only verification: <code>profile:read</code>,{" "}
            <code>workspaces:read</code>, <code>contracts:read</code>. Restrict the token to the target workspace
            and rotate every 30 days.
          </p>
        </section>
      )}

      {tab === "activity" && (
        <section className="da-card">
          <h2>Recent security activity</h2>
          {events.length === 0 ? (
            <div className="da-empty" style={{ marginTop: 14 }}>
              No developer authentication events recorded yet.
            </div>
          ) : (
            <div className="da-table-wrap" style={{ marginTop: 14 }}>
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Event</th>
                    <th>Client</th>
                    <th>Scopes</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td>{fmt(e.createdAt)}</td>
                      <td>
                        <code>{e.event}</code>
                      </td>
                      <td>{e.clientKind ?? "—"}</td>
                      <td>{e.scopes.length ? e.scopes.join(", ") : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}
