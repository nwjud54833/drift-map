# DriftMap Phase 5

## 5.1 Contract studio

In Workbench choose Inputs → Contract studio. Split uses one scroll container for aligned schema columns. Tree groups JSON pointers. The advisory score starts at 100, deducts 20 per breaking finding and 5 per warning and floors at zero. Incompatible formats have no score. Sample presence is evidence, not a declared guarantee. The bounded search combines name edit distance, normalized tokens, parent context, type overlap and child shape. Percentages are similarity, not calibrated probabilities. Alternatives remain suggestions. Original CI exit thresholds still apply. Use CLI diff --insights or SDK compare(a,b,{insights:true}).

## 5.2 Time machine

Inspect adjacent releases in chronological order, filter by UTC date or pointer, or select any pair in Compare. Annotations use existing snapshot notes. Restoring a baseline changes the workspace pointer after confirmation and does not erase history. JSON downloads contain version labels and pointers, no samples.

## 5.3 Impact

Declare producer -> consumer edges for this studio session only. Use literal pointers, api:, endpoint:, app:, service: and consumer: names. Affected counts include distinct declared services, applications and consumers downstream of breaking paths. Clusters are bounded pages of 24, focus draws up to 48 nodes. Exports contain the current diagram.

## 5.4 Playground

Local simulation handles JSON bodies, scalar types, enums, objects, required fields, arrays and basic bounds. Unsupported constraints produce diagnostics. Snippets use example.invalid, without credentials. Replace path templates before use. Last 20 request timestamps, operation names and statuses persist on this browser only. No bodies are recorded.

## 5.5 Reports

Download HTML, CSV, Markdown and JSON, or use the browser's Print to PDF. Cloud reports use a new random bearer link in a URL fragment. The server stores only its digest with the existing review grant. The live report compares the authorized snapshot IDs with current workspace direction. URLs expire in 1–30 days or can be revoked through Billing. Shared output omits samples, versions and local mappings, but includes field paths. Treat paths as potentially sensitive. Existing Workbench review links are a distinct raw-document feature.

## 5.6 Imports

3.0 and 3.1 JSON/YAML, nullable type unions, const, security requirements, local references and bounded recursive schemas. Unsupported advanced keywords and constrained reference siblings return diagnostics. Swagger 2 import supports inline operations with body parameters. Postman v2.1 JSON derives structure from saved raw JSON examples (first array item), never runs scripts, and omits credentials. Examples do not prove requiredness or complete coverage.

## 5.7 Team review

Open /team while signed in. Share the invitation ID with the workspace owner over a trusted channel. The owner or admin provides a one-use link, bound to that account for 24 hours. Sign in before opening it. Viewer reads comparison paths and activity. Editor comments and approves the active pair. Admin manages non-admin reviewers. Only the owner controls raw data and CI and may transfer ownership to an existing member with recipient acceptance. Existing members retain review access, prior owner loses access, outstanding grants and invitations are revoked. Attached monitors block transfer. This is review collaboration, not jointly editable payloads or seat billing. Activity follows workspace lifetime.

## 5.8 Editor integration

See extensions/vscode/README.md for local packaging, commands and exposure limits. Workbench also accepts compressed review state in the URL fragment to keep file contents out of HTTP request URLs.

## 5.9 GraphQL

Open Contract studio → GraphQL. Import SDL or introspection JSON including __schema. Schema analysis is a separate local worker with a 2 MiB input limit and 15 second timeout. Output nullability widening, input narrowing, removals and required arguments are breaking. Enum/union growth and default changes need review. Use /graphql/Type/field in declared dependencies. The inspection does not run operations, prove resolver behavior or interpret custom directive semantics. Reports use generic schema labels. No schema is synced.

## 5.10 Review and handoff

Read the [buyer and operator guide](docs/phase5-handoff.md) and [verification record](docs/phase5-verification.md). The public docs describe local analysis and import boundaries. The legacy /contract-atlas redirect and gated Sell Micro SaaS backlink remain. No external AI, billing or infrastructure activation is required.

See the [Phase 5.11 verification and architecture diagrams](docs/phase5-validation.md) for local and hosted validation boundaries.
