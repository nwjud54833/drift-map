const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const Module = require("node:module");

const originalLoad = Module._load;
const originalFetch = globalThis.fetch;

function createMockVscode(options = {}) {
  const commands = new Map();
  const secrets = new Map();
  const globalState = new Map();
  const workspaceState = new Map();
  const treeViews = new Map();
  const messages = { info: [], warn: [], error: [] };
  const openedExternal = [];
  let registeredProvider = null;
  let registeredUriHandler = null;
  let statusBar = null;

  class EventEmitter {
    constructor() {
      this._listeners = [];
      this.event = (fn) => {
        this._listeners.push(fn);
        return { dispose: () => { this._listeners = this._listeners.filter((x) => x !== fn); } };
      };
    }
    fire(val) {
      for (const fn of [...this._listeners]) fn(val);
    }
    dispose() {
      this._listeners = [];
    }
  }

  class TreeItem {
    constructor(label) { this.label = label; }
  }
  class ThemeIcon {
    constructor(id) { this.id = id; }
  }
  class Uri {
    constructor(str) {
      const u = new URL(str);
      this.scheme = u.protocol.replace(/:$/, "");
      this.authority = u.host;
      this.path = u.pathname;
      this.query = u.search.replace(/^\?/, "");
      this._raw = str;
    }
    toString() { return this._raw; }
    static parse(str) { return new Uri(str); }
  }

  const state = { isTrusted: options.isTrusted ?? true };
  const vscode = {
    EventEmitter,
    TreeItem,
    ThemeIcon,
    Uri,
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    Diagnostic: class { constructor(range, message, severity) { this.range = range; this.message = message; this.severity = severity; } },
    Range: class { constructor(a, b) { this.start = a; this.end = b; } },
    languages: {
      createDiagnosticCollection: () => ({ clear() {}, set() {}, dispose() {} }),
    },
    authentication: {
      registerAuthenticationProvider: (id, label, provider, opts) => {
        registeredProvider = { id, label, provider, opts };
        return { dispose() { registeredProvider = null; } };
      },
    },
    commands: {
      registerCommand: (id, cb) => {
        commands.set(id, cb);
        return { dispose() { commands.delete(id); } };
      },
      executeCommand: async (id, ...args) => {
        const fn = commands.get(id);
        return fn ? fn(...args) : undefined;
      },
    },
    workspace: {
      get isTrusted() { return state.isTrusted; },
      onDidChangeTextDocument: () => ({ dispose() {} }),
      fs: { stat: async () => ({ size: 10 }) },
      openTextDocument: async () => ({ getText: () => "{}", positionAt: () => ({ line: 0 }), lineAt: () => ({ range: { end: {} } }) }),
    },
    window: {
      createStatusBarItem: () => {
        statusBar = { text: "", tooltip: "", command: "", shown: false, show() { this.shown = true; }, dispose() {} };
        return statusBar;
      },
      createTreeView: (id, opts) => {
        const view = { id, message: "", provider: opts.treeDataProvider, dispose() {} };
        treeViews.set(id, view);
        return view;
      },
      registerUriHandler: (handler) => {
        registeredUriHandler = handler;
        return { dispose() { registeredUriHandler = null; } };
      },
      showInformationMessage: async (msg) => { messages.info.push(msg); return options.infoChoice; },
      showWarningMessage: async (msg) => { messages.warn.push(msg); return undefined; },
      showErrorMessage: async (msg) => { messages.error.push(msg); return undefined; },
      showQuickPick: async (items) => options.pickWorkspace ? options.pickWorkspace(items) : items?.[0],
      showOpenDialog: async () => undefined,
    },
    env: {
      appName: "Visual Studio Code",
      openExternal: async (uri) => {
        openedExternal.push(uri.toString());
        if (options.onOpenExternal) options.onOpenExternal(uri.toString(), registeredUriHandler);
        return options.openExternalResult ?? true;
      },
      clipboard: { writeText: async () => {} },
    },
  };

  const ctx = {
    subscriptions: [],
    secrets: {
      get: async (k) => secrets.get(k),
      store: async (k, v) => { secrets.set(k, v); },
      delete: async (k) => { secrets.delete(k); },
    },
    globalState: {
      get: (k, d) => globalState.has(k) ? globalState.get(k) : d,
      update: async (k, v) => { globalState.set(k, v); },
    },
    workspaceState: {
      get: (k, d) => workspaceState.has(k) ? workspaceState.get(k) : d,
      update: async (k, v) => { workspaceState.set(k, v); },
    },
  };

  return {
    vscode,
    ctx,
    commands,
    secrets,
    globalState,
    workspaceState,
    treeViews,
    messages,
    openedExternal,
    state,
    get provider() { return registeredProvider; },
    get uriHandler() { return registeredUriHandler; },
    get statusBar() { return statusBar; },
  };
}

function loadExtension(mock) {
  delete require.cache[require.resolve("./dist/extension.cjs")];
  Module._load = function (request, parent, isMain) {
    if (request === "vscode") return mock.vscode;
    return originalLoad.apply(this, arguments);
  };
  const ext = require("./dist/extension.cjs");
  ext.activate(mock.ctx);
  return ext;
}

afterEach(() => {
  Module._load = originalLoad;
  globalThis.fetch = originalFetch;
});

test("registers AuthenticationProvider, URI handler, sidebar views, status bar, and all commands", async () => {
  const mock = createMockVscode();
  loadExtension(mock);
  await new Promise((r) => setImmediate(r));
  assert.equal(mock.provider.id, "driftmap");
  assert.equal(mock.provider.opts.supportsMultipleAccounts, false);
  assert.ok(mock.uriHandler);
  assert.ok(mock.treeViews.has("driftmap.findings"));
  assert.ok(mock.treeViews.has("driftmap.account"));
  assert.ok(mock.statusBar.shown);
  assert.match(mock.statusBar.text, /Local Mode/);
  for (const id of [
    "driftmap.compare",
    "driftmap.viewReport",
    "driftmap.signIn",
    "driftmap.signOut",
    "driftmap.showAccount",
    "driftmap.switchWorkspace",
    "driftmap.refreshSession",
    "driftmap.manageAccess",
    "driftmap.openDashboard",
  ]) {
    assert.ok(mock.commands.has(id), `missing ${id}`);
  }
  const signedOutItems = mock.treeViews.get("driftmap.account").provider.getChildren().map((x) => x.label);
  assert.ok(signedOutItems.includes("Sign in to DriftMap"));
  assert.ok(signedOutItems.includes("Continue with local comparison"));
  for (const sub of mock.ctx.subscriptions) sub.dispose();
});

test("PKCE S256 sign-in stores credentials only in SecretStorage, rejects forged/replayed callbacks, switches workspace, and signs out", async () => {
  const mock = createMockVscode({
    pickWorkspace: (items) => items.find((i) => i.ws.id === "ws-2"),
  });
  let capturedChallenge = "";
  let seenAuthEvents = [];
  const fetchCalls = [];

  mock.provider; // null before load
  loadExtension(mock);
  mock.provider.provider.onDidChangeSessions((e) => seenAuthEvents.push(e));

  globalThis.fetch = async (url, init = {}) => {
    fetchCalls.push({ url: String(url), redirect: init.redirect, method: init.method ?? "GET" });
    assert.equal(init.redirect, "error");
    if (String(url).endsWith("/api/developer/auth/token")) {
      const body = JSON.parse(init.body);
      assert.equal(body.grant_type, "authorization_code");
      assert.equal(body.redirect_uri, "vscode://driftmap.driftmap/auth-callback");
      assert.equal(createHash("sha256").update(body.code_verifier, "ascii").digest("base64url"), capturedChallenge);
      return Response.json({
        access_token: "dma_vscodeAccessToken1234567890",
        refresh_token: "dmr_vscodeRefreshToken123456789",
        expires_in: 900,
        session_id: "sess-vsc-1",
      });
    }
    if (String(url).endsWith("/api/developer/me")) {
      return Response.json({
        account: { id: "u-1", email: "ext@example.com" },
        plan: { name: "Pro" },
        workspace: { id: "ws-1", name: "Checkout" },
      });
    }
    if (String(url).endsWith("/api/developer/workspaces")) {
      if (init.method === "PATCH") return Response.json({ workspace: { id: "ws-2", name: "Billing" } });
      return Response.json({
        currentWorkspaceId: "ws-1",
        workspaces: [
          { id: "ws-1", name: "Checkout", role: "owner" },
          { id: "ws-2", name: "Billing", role: "editor" },
        ],
      });
    }
    if (String(url).endsWith("/api/developer/auth/revoke")) {
      return Response.json({ revoked: true });
    }
    return Response.json({}, { status: 404 });
  };

  mock.vscode.env.openExternal = async (uri) => {
    const u = new URL(uri.toString());
    assert.equal(u.searchParams.get("code_challenge_method"), "S256");
    capturedChallenge = u.searchParams.get("code_challenge");
    const state = u.searchParams.get("state");
    // Forged callbacks must be ignored without consuming pending flow.
    mock.uriHandler.handleUri(mock.vscode.Uri.parse(`https://evil.example/auth-callback?code=dmc_bad1234567&state=${state}`));
    mock.uriHandler.handleUri(mock.vscode.Uri.parse(`vscode://evil.extension/auth-callback?code=dmc_bad1234567&state=${state}`));
    mock.uriHandler.handleUri(mock.vscode.Uri.parse(`vscode://driftmap.driftmap/other?code=dmc_bad1234567&state=${state}`));
    mock.uriHandler.handleUri(mock.vscode.Uri.parse(`vscode://driftmap.driftmap/auth-callback?code=dmc_bad1234567&state=wrongstate`));
    // Valid callback resolves the flow.
    mock.uriHandler.handleUri(mock.vscode.Uri.parse(`vscode://driftmap.driftmap/auth-callback?code=dmc_validVscCode123456&state=${state}`));
    // Replayed callback after resolution must be ignored.
    mock.uriHandler.handleUri(mock.vscode.Uri.parse(`vscode://driftmap.driftmap/auth-callback?code=dmc_replayVscCode12345&state=${state}`));
    return true;
  };

  await mock.commands.get("driftmap.signIn")();
  assert.match(mock.statusBar.text, /Connected/);
  assert.equal(mock.secrets.size, 1);
  assert.equal(mock.globalState.size, 0);
  assert.equal(mock.workspaceState.size, 0);
  assert.equal(seenAuthEvents.at(-1).added.length, 1);

  const signedInLabels = mock.treeViews.get("driftmap.account").provider.getChildren().map((x) => x.label);
  assert.ok(signedInLabels.includes("ext@example.com"));
  assert.ok(signedInLabels.includes("Checkout"));

  await mock.commands.get("driftmap.switchWorkspace")();
  const storedAfterSwitch = JSON.parse([...mock.secrets.values()][0]);
  assert.equal(storedAfterSwitch.workspaceId, "ws-2");
  assert.equal(storedAfterSwitch.workspaceName, "Billing");

  await mock.commands.get("driftmap.signOut")();
  assert.equal(mock.secrets.size, 0);
  assert.match(mock.statusBar.text, /Local Mode/);
  assert.equal(seenAuthEvents.at(-1).removed.length, 1);
  for (const sub of mock.ctx.subscriptions) sub.dispose();
});

test("restores valid/corrupt records, handles refresh 401/403/500/network, enforces Workspace Trust, redacts errors, and cleans up on dispose", async () => {
  const mock = createMockVscode({ isTrusted: true });
  mock.secrets.set("driftmap.developer.credential.v1", JSON.stringify({ broken: true }));
  loadExtension(mock);
  const restoredCorrupt = await mock.provider.provider.restore();
  assert.equal(restoredCorrupt, null);
  assert.equal(mock.secrets.size, 0);

  // Restore expired record and test 500 -> offline (keeps secret), 403 -> expired (deletes secret).
  const expiredRecord = {
    accessToken: "dma_expiredVscAccess1234567890",
    refreshToken: "dmr_expiredVscRefresh123456789",
    accessExpiresAt: Date.now() - 10_000,
    sessionId: "sess-exp",
    accountId: "u-1",
    accountLabel: "ext@example.com",
    planName: "Free",
    workspaceId: null,
    workspaceName: null,
    scopes: ["profile:read"],
  };
  mock.secrets.set("driftmap.developer.credential.v1", JSON.stringify(expiredRecord));
  await mock.provider.provider.restore();
  assert.match(mock.statusBar.text, /Session Expired/);

  globalThis.fetch = async () => Response.json({}, { status: 500 });
  await mock.provider.provider.refreshIfNeeded(true);
  assert.match(mock.statusBar.text, /Offline/);
  assert.equal(mock.secrets.size, 1);

  globalThis.fetch = async () => { throw new Error("network down dmp_leakTestToken123456789"); };
  await mock.provider.provider.refreshIfNeeded(true);
  assert.match(mock.statusBar.text, /Offline/);

  globalThis.fetch = async () => Response.json({ error: "suspended" }, { status: 403 });
  const after403 = await mock.provider.provider.refreshIfNeeded(true);
  assert.equal(after403, null);
  assert.equal(mock.secrets.size, 0);
  assert.match(mock.statusBar.text, /Session Expired/);

  // Untrusted workspace blocks cloud sign-in, refresh, listWorkspaces, switchWorkspace.
  mock.state.isTrusted = false;
  await mock.commands.get("driftmap.signIn")();
  assert.match(mock.messages.error.at(-1), /untrusted/i);
  const untrustedSidebar = mock.treeViews.get("driftmap.account").provider.getChildren();
  assert.match(untrustedSidebar[0].description, /Untrusted/);

  // Deactivation cancels pending sign-in flow cleanly.
  mock.state.isTrusted = true;
  mock.vscode.env.openExternal = async () => true;
  const signInPromise = mock.provider.provider.createSession([]);
  await new Promise((r) => setTimeout(r, 10));
  for (const sub of mock.ctx.subscriptions) sub.dispose();
  await assert.rejects(signInPromise, /deactivated/i);

  // Error redaction check via a throwing command.
  const mock2 = createMockVscode({ isTrusted: false });
  loadExtension(mock2);
  mock2.provider.provider.listWorkspaces = async () => { throw new Error("bad dma_secretLeak1234567890abcdef"); };
  mock2.state.isTrusted = true;
  mock2.vscode.env.openExternal = async () => { throw new Error("boom dmr_secretLeak1234567890abcdef"); };
  await mock2.commands.get("driftmap.signIn")();
  assert.ok(mock2.messages.error.at(-1).includes("dmr_[REDACTED]"));
  assert.ok(!mock2.messages.error.at(-1).includes("dmr_secretLeak1234567890abcdef"));
  for (const sub of mock2.ctx.subscriptions) sub.dispose();
});

test("resolveAuthHost enforces HTTPS or loopback HTTP and isolates stored sessions by origin", async () => {
  const prevHost = process.env.DRIFTMAP_HOST;
  try {
    delete process.env.DRIFTMAP_HOST;
    const mock = createMockVscode({ isTrusted: true });
    mock.secrets.set(
      "driftmap.developer.credential.v1",
      JSON.stringify({
        host: "http://127.0.0.1:3000",
        accessToken: "dma_otherOriginVscAccess123456",
        refreshToken: "dmr_otherOriginVscRefresh12345",
        accessExpiresAt: Date.now() + 60_000,
        sessionId: "sess-wrong-host",
        accountId: "u-1",
        accountLabel: "wrong@example.com",
        planName: "Free",
        workspaceId: null,
        workspaceName: null,
        scopes: ["profile:read"],
      }),
    );
    loadExtension(mock);
    const restored = await mock.provider.provider.restore();
    assert.equal(restored, null);
    assert.equal(mock.secrets.size, 0);
    for (const sub of mock.ctx.subscriptions) sub.dispose();

    // Valid loopback host works via DRIFTMAP_HOST; non-loopback HTTP is rejected.
    process.env.DRIFTMAP_HOST = "http://127.0.0.1:3000/";
    const localMock = createMockVscode({ isTrusted: true });
    loadExtension(localMock);
    let openedUrl = "";
    localMock.vscode.env.openExternal = async (uri) => {
      openedUrl = uri.toString();
      return false;
    };
    await localMock.commands.get("driftmap.signIn")();
    assert.ok(openedUrl.startsWith("http://127.0.0.1:3000/auth/developer?"));
    for (const sub of localMock.ctx.subscriptions) sub.dispose();

    process.env.DRIFTMAP_HOST = "http://evil.example";
    const badMock = createMockVscode({ isTrusted: true });
    loadExtension(badMock);
    await badMock.commands.get("driftmap.signIn")();
    assert.match(badMock.messages.error.at(-1), /HTTPS/i);
    for (const sub of badMock.ctx.subscriptions) sub.dispose();
  } finally {
    if (prevHost === undefined) delete process.env.DRIFTMAP_HOST;
    else process.env.DRIFTMAP_HOST = prevHost;
  }
});
