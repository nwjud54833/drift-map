import * as v from "vscode";
import { indexKeys, inspect, review, limit } from "./check";
const severity = {
  breaking: v.DiagnosticSeverity.Error,
  warning: v.DiagnosticSeverity.Warning,
  safe: v.DiagnosticSeverity.Hint,
  info: v.DiagnosticSeverity.Information,
};
export function activate(ctx: v.ExtensionContext) {
  const d = v.languages.createDiagnosticCollection("DriftMap"),
    events = new v.EventEmitter<void>();
  let items: v.TreeItem[] = [],
    fixes = "",
    pair: string[] = [];
  const view = v.window.createTreeView("driftmap.findings", {
    treeDataProvider: {
      onDidChangeTreeData: events.event,
      getChildren: () => items,
      getTreeItem: (x) => x,
    },
  });
  view.message = "Choose Compare contract files to begin.";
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
    view,
    v.workspace.onDidChangeTextDocument((e) => {
      if (watched.has(e.document.uri.toString())) clear();
    }),
  );
  const command = (key: string, cb: (...args: unknown[]) => unknown) =>
    ctx.subscriptions.push(
      v.commands.registerCommand(
        "driftmap." + key,
        async (...args: unknown[]) => {
          try {
            await cb(...args);
          } catch {
            v.window.showErrorMessage(
              "DriftMap could not compare these files. Check file access, JSON or OpenAPI syntax, and the 2 MiB per-file limit.",
            );
          }
        },
      ),
    );
  const pick = async (title: string) =>
    (
      await v.window.showOpenDialog({
        title,
        canSelectMany: false,
        canSelectFolders: false,
      })
    )?.[0];
  const history = () => ctx.workspaceState.get<string[]>("history", []);
  let generation = 0;
  async function run(a: v.Uri, b: v.Uri) {
    const ticket = ++generation;
    clear();
    const docs = await Promise.all(
      [a, b].map(async (uri) => {
        if (
          uri.scheme !== "file" ||
          (await v.workspace.fs.stat(uri)).size > limit
        )
          throw Error();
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
      const diagnostic = new v.Diagnostic(
        range,
        message,
        severity[change.severity],
      );
      diagnostic.source = "DriftMap";
      diagnostic.code = change.rule;
      diagnostics[i].push(diagnostic);
      const item = new v.TreeItem(change.pointer || "/");
      item.description = change.severity;
      item.tooltip = message;
      item.iconPath = new v.ThemeIcon(
        ["error", "warning", "info", "check"][severity[change.severity]],
      );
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
    await v.commands.executeCommand("driftmap.findings.focus");
  }
  command("compare", async (left, right) => {
    if (left instanceof v.Uri && right instanceof v.Uri)
      return run(left, right);
    const a = await pick("Choose baseline");
    if (a) {
      const b = await pick("Choose candidate");
      if (b) await run(a, b);
    }
  });
  command("save", async () => {
    const a = v.window.activeTextEditor?.document.uri;
    if (a?.scheme !== "file")
      return v.window.showInformationMessage("Open a saved local file first.");
    await ctx.workspaceState.update("baseline", a.toString());
    void v.window.showInformationMessage(
      "Baseline file selected. Comparisons use its current contents.",
    );
  });
  command("against", async () => {
    const a = ctx.workspaceState.get<string>("baseline"),
      b = v.window.activeTextEditor?.document.uri;
    if (!a || !b)
      return v.window.showInformationMessage(
        "Save a baseline and open the candidate.",
      );
    return run(v.Uri.parse(a), b);
  });
  command("history", () =>
    v.window.showQuickPick(history(), {
      placeHolder: "Recent local comparisons",
    }),
  );
  command("copy", () =>
    fixes
      ? v.env.clipboard.writeText(fixes)
      : v.window.showInformationMessage("No recommendations to copy."),
  );
  command("open", async () => {
    if (!pair.length)
      return v.window.showInformationMessage("Compare two files first.");
    const url = review(pair[0], pair[1]);
    if (!url)
      return v.window.showWarningMessage(
        "Too large for a review link. Import the files manually.",
      );
    if (
      await v.window.showWarningMessage(
        "Both documents will be readable by driftmap.in and stored in browser history. Never include secrets.",
        { modal: true },
        "Open review",
      )
    )
      await v.env.openExternal(v.Uri.parse(url));
  });
}
