# Developer Authentication & Access Guide

DriftMap connects the **CLI (`driftmap-cli` `0.1.3`)**, **VS Code extension (`driftmap.driftmap` `0.2.0`)**, and **CI/CD pipelines** to your existing DriftMap account (Google or GitHub OAuth). No separate developer accounts or passwords exist.

Local comparisons (`diff`, `compare`, inline editor diagnostics, and local reports) always work **offline without signing in**.

---

## 1. CLI Authentication

```bash
# Interactive browser login (PKCE S256 + loopback 127.0.0.1 ephemeral port)
driftmap login

# Headless login (SSH, containers, WSL, servers without a browser)
driftmap login --device

# Inspect identity, active workspace, plan, and credential source
driftmap whoami
driftmap auth status

# List active developer sessions
driftmap auth sessions

# Workspace management
driftmap workspace list
driftmap workspace current
driftmap workspace switch "Engineering"

# Revoke remote session and remove local keyring credential
driftmap logout
driftmap auth revoke
```

**Credential storage:** Windows Credential Manager (`advapi32`), macOS Keychain (`security -i` via stdin), or Linux Secret Service (`secret-tool` via stdin). DriftMap **never** writes tokens to dotfiles, `.driftmaprc`, git repositories, or plaintext fallback files. On systems without a keyring, set `DRIFTMAP_TOKEN` in your environment.

**Offline logout:** If DriftMap cannot reach the server during `driftmap logout`, local credentials are removed immediately and the CLI instructs you to revoke the session at `/settings/developer-access`.

---

## 2. VS Code Extension Authentication

Commands added in `0.2.0` (all 6 original commands preserved):

- `DriftMap: Sign In` (official `vscode.AuthenticationProvider` + external browser + PKCE S256 + `vscode://driftmap.driftmap/auth-callback`)
- `DriftMap: Sign Out`
- `DriftMap: Show Account`
- `DriftMap: Switch Workspace`
- `DriftMap: Manage Developer Access`
- `DriftMap: Refresh Session`
- `DriftMap: Open Dashboard`
- `DriftMap: Compare API Contracts`
- `DriftMap: View Compatibility Report`

**Storage & privacy:** Credentials live strictly in VS Code `SecretStorage` — never in `settings.json`, `globalState`, `workspaceState`, or logs. Cloud operations require **Workspace Trust** (`capabilities.untrustedWorkspaces.supported = "limited"`); untrusted workspaces stay local-only.

**Supported platforms & remote hosts:** Desktop Windows, macOS, and Linux are fully supported. Remote SSH, WSL, and dev containers use VS Code's official `env.openExternal` + URI handler forwarding; environments that cannot forward `vscode://` URIs should use the CLI device flow (`driftmap login --device`) or a scoped `DRIFTMAP_TOKEN`.

---

## 3. Personal Access Tokens & GitHub Actions

Create scoped, expiring personal access tokens at `/settings/developer-access`:

- Default expiration: **30 days** (maximum **365 days**).
- Optional workspace restriction locks the token to one workspace.
- Token plaintext (`dmp_...`) is shown **only once** at creation; only its SHA-256 digest is stored on the server.
- Supports atomic one-click **rotation** and immediate **revocation**.

```yaml
env:
  DRIFTMAP_TOKEN: ${{ secrets.DRIFTMAP_TOKEN }}
steps:
  - run: npx driftmap-cli whoami
  - run: npx driftmap-cli workspace list
```

Minimum recommended scopes for read-only CI checks: `profile:read`, `workspaces:read`, `contracts:read`.

---

## 4. Token Lifetimes & Security Architecture

- Access tokens (`dma_...`): **15 minutes**
- Refresh sessions (`dmr_...`): **30 days**, rotated atomically on every refresh; **reusing a spent refresh token revokes the entire token family**
- Authorization codes (`dmc_...`): **60 seconds**, single-use, mandatory PKCE `S256`
- Device codes (`dmd_...`): **10 minutes**, 5-second minimum polling floor
- `Cache-Control: private, no-store` and `Referrer-Policy: no-referrer` on all auth responses; tokens rejected in query strings
- Effective permissions are always re-evaluated against current workspace membership, account suspension status, token scopes, and subscription entitlements on every request

---

## 5. Troubleshooting

- **`No OS keyring available` on Linux:** Install/unlock `libsecret` (`secret-tool`) or pass `DRIFTMAP_TOKEN` via environment.
- **Session expired or revoked:** Run `driftmap login` (or `DriftMap: Sign In` in VS Code). Check `/settings/developer-access` Security Activity for `refresh.reuse_detected` or `session.revoked`.
- **Untrusted workspace warning in VS Code:** Local comparisons continue normally. Trust the workspace only if you trust its contents before connecting to DriftMap cloud.
- **Publication status:** Neither `driftmap-cli@0.1.3` (npm registry currently hosts `0.1.1`) nor `driftmap.driftmap@0.2.0` (VS Code Marketplace) has been published externally. Install reviewed artifacts from `/downloads` after verifying `SHA256SUMS.txt`.
