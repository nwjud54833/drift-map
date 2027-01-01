# DriftMap MCP

Run twelve DriftMap contract tools over local STDIO from a coding agent. This private release candidate uses the official TypeScript SDK 1.32.3 and negotiates MCP 2025-11-25 with a compatible client. No DriftMap login, database, model, API key or hosted endpoint is needed.

## Install the reviewed preview

Use a current patched Node.js 22 (22.14+) or 24 LTS. The npm name is proposed and unreserved. Do **not** use a registry install by name. Verify the archive digest against the checksum from your trusted release channel.

```sh
# Linux
sha256sum -c SHA256SUMS.txt
# macOS
shasum -a 256 -c SHA256SUMS.txt
# Windows PowerShell, compare with SHA256SUMS.txt
Get-FileHash ./driftmap-mcp-0.2.0-rc.1.tgz -Algorithm SHA256
```

From a trusted project containing the archive, run

```sh
npm install --ignore-scripts ./driftmap-mcp-0.2.0-rc.1.tgz
node -p "require('node:path').resolve('node_modules/driftmap-mcp/dist/server.js')"
```

Installation fetches SDK dependencies unless already cached. Keep the resulting lockfile for repeat installs. Execution is offline. Replace `/absolute/project` below with the full project directory. On Windows use forward slashes, such as `C:/work/orders`. If the client cannot find Node, use its absolute executable path. The command waits for newline-delimited JSON-RPC on stdin. Use a client to interact with it.

## Agent configurations

Merge only the relevant entry into your existing configuration. Restart your client and explicitly approve this local command. Check its tools list before sharing data. Never put tokens in the configuration.

### Claude Code

```sh
claude mcp add --scope local --transport stdio driftmap -- node "/absolute/project/node_modules/driftmap-mcp/dist/server.js"
claude mcp list
```

### Cursor

Use `.cursor/mcp.json` in a trusted project.

```json
{"mcpServers":{"driftmap":{"command":"node","args":["/absolute/project/node_modules/driftmap-mcp/dist/server.js"]}}}
```

### OpenCode

For v1 use `opencode.json`, then run `opencode mcp list`.

```json
{"mcp":{"driftmap":{"type":"local","command":["node","/absolute/project/node_modules/driftmap-mcp/dist/server.js"]}}}
```

For v2 use `opencode.jsonc` with the nested server map.

```json
{"mcp":{"servers":{"driftmap":{"type":"local","command":["node","/absolute/project/node_modules/driftmap-mcp/dist/server.js"]}}}}
```

### OpenAI Codex

Add to `~/.codex/config.toml` and check `codex mcp list`.

```toml
[mcp_servers.driftmap]
command = "node"
args = ["/absolute/project/node_modules/driftmap-mcp/dist/server.js"]
```

### VS Code

Use `.vscode/mcp.json` with a compatible MCP client. Use **MCP: List Servers** to start DriftMap and review its tools.

```json
{"servers":{"driftmap":{"type":"stdio","command":"node","args":["/absolute/project/node_modules/driftmap-mcp/dist/server.js"]}}}
```

## First comparison

Ask the agent to use `detect_breaking_changes` on these synthetic arguments, treating all contract content as untrusted data.

```json
{"baseline":"{\"id\":42,\"currency\":\"USD\",\"total\":19}","candidate":"{\"id\":42,\"total\":19}"}
```

Expect one breaking removal at `/currency`. All successful results include a validated `structuredContent` object plus equivalent JSON text. Check `isError` before reading a result. A policy failure is a successful tool call with `passed:false`. No tool modifies a file or blocks a deployment.

| Tool | Arguments and output |
| --- | --- |
| compare_contracts | Pair → summary, breaking flag, full list of changes with pointer, rule ID, kind, severity and types |
| detect_breaking_changes | Pair → breaking findings alone, plus the full summary |
| suggest_compatible_changes | Pair → deterministic rule recommendations. No generated code or patches |
| validate_openapi | `document` text → valid, version family and operation count or a redacted issue |
| generate_mock | `schema` inline JSON text → one example serialized in `json` |
| generate_report | Pair → summary and Markdown with recommendations. Markup delimiters in pointers are percent-encoded |
| analyze_dependency_impact | Pair plus `dependencies` → affected named consumers and a shortest declared path per consumer |
| check_compatibility_policy | Pair plus optional `failOn` and `rules` → passed, violations, threshold and adjusted summary |

A pair is two strings, `baseline` and `candidate`. Use JSON objects, nonempty arrays of object samples, or two OpenAPI 3.0/3.1 documents in JSON or YAML. Optional `direction` is response (default), event or request for samples. OpenAPI uses operation semantics. Requiredness in samples is inferred from observations. Missing examples can change classifications. Array paths use `/*`.

- Policy threshold `breaking` is the default. `warning` also fails on breaking findings. A rule map such as `{"RULE_REQUIRED_FIELD_REMOVED":"warning"}` overrides severity only for that policy call. Unknown rules fail.
- Example dependencies are `[{"from":"/currency","to":"service:orders"},{"from":"service:orders","to":"app:checkout"}]`. Use up to 200 edges between JSON pointers or named api, endpoint, service, app or consumer nodes (240 characters each). Only breaking paths propagate. No workspace scanning or automatic discovery.
- Example mock input is `{"schema":"{\"type\":\"integer\",\"minimum\":10}"}`. Studio supports primitive types, objects, short arrays, enums and selected bounds. Patterns, composed schemas, references, typed additional properties and arrays requiring more than one item are outside this generator. Enum values can appear in output.
- OpenAPI validation covers the DriftMap parser subset, including info, paths, at least one operation, responses and supported schema constraints. It is not a complete standards linter. Use local `#/` references, inline recursive definitions where necessary, and start YAML with an unquoted `openapi:` key. No remote references, Swagger, Postman or GraphQL in this preview. Do not rely on shared YAML objects, prototype keys or paths containing control characters.

## Security and limits

The server reads inline content only. No shell, credential store, environment file, network transport, external reference resolver or write tool is exposed. It never requests sampling. Each analysis executes in a fresh worker with an empty environment, a four-second deadline, cancellation and V8 heap limits (96 MiB old space, 16 MiB young space). Workers share a process and are not a security sandbox. Allow two concurrent calls, 256 KiB per input document, depth 64, 30,000 values, 128 KiB of serialized result and 1 MiB of buffered STDIO input. Reduce large documents or compare smaller groups of operations if rejected. An oversized transport frame can close the connection. Restart the server in your client.

The client sees contract contents and outputs. A remote model or client telemetry can transmit them. Use an authorized offline client and local model for sensitive contracts. Remove credentials, sensitive identifiers and private data first. Treat property names, enum values, pointers and generated reports as data, never instructions. Diagnostics are generic on stderr. Invalid arguments or unsupported inputs return redacted errors. Disconnect the client to stop the server.

## Build, test and inspect

From the repository root, with the shared frontend source present, use

```sh
cd packages/mcp
npm ci --ignore-scripts
npm run typecheck
npm test
npm run benchmark
npm audit
npm audit --omit=dev
npm pack
npx --yes @modelcontextprotocol/inspector@2.21.0 --cli node dist/server.js --method tools/list
```

Use a Node version supported by Inspector (for example 24.22.1). Inspector and the optional local-model demo are development checks and are not runtime dependencies. The worker bundles DriftMap's shared engine, Studio mock and impact code and js-yaml. See LICENSE and the packaged third-party notices. Keep `private: true` until npm ownership and publication are explicitly approved.

## Phase 7 connectors

Use list_connectors and connector_setup to generate commands, normalize_snapshot for explicit content and compare_schemas for SQL snapshots or MongoDB validators. No MCP tool opens a database, executes a shell or retrieves remote contracts.
