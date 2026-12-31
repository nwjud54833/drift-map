# DriftMap for VS Code

Compare two versions of an API response or OpenAPI document before a client breaks. DriftMap runs the comparison in the extension host. You can work offline without an account.

![Order API responses side by side with a removed currency, a type change and a null tracking ID in Problems](https://driftmap.in/downloads/problems.png)

## Compare your first change

1. Open the Command Palette with **Ctrl+Shift+P** or **Cmd+Shift+P**.
2. Run **DriftMap: Compare API Contracts**. Choose the baseline file first and the candidate second.
3. Open **Explorer → DriftMap** or **View → Problems**. Select a finding to jump to the field. Removed keys point back to the baseline.
4. Run **DriftMap: Copy migration recommendations** to share suggested fixes with your team.

Try changing `"total": 12900` to `"total": {"amount": 12900}`. An existing client expecting a number now receives an object. DriftMap marks the type change as breaking even though the amount is unchanged.

## Review the next revision

**Save active file as baseline** remembers a reference to the file. **Compare active file with baseline** reads its current contents. Save edits and rerun the comparison to refresh diagnostics. **Show comparison history** retains counts and timestamps for the last 30 comparisons.

![DriftMap commands in the VS Code Command Palette](https://driftmap.in/downloads/commands.png)

## Limits and privacy

- Requires VS Code 1.90 or newer. Use local files up to 2 MiB each. Supported inputs include JSON samples and supported OpenAPI 3.0 and 3.1 documents in YAML or JSON.
- Diagnostics show up to 1,000 findings. Locations are hints. Repeated keys may point to the first match and synthetic paths may point to the start of the document.
- **Open comparison in Workbench** requires confirmation and web sign-in. For small comparisons the link contains recoverable input documents in its URL fragment. Browser history may retain the link. Never use this with secrets.
- In a trusted workspace use **Sign In**, **Switch Workspace**, **Refresh Session** and **Sign Out** for account access. The extension stores credentials in VS Code SecretStorage. If disconnected during logout, revoke the session from [Developer Access](https://driftmap.in/settings/developer-access).

[Install from VSIX](https://driftmap.in/downloads/vscode) · [Documentation](https://driftmap.in/docs) · [Report a problem](https://github.com/nwjud54833/drift-map/issues) · [Privacy](https://driftmap.in/privacy)

MIT licensed. See LICENSE and the included third-party notices.
