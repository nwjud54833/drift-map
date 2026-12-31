# Developer distribution • 6.8 candidate

This handoff is for private review. No package was published or deployed. The website and combined package changes are local. The [validation commit](https://github.com/nwjud54833/drift-map/commit/e4f00956b4db497cebbf535dd7bcfb7fccec627b) covers the isolated MCP branch only.

## Architecture

```mermaid
flowchart LR
  Clients[Agent clients] -->|local STDIO| MCP[MCP server]
  MCP --> Worker[Bounded worker]
  Worker --> Engine[Shared contract engine]
  VSIX[VS Code] --> Engine
  SDK[JS and TS] --> Engine
  Python[Python offline] --> CLI
  CLI --> Engine
  CLI -->|Opt-in authorization| App[DriftMap API]
  VSIX -->|Opt-in authorization| App
  Files[Reviewed archives and examples] --> Hashes[Download manifests]
  Hashes --> Catalog[Downloads and integrations]
```

Local MCP requires Node 22.14+ and accepts contract contents. Review the client's own AI and telemetry policy before supplying any private input. The interactive web example runs the shared comparison against synthetic samples. It does not establish an agent session. Workbench still requires sign-in.

## Install and exercise

Check both manifest files against an independently reviewed revision first. From the extracted directory run:

```sh
sha256sum -c SHA256SUMS.txt
sha256sum -c INTEGRATIONS.sha256
npm install --ignore-scripts ./driftmap-cli-0.1.4.tgz ./driftmap-mcp-0.1.0.tgz ./driftmap-sdk-local-0.1.0.tgz
python -m pip install ./driftmap_client_local-0.1.0-py3-none-any.whl
code --install-extension ./driftmap-0.2.1.vsix
node node_modules/driftmap-cli/dist/cli.js diff examples/old.json examples/new.json --format markdown
```

Dependency installation needs a populated cache or registry access. The last command should exit 1 with a removed /currency finding. Compare old.json to itself for exit 0. For agent configuration see the MCP README. Copy examples/contract-check.yml to .github/workflows/contracts.yml with both files under contracts/ and the reviewed CLI tarball at repository root. The new read-only workflow verifies the tarball and gates on the CLI exit code. It has no sticky comments or baseline promotion. The historical Action revision dbb47b4 installs js-yaml 4.3.2. Do not enable it until a patched revision is reviewed. No live customer workflow was changed.

## Validation evidence

The [original run](https://github.com/nwjud54833/drift-map/actions/runs/52841348345) failed its js-yaml audit. The [patched matrix](https://github.com/nwjud54833/drift-map/actions/runs/52980340719) passed on Windows, Linux and macOS with Node 22 and 24, including offline installed-package checks. js-yaml was updated to 4.3.3. SHA-256 from runner logs for MCP 0.1.0:

- Windows 22 and 24 — af4fff2a94eb339f66745479d30ac921d0e6be5e1c7fe56b61831d75fc931c05
- Linux and macOS 22 and 24 — 5ed3022aab4ee80aaffda08dfa7b17348d3364c877d7f14785fd856ee1546d06
- Local download — 628f99e57c7eb7a0084d36a5baf00c48896d0b527a0c2ac33abc0ef1da55ccdb

Converting package metadata, license and README to CRLF reproduced the Windows digest. The Unix difference remains unresolved. No hosted archive was downloaded for independent verification. No signed provenance is claimed.

## Approval gates

1. Follow developer-distribution.md for the CLI and VSIX. Verify npm control of driftmap-cli (observed 0.1.1) and Marketplace rights to driftmap.driftmap. A 404 for driftmap-mcp does not reserve the name. Keep MCP private until explicit publication approval and verified rights. Review every new version and digest again.
2. Rebuild and test one canonical package per tool on a clean runner. Resolve the mismatch before distributing. Regenerate the extra manifest with node scripts/distribution-extras.mjs after staging approved builds in frontend/public/downloads. Verify every SHA and inspect package entries for unintended data. Keep SDKs local.
3. After approval and integration, use release-attestation.yml for CLI and VSIX. The manual main-only attestation job in mcp-compatibility.yml binds the reviewed MCP and SDK downloads to the checked-out commit after the platform matrix passes. It does not establish reproducible compilation. Verify each artifact with gh attestation verify FILE --repo nwjud54833/drift-map --signer-workflow nwjud54833/drift-map/.github/workflows/mcp-compatibility.yml and inspect the source SHA. These jobs have not issued signatures for this handoff.
4. Require separate approval for npm, Marketplace and production. Keep registry publishing disabled. For a later MCP launch use an approved initial release and package-specific trusted publisher with a protected workflow. Never repurpose the CLI publishing job for MCP.
5. For rollback, disable release dispatch, restore the previous trusted catalog and manifest pair, point consumers at the last verified package, deprecate affected releases and issue a corrected version. Never replace published bytes or roll back customer data.
