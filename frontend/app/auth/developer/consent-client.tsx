"use client";

import { useState } from "react";
import { ShieldCheck, Terminal, CodeXml, AlertTriangle } from "lucide-react";
import { SCOPE_DESCRIPTIONS, type DeveloperScope } from "@/lib/developer/identity-constants";

type WorkspaceOption = { id: string; name: string; role: string };

type PkceProps = {
  mode: "pkce";
  email: string;
  clientKind: "cli" | "vscode";
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  scopes: DeveloperScope[];
  deviceLabel: string;
  platform?: string;
  workspaces: WorkspaceOption[];
};

type DeviceProps = {
  mode: "device";
  email: string;
  initialUserCode: string;
  workspaces: WorkspaceOption[];
};

export function ConsentClient(props: PkceProps | DeviceProps) {
  const [workspaceId, setWorkspaceId] = useState<string>(props.workspaces[0]?.id ?? "");
  const [userCode, setUserCode] = useState(props.mode === "device" ? props.initialUserCode : "");
  const [deviceInfo, setDeviceInfo] = useState<{
    clientKind: string;
    clientName: string;
    scopes: string[];
    deviceLabel: string | null;
    platform: string | null;
    userCode: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function lookupDevice() {
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/developer/auth/authorize?user_code=${encodeURIComponent(userCode)}`);
      const data = (await res.json()) as {
        request?: typeof deviceInfo;
        error_description?: string;
      };
      if (!res.ok || !data.request) {
        setError(data.error_description ?? "Verification code not found or expired.");
        setDeviceInfo(null);
        return;
      }
      setDeviceInfo(data.request);
    } catch {
      setError("Network error while verifying the code.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: "approve" | "deny") {
    setError("");
    setBusy(true);
    try {
      const payload =
        props.mode === "device"
          ? {
              mode: "device",
              decision,
              userCode: deviceInfo?.userCode ?? userCode,
              workspaceId: workspaceId || null,
            }
          : {
              mode: "pkce",
              decision,
              clientKind: props.clientKind,
              redirectUri: props.redirectUri,
              codeChallenge: props.codeChallenge,
              codeChallengeMethod: "S256",
              state: props.state,
              scopes: props.scopes,
              workspaceId: workspaceId || null,
              deviceLabel: props.deviceLabel,
              platform: props.platform,
            };
      const res = await fetch("/api/developer/auth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { redirectTo?: string; status?: string; error_description?: string };
      if (!res.ok) {
        setError(data.error_description ?? "Could not complete authorization.");
        return;
      }
      if (props.mode === "pkce" && data.redirectTo) {
        if (!data.redirectTo.startsWith(props.redirectUri + "?")) {
          setError("Server returned an unexpected redirect destination.");
          return;
        }
        setDone(
          decision === "approve"
            ? "Authorization granted. Returning to your application..."
            : "Authorization denied. Returning to your application...",
        );
        window.location.assign(data.redirectTo);
      } else {
        setDone(
          decision === "approve"
            ? "Device authorized. You can return to your terminal and close this tab."
            : "Device authorization denied. You can close this tab.",
        );
      }
    } catch {
      setError("Network error while completing authorization.");
    } finally {
      setBusy(false);
    }
  }

  const isPkce = props.mode === "pkce";
  const clientKind = isPkce ? props.clientKind : deviceInfo?.clientKind;
  const Icon = clientKind === "vscode" ? CodeXml : Terminal;
  const scopes = isPkce ? props.scopes : ((deviceInfo?.scopes ?? []) as DeveloperScope[]);

  return (
    <section className="da-card">
      <div className="da-kicker">
        <ShieldCheck size={14} aria-hidden />
        Developer authorization
      </div>
      <div className="da-consent-head">
        <span className="da-icon">
          <Icon size={22} aria-hidden />
        </span>
        <div>
          <h1>{isPkce ? `Authorize ${props.clientName}` : "Authorize a device"}</h1>
          <p className="da-muted">Signed in as <strong>{props.email}</strong></p>
        </div>
      </div>

      {!isPkce && !deviceInfo && !done && (
        <div className="da-field">
          <label htmlFor="device-user-code">Enter the code shown in your terminal</label>
          <input
            id="device-user-code"
            value={userCode}
            onChange={(e) => setUserCode(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX"
            autoComplete="off"
            spellCheck={false}
            maxLength={12}
          />
          <button
            type="button"
            className="da-btn-primary"
            disabled={busy || userCode.trim().length < 8}
            onClick={lookupDevice}
          >
            {busy ? "Checking..." : "Continue"}
          </button>
        </div>
      )}

      {done && (
        <div className="da-banner" role="status">
          {done}
        </div>
      )}

      {!done && (isPkce || deviceInfo) && (
        <>
          <div className="da-warning">
            <AlertTriangle size={16} aria-hidden />
            <span>
              Only approve if you initiated this sign-in on your own machine or trusted environment.
              Local contract comparisons remain available offline without signing in.
            </span>
          </div>

          <div className="da-meta-grid">
            <div>
              <span>Application</span>
              <strong>{isPkce ? props.clientName : deviceInfo?.clientName}</strong>
            </div>
            <div>
              <span>Device</span>
              <strong>{isPkce ? props.deviceLabel : (deviceInfo?.deviceLabel ?? deviceInfo?.clientName)}</strong>
            </div>
          </div>

          <div className="da-scope-box">
            <h2>Requested permissions</h2>
            <ul>
              {scopes.map((scope) => (
                <li key={scope}>
                  <code>{scope}</code>
                  <span>{SCOPE_DESCRIPTIONS[scope] ?? scope}</span>
                </li>
              ))}
            </ul>
          </div>

          {props.workspaces.length > 0 && (
            <div className="da-field">
              <label htmlFor="default-workspace">Default workspace</label>
              <select
                id="default-workspace"
                value={workspaceId}
                onChange={(e) => setWorkspaceId(e.target.value)}
              >
                {props.workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name} ({ws.role})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="da-actions">
            <button type="button" className="da-btn-primary" disabled={busy} onClick={() => decide("approve")}>
              {busy ? "Working..." : "Authorize"}
            </button>
            <button type="button" className="da-btn-secondary" disabled={busy} onClick={() => decide("deny")}>
              Deny
            </button>
          </div>
        </>
      )}

      {error && (
        <p className="da-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
