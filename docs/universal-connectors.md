# DriftMap connector preview

This branch adds metadata comparisons to the existing API engine. Build from source. The public 6.9 RC1 packages predate these commands. Keep private exports outside version control. Use synthetic fixtures for demos.

## Start locally

Use Node 22 or 24. From the repository root run the following.

```sh
npm ci --prefix packages/driftmap
npm run build --prefix packages/driftmap
node packages/driftmap/dist/cli.js connectors list
node packages/driftmap/dist/cli.js connectors infer fastapi before.yaml
node packages/driftmap/dist/cli.js connectors api fastapi before.yaml after.yaml
```

The API command compares original exports. The redacted inference summary is for inspection and cannot replace the original export. API comparisons use the Workbench response rules. A breaking result exits 1, a pass exits 0 and rejected input exits 2. Files must have a JSON or YAML extension. Never supply credentials, production rows or environment files. Names and paths are visible in output.

| Sources | Input | Limits |
|---|---|---|
| postgres, supabase | Local psql catalog, v1 JSON snapshots | One explicitly named schema, no row queries. Supabase exposure is operator-declared. |
| mysql | Local MySQL 8.4 catalog, v1 JSON snapshots | Scope must match the local database. Visibility depends on user grants. No MySQL RLS inference. |
| mongodb | Local strict collection validator via mongosh, JSON validator, explicit schema or synthetic samples | No live document sampling. |
| api | Explicit JSON samples or exported API documents | No credentials or remote resolution. |
| express, fastapi, drf, nestjs, nextjs, spring, laravel, aspnet | OpenAPI 3.0 or 3.1 JSON/YAML | Export from the framework first. Route discovery and middleware behavior are outside the comparison. |
| aws, azure, gcp, workers, vercel, supabase | Local OpenAPI exports | No cloud login, provider-specific policy analysis or network discovery. Convert unsupported exports to OpenAPI before comparison. |

## Database workflow

Install a trusted local psql or MySQL client on PATH. Use a disposable local database and a dedicated restricted login. Supply DRIFTMAP_LOCAL_DB, DRIFTMAP_LOCAL_ROLE, DRIFTMAP_LOCAL_PORT and DRIFTMAP_LOCAL_PASSWORD only in the invoking process. Scope the role to the authorized schema. PostgreSQL needs CONNECT and schema USAGE. Do not grant table SELECT or use a service or owner role. PostgreSQL catalogs may reveal other metadata to the role even though the connector scopes its output. Avoid forwarding loopback to any remote database. Local processes with permission to inspect the client environment may see its credential.

```sh
node packages/driftmap/dist/cli.js connectors snapshot postgres public > before.json
node packages/driftmap/dist/cli.js connectors snapshot supabase public --exposed > exposed.json
node packages/driftmap/dist/cli.js connectors snapshot mysql orders > orders.json
node packages/driftmap/dist/cli.js connectors schema before.json after.json warning mappings.json
node packages/driftmap/dist/cli.js connectors mongo validator old.json new.json breaking
node packages/driftmap/dist/cli.js connectors mongo samples synthetic.json
```

Use UTF-8 redirection. Capture a second snapshot from the same source after your own migration. Keep immutable dated snapshot pairs in a private folder to review history. DriftMap does not apply migrations or store these files. Database v1 records the connector, schema, declared exposure and relations. Definitions and defaults use SHA-256 fingerprints. Hashes can reveal low-entropy defaults by guessing, so treat all metadata as private. Compare only matching sources and server versions. PostgreSQL coverage includes column types and nullability, keys, checks, indexes, views and RLS enablement. Policy bodies, ACLs, triggers, enum members and application-level behavior are outside scope. MySQL coverage depends on visible catalog rows and excludes view lineage. Unsupported identifiers or types can reject a snapshot. Use simple ASCII identifiers. SQL files and arbitrary queries are unsupported.

The optional policy argument is breaking or warning. An optional mappings file is an array such as `[{"relation":"orders","column":"currency","apiPointer":"/money/currency"}]`. Direct same-schema dependencies and declared API pointers are leads to inspect. A database verdict never establishes an API break. Compare the corresponding endpoint exports independently. A PostgreSQL snapshot with declared exposure does not verify PostgREST access.

MongoDB validator mode takes a single $jsonSchema object wrapped in a validator. Schema mode takes the inner object. Supported structural keywords include properties, required, items and a subset of type and bsonType. Unsupported predicates fail closed. Only the supplied structure is evaluated. Server validation level and action are unknown. Synthetic sample changes produce warnings regardless of apparent requiredness.

## Capture and automate

Use Workbench → Share & export → Connectors & CI or open /integrations. Choose the source and input format. Generate the same guide using `driftmap connectors setup postgres public database`, SDK setupConnector or MCP connector_setup. The scope is a simple schema or collection name. Use a private UTF-8 directory and keep the baseline unchanged until review.

For local Supabase use `driftmap connectors snapshot postgrest public > baseline.json` with DRIFTMAP_LOCAL_PORT set to the local PostgREST listener. Repeat to candidate.json after your own fixture changes. Compare with `driftmap connectors api supabase baseline.json candidate.json`. This requests the anonymous Swagger root on IPv4 loopback with Accept-Profile. No JWT or database password is sent. Use a trusted standalone PostgREST listener, not the hosted gateway. Inspect visible routes before comparing. Supabase Auth, Storage and authenticated roles are outside this check. Inlining supports the shared PostgREST parameter dictionary. Treat all output as sensitive schema metadata, including identifiers and enum values.

For local MongoDB install mongosh on PATH. Ask the database owner for a dedicated account in the target database with only listCollections on that database. Set the four DRIFTMAP_LOCAL_* variables above. Run `driftmap connectors snapshot mongodb invoice > baseline.json` before and again into candidate.json after the change. Compare with `driftmap connectors mongo validator baseline.json candidate.json`. The connector reads a single collection definition and strips annotations. Missing validators, warn-only or moderate validation and unsupported predicates are rejected. The role may see other collection names in its own database. Use one database per trust boundary. The Windows disposable fixture uses `pwsh -NoProfile -File scripts/test-connector-mongodb.ps1 -Mongod <mongod.exe> -ShellBin <mongosh-bin>`. Pass -Postgrest <postgrest.exe> to the PostgreSQL fixture to exercise API discovery.

For pull requests use the workflow returned by setup. After verifying the matching candidate digest, copy the CLI archive to tools/driftmap-cli.tgz in the trusted base and create tools/driftmap-cli.sha256 with `sha256sum driftmap-cli.tgz > driftmap-cli.sha256` inside tools. Commit the sanitized baseline to the generated path and save the workflow as .github/workflows/driftmap.yml. In each PR replace that same JSON export. The workflow compares base and head using the base CLI without executing PR code or requiring database secrets. Protect workflow and tool changes with CODEOWNERS and branch review. The workflow cannot tell whether an export was regenerated. Review snapshot scope and freshness separately.

## Interfaces and limits

The integrations wizard runs in a browser worker. It retains up to ten comparisons in memory until navigation and shows up to 100 findings per run. Repository selection is a setup target only. No remote connections are established. Workbench still requires authentication.

The JS/TS SDK exposes listConnectors, setupConnector, apiContract, apiReport, schemaReport, documentSchema and documentReport. Python compare_schema accepts inline metadata and an explicit trusted CLI bundle path. MCP adds list_connectors, connector_setup, normalize_snapshot and compare_schemas. MCP accepts content only and cannot run the database clients. For API policies use compare_contracts and check_compatibility_policy. SDK callers should isolate untrusted synchronous work in a bounded worker.

SQL snapshots are capped at 512 KiB, 256 relations and 1,600 columns per relation. API and MongoDB files are capped at 256 KiB. Individual transports may impose lower limits. The built CLI bounds imports to a worker with a 6.5 second timeout and a 128 MiB old-generation heap cap. Client subprocesses use fixed loopback commands, a 6.5 second timeout and bounded stdout. The browser can cancel a comparison. Explicit CLI file paths are local operator inputs. Never expose the CLI file interface to remote callers.

## GitHub App boundary

After separate approval, open GitHub Settings → Developer settings → GitHub Apps → New GitHub App. Choose a unique name and the approved homepage. Restrict installation to your own account for the initial test. Leave user OAuth and device flows disabled. Before enabling webhooks provision a trusted HTTPS receiver implementing the store below. Configure its exact URL and a random webhook secret distinct from the private key. Keep SSL verification enabled. Record the App ID and store the private key only in the server secret store. Exchange a short-lived app JWT for repository-scoped installation tokens. Install on a disposable repository first. Verify ping, valid and tampered signatures, duplicate deliveries, a stale head, removal and suspension before considering wider availability. Disable delivery and revoke installations and keys to roll back. No such registration is included in this change.

No public app or webhook is active. For a future trusted host, request selected repositories only, metadata and contents read, pull requests read and checks write. Subscribe to pull_request, installation and installation_repositories events. Bind authenticated repository administrators to an installation ID, repository ID, canonical full name, contract path and policy. Verify installation membership server-side. Use signed lifecycle events to invalidate removed or suspended bindings and tokens immediately.

Use githubReview with the untouched event bytes, signature, a private random webhook secret of at least 32 bytes, trusted binding, fresh installationIO and cancellation signal. Dispatch only pull_request events. The host must implement InstallationStore.token with short-lived installation tokens scoped to the selected repository and InstallationStore.reserve with an atomic, durable replay key including installation, repository, policy revision, PR and both SHAs. Recheck membership at each call. Expire failed leases for retry and deduplicate completed reviews. Reject inactive installations. Run untrusted parsing in a bounded worker before enabling a remote endpoint.

The adapter reads the open PR twice, fetches the fixed file at both SHAs and submits a Check Run with aggregate counts only. Forks, stale heads and mismatched repositories fail closed. No comment permission is needed. There is no public endpoint, persistent installation store, GitHub App credential or background delivery service in this branch.

## Validation

For the synthetic Windows MySQL 8.4 fixture use `pwsh -NoProfile -File scripts/test-connector-mysql.ps1 -MysqlHome <community-server-directory>`. The fixture uses REFERENCES and SHOW VIEW on the disposable schema and SELECT only on its synthetic view. An ALTER can leave view columns hidden from this role. Empty definitions or missing column lists abort the comparison. The test owner refreshes the fixture view separately. The connector never performs that operation. Catalog permissions can hide whole objects, so confirm the same scope and grants on both sides before relying on removal findings.

Run npm test under packages/driftmap, packages/mcp, packages/sdk and frontend. The Git fixture uses a real local repository with simulated HTTP. For Windows PostgreSQL 17 run `pwsh -NoProfile -File scripts/test-connector-postgres.ps1 -PgBin <bin-directory>` after building the CLI. The fixture starts its own loopback cluster, changes only synthetic fixture tables and stops the cluster. The manual phase7-connectors workflow is separate from release-byte checks. Do not replace the reviewed RC1 artifacts or publish this branch without a new release review.
