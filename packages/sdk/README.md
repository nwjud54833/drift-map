# DriftMap JS / TS SDK · private local candidate

Node.js 20+. Install dependencies in `frontend` and `packages/driftmap` first. Run `npm test` here to build ESM, CommonJS, and TypeScript declarations (`dist/index.{js,cjs,d.ts,d.cts}`) and verify the test suite. Run `npm pack` to produce a local tarball (`./driftmap-sdk-local-0.2.0-rc.1.tgz`).

```js
import { compare, filter, render, infer, DriftError, Workspace } from "driftmap-sdk-local";

const report = compare(
  { id: 1, currency: "USD" },
  { id: 1 },
  { direction: "response", rules: { RULE_REQUIRED_FIELD_REMOVED: "warning" } },
);
console.log(report.breaking, filter(report, "warning"), render(report, "markdown"));
```

## Highlights

- **Local contract engine** (`infer`, `compare`, `filter`, `render`): accepts JSON objects, sample arrays, or raw JSON / OpenAPI 3.0 strings with zero network calls. Rule overrides are validated against the canonical DriftMap `RULE_*` catalog.
- **Explicit HTTPS client** (`Workspace`): `new Workspace(id, { timeoutMs, baseUrl, fetch })` exposes `.read(readToken)` and `.promote(promoteToken, document, { versionLabel, commitSha, actor, idempotencyKey })`. Redirects are rejected and no automatic retries are performed.
- **Structured errors** (`DriftError`): exposes `.code`, `.status`, `.serverCode`, and `.retryAfter` when provided by the API.
- **Dual module support**: ESM (`import`) and CommonJS (`require("driftmap-sdk-local")`).

> This package is marked `"private": true` and is intentionally unpublished. Confirm npm scope ownership, approved package name, semantic version, and release authorization before any public release.

## Phase 7 connectors

Use listConnectors(), setupConnector("postgres","public","database"), apiContract, apiReport, schemaReport, documentSchema and documentReport for local connector operations. All inputs are explicit content. Database clients run only in the CLI.
