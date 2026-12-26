import * as v from "vscode";
import { indexKeys, inspect, review, limit } from "./check";
import {
  AUTH_PROVIDER_ID,
  DriftMapAuthProvider,
  resolveAuthHost,
  type ConnectionState,
} from "./auth";

const severity = {
  breaking: v.DiagnosticSeverity.Error,
  warning: v.DiagnosticSeverity.Warning,
  safe: v.DiagnosticSeverity.Hint,
  info: v.DiagnosticSeverity.Information,
};

const STATUS_LABELS: Record<ConnectionState, string> = {
  local: "$(shield) DriftMap: Local Mode",
  "signing-in": "$(sync~spin) DriftMap: Signing In",
  connected: "$(check) DriftMap: Connected",
  expired: "$(warning) DriftMap: Session Expired",
  offline: "$(cloud-offline) DriftMap: Offline",
};

function actionItem(label: string, icon: string, command: string, description?: string): v.TreeItem {
  const item = new v.TreeItem(label);
  item.iconPath = new v.ThemeIcon(icon);
  item.description = description;
  item.command = { command, title: label };
  return item;
}

export function activate(ctx: v.ExtensionContext) {
  const d = v.languages.createDiagnosticCollection("DriftMap"),
    events = new v.EventEmitter<void>(),
    accountEvents = new v.EventEmitter<void>();
  let items: v.TreeItem[] = [],
    fixes = "",
    pair: string[] = [];

  const authProvider = new DriftMapAuthProvider(ctx);
  const statusBar = v.window.createStatusBarItem(v.StatusBarAlignment.Left, 100);
  statusBar.command = "driftmap.showAccount";

  const updateStatusBar = (st: ConnectionState) => {
    statusBar.text = STATUS_LABELS[st];
    const rec = authProvider.currentRecord;
    statusBar.tooltip =
      st === "connected" && rec
        ? `${rec.accountLabel}${rec.workspaceName ? " · " + rec.workspaceName : ""} (${rec.planName})`
        : "Click to view DriftMap account or sign in";
    statusBar.show();
    accountEvents.fire();
  };

  const view = v.window.createTreeView("driftmap.findings", {
    treeDataProvider: {
      onDidChangeTreeData: events.event,
      getChildren: () => items,
      getTreeItem: (x) => x,
    },
  });
  view.message = "Choose Compare contract files to begin.";

  const history = () => ctx.workspaceState.get<string[]>("history", []);

  const accountView = v.window.createTreeView("driftmap.account", {
    treeDataProvider: {
      onDidChangeTreeData: accountEvents.event,
      getTreeItem: (x) => x,
      getChildren: () => {
        const rec = authProvider.currentRecord;
        const st = authProvider.connectionState;
        const out: v.TreeItem[] = [];
        if (!rec) {
          const intro = new v.TreeItem("API contract drift checks");
          intro.description = v.workspace.isTrusted ? "Local Mode" : "Untrusted workspace (local only)";
          intro.iconPath = new v.ThemeIcon("shield");
          out.push(
            intro,
            actionItem("Sign in to DriftMap", "sign-in", "driftmap.signIn"),
            actionItem("Continue with local comparison", "diff", "driftmap.compare"),
            actionItem("Documentation", "book", "driftmap.openDocs"),
            actionItem("Privacy & offline details", "lock", "driftmap.openPrivacy"),
          );
        } else {
          const acct = new v.TreeItem(rec.accountLabel);
          acct.description = rec.planName;
          acct.iconPath = new v.ThemeIcon("account");
          const ws = new v.TreeItem(rec.workspaceName ?? "No default workspace");
          ws.description = "Workspace";
          ws.iconPath = new v.ThemeIcon("layers");
          const conn = new v.TreeItem(st === "connected" ? "Connected" : st === "expired" ? "Session expired" : "Offline");
          conn.iconPath = new v.ThemeIcon(st === "connected" ? "pass" : "warning");
          out.push(
            acct,
            ws,
            conn,
            actionItem("Switch workspace", "arrow-swap", "driftmap.switchWorkspace"),
            actionItem("Refresh session", "refresh", "driftmap.refreshSession"),
            actionItem("Manage Developer Access", "key", "driftmap.manageAccess"),
            actionItem("Open Dashboard", "globe", "driftmap.openDashboard"),
            actionItem("Sign out", "sign-out", "driftmap.signOut"),
          );
        }
        const recent = history().slice(0, 3);
        if (recent.length) {
          const heading = new v.TreeItem("Recent local comparisons");
          heading.iconPath = new v.ThemeIcon("history");
          out.push(heading);
          for (const entry of recent) {
            const r = new v.TreeItem(entry);
            r.iconPath = new v.ThemeIcon("circle-small");
            out.push(r);
          }
        }
        return out;
      },
    },
  });

  function clear() {
    d.clear();
    items = [];
    fixes = "";
    pair = [];
    events.fire();
    view.message = "Compare again to refresh diagnostics.";
  }

  let watched = new Set<string>();
  ctx.subscriptions.push(
    d,
    events,
    accountEvents,
    view,
    accountView,
    statusBar,
    authProvider,
    authProvider.onDidChangeState(updateStatusBar),
    v.window.registerUriHandler(authProvider),
    v.authentication.registerAuthenticationProvider(AUTH_PROVIDER_ID, "DriftMap", authProvider, {
      supportsMultipleAccounts: false,
    }),
    v.workspace.onDidChangeTextDocument((e) => {
      if (watched.has(e.document.uri.toString())) clear();
    }),
  );

  void authProvider.restore().then(() => updateStatusBar(authProvider.connectionState));

  const command = (key: string, cb: (...args: unknown[]) => unknown) =>
    ctx.subscriptions.push(
      v.commands.registerCommand("driftmap." + key, async (...args: unknown[]) => {
        try {
          await cb(...args);
        } catch (err) {
          const rawMsg = err instanceof Error ? err.message : "";
          const msg = rawMsg.replace(/\b(dma|dmr|dmc|dmd|dmp)_[A-Za-z0-9_-]{8,}\b/g, "$1_[REDACTED]");
          v.window.showErrorMessage(
            msg ||
              "DriftMap could not compare these files. Check file access, JSON or OpenAPI syntax, and the 2 MiB per-file limit.",
          );
        }
      }),
    );

  const pick = async (title: string) =>
    (
      await v.window.showOpenDialog({
        title,
        canSelectMany: false,
        canSelectFolders: false,
      })
    )?.[0];

  let generation = 0;
  async function run(a: v.Uri, b: v.Uri) {
    const ticket = ++generation;
    clear();
    const docs = await Promise.all(
      [a, b].map(async (uri) => {
        if (uri.scheme !== "file" || (await v.workspace.fs.stat(uri)).size > limit) throw Error();
        return v.workspace.openTextDocument(uri);
      }),
    );
    if (ticket !== generation) return;
    const texts = docs.map((x) => x.getText()),
      indices = texts.map(indexKeys);
    const { summary, items: changes } = inspect(texts[0], texts[1]);
    watched = new Set([a.toString(), b.toString()]);
    pair = texts;
    const label = Object.entries(summary)
      .map(([k, n]) => n + " " + k)
      .join(" · ");
    view.message = label;
    const diagnostics: v.Diagnostic[][] = [[], []];
    for (const change of changes.slice(0, 1000)) {
      const i = change.after === "missing" ? 0 : 1;
      const doc = docs[i],
        pos = doc.positionAt(indices[i](change.pointer));
      const range = new v.Range(pos, doc.lineAt(pos.line).range.end);
      const message = change.explanation + " " + change.fix;
      const diagnostic = new v.Diagnostic(range, message, severity[change.severity]);
      diagnostic.source = "DriftMap";
      diagnostic.code = change.rule;
      diagnostics[i].push(diagnostic);
      const item = new v.TreeItem(change.pointer || "/");
      item.description = change.severity;
      item.tooltip = message;
      item.iconPath = new v.ThemeIcon(["error", "warning", "info", "check"][severity[change.severity]]);
      item.command = {
        command: "vscode.open",
        title: "Show change",
        arguments: [doc.uri, { selection: range }],
      };
      items.push(item);
    }
    if (changes.length > 1000) view.message += " · showing first 1,000";
    fixes = changes.map((c) => c.pointer + " — " + c.fix).join("\n");
    docs.forEach((doc, i) => d.set(doc.uri, diagnostics[i]));
    events.fire();
    await ctx.workspaceState.update(
      "history",
      [new Date().toISOString() + " " + label, ...history()].slice(0, 30),
    );
    accountEvents.fire();
    await v.commands.executeCommand("driftmap.findings.focus");
  }

  // Preserved local commands
  command("compare", async (left, right) => {
    if (left instanceof v.Uri && right instanceof v.Uri) return run(left, right);
    const a = await pick("Choose baseline");
    if (a) {
      const b = await pick("Choose candidate");
      if (b) await run(a, b);
    }
  });
  command("save", async () => {
    const a = v.window.activeTextEditor?.document.uri;
    if (a?.scheme !== "file") return v.window.showInformationMessage("Open a saved local file first.");
    await ctx.workspaceState.update("baseline", a.toString());
    void v.window.showInformationMessage("Baseline file selected. Comparisons use its current contents.");
  });
  command("against", async () => {
    const a = ctx.workspaceState.get<string>("baseline"),
      b = v.window.activeTextEditor?.document.uri;
    if (!a || !b) return v.window.showInformationMessage("Save a baseline and open the candidate.");
    return run(v.Uri.parse(a), b);
  });
  command("history", () => v.window.showQuickPick(history(), { placeHolder: "Recent local comparisons" }));
  command("copy", () =>
    fixes ? v.env.clipboard.writeText(fixes) : v.window.showInformationMessage("No recommendations to copy."),
  );
  command("open", async () => {
    if (!pair.length) return v.window.showInformationMessage("Compare two files first.");
    const url = review(pair[0], pair[1]);
    if (!url) return v.window.showWarningMessage("Too large for a review link. Import the files manually.");
    if (
      await v.window.showWarningMessage(
        "Both documents will be readable by driftmap.in and stored in browser history. Never include secrets.",
        { modal: true },
        "Open review",
      )
    )
      await v.env.openExternal(v.Uri.parse(url));
  });
  command("viewReport", async () => {
    if (!items.length) return v.window.showInformationMessage("Compare two files first to view findings.");
    await v.commands.executeCommand("driftmap.findings.focus");
  });

  // Phase 5.16 developer authentication commands
  command("signIn", async () => {
    const session = await authProvider.createSession([]);
    void v.window.showInformationMessage(`Signed in to DriftMap as ${session.account.label}.`);
  });
  command("signOut", async () => {
    const remote = await authProvider.removeSession();
    void v.window.showInformationMessage(
      remote
        ? "Signed out of DriftMap and revoked the remote session."
        : "Removed local DriftMap credentials. Revoke remote sessions in Developer Access if needed.",
    );
  });
  command("showAccount", async () => {
    const rec = authProvider.currentRecord;
    if (!rec) {
      const choice = await v.window.showInformationMessage(
        "DriftMap is in Local Mode. Local comparisons work offline without signing in.",
        "Sign In",
        "Manage Access",
      );
      if (choice === "Sign In") await v.commands.executeCommand("driftmap.signIn");
      if (choice === "Manage Access") await v.commands.executeCommand("driftmap.manageAccess");
      return;
    }
    void v.window.showInformationMessage(
      `Account: ${rec.accountLabel} · Workspace: ${rec.workspaceName ?? "None"} · Plan: ${rec.planName} · State: ${authProvider.connectionState}`,
    );
  });
  command("switchWorkspace", async () => {
    const { workspaces, currentId } = await authProvider.listWorkspaces();
    if (!workspaces.length) return v.window.showInformationMessage("No cloud workspaces available.");
    const picked = await v.window.showQuickPick(
      workspaces.map((ws) => ({
        label: ws.name,
        description: `${ws.role}${ws.id === currentId ? " (active)" : ""}`,
        ws,
      })),
      { placeHolder: "Select active DriftMap workspace" },
    );
    if (!picked) return;
    await authProvider.switchWorkspace(picked.ws);
    void v.window.showInformationMessage(`Active DriftMap workspace set to ${picked.ws.name}.`);
  });
  command("refreshSession", async () => {
    const next = await authProvider.refreshIfNeeded(true);
    void v.window.showInformationMessage(
      next
        ? `DriftMap session refreshed (${authProvider.connectionState}).`
        : "Session expired or revoked. Sign in again.",
    );
  });
  command("manageAccess", () => v.env.openExternal(v.Uri.parse(`${resolveAuthHost()}/settings/developer-access`)));
  command("openDashboard", () => v.env.openExternal(v.Uri.parse(`${resolveAuthHost()}/workbench`)));
  command("openDocs", () => v.env.openExternal(v.Uri.parse(`${resolveAuthHost()}/docs`)));
  command("openPrivacy", () => v.env.openExternal(v.Uri.parse(`${resolveAuthHost()}/privacy`)));
}
