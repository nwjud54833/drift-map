# driftmap-cli

Detect breaking API changes in JSON samples and supported OpenAPI 3.0 or 3.1 documents. Run a local comparison without an account or use the exit code to gate a build.

## Install

Requires Node.js 20 or newer. Use a supported Node.js LTS release. The npm package is **driftmap-cli**. The separate package named **driftmap** is unrelated.

The existing [CLI downloads page](https://driftmap.in/downloads/cli) lists driftmap-cli-0.1.4.tgz. The Phase 7 candidate below is a separate unpublished build. Verify its SHA-256 digest against the candidate checksum file before installing.

```sh
npm install --save-dev ./driftmap-cli-0.2.0-rc.1.tgz
npx driftmap-cli --version
```

For a registry install, use `npm view driftmap-cli version` to check availability first. The earlier npm release 0.1.1 uses `compare` and does not include developer sign-in. The examples below target 0.2.0-rc.1.

## Compare two files

Save `{"id":42,"currency":"USD"}` as old.json and `{"id":42}` as new.json.

```sh
npx driftmap-cli diff old.json new.json
npx driftmap-cli diff old.json new.json --format markdown --out report.md
npx driftmap-cli compare api-v1.yaml api-v2.yaml --fail-on warning
```

The first example flags the removed required field `/currency` and exits 1. Writing a report does not suppress the failure status. Use **0** for a pass, **1** for findings at or above the selected threshold and **2** for invalid input or usage.

- `--format text|json|markdown` selects the report format.
- `--direction response|request|event` selects the compatibility direction.
- `--fail-on breaking|warning|off` sets the gate. Breaking is the default.
- `--config rules.json` accepts overrides such as `{"rules":{"RULE_REQUIRED_FIELD_REMOVED":"warning"}}`.
- `--insights` includes advisory scoring and rename evidence.
- Quote JSON sample globs so DriftMap receives the pattern. Supply OpenAPI files individually.

Treat generated reports as sensitive. Workbench review links can contain recoverable sample data. Never share credentials or private payloads.

## Optional account access

```sh
npx driftmap-cli login
npx driftmap-cli whoami
npx driftmap-cli workspace list
npx driftmap-cli workspace switch "Engineering"
npx driftmap-cli logout
```

Use `login --device` for a terminal without a local browser. Authorize only requests you started. Interactive login requires a supported OS credential store. If remote logout fails, revoke the session in [Developer Access](https://driftmap.in/settings/developer-access). Keep automation credentials in the CI secret store.

[CLI reference](https://driftmap.in/docs/cli) · [GitHub Action setup](https://driftmap.in/downloads/cli#github-actions) · [Issues](https://github.com/nwjud54833/drift-map/issues)

MIT licensed. See LICENSE and dist/THIRD-PARTY-NOTICES.txt.

## Phase 7 connectors

Use `driftmap connectors list` to discover adapters and `driftmap connectors setup postgres public database` to generate local capture commands and a GitHub Actions workflow. Local snapshots require an authorized loopback service. See docs/universal-connectors.md in the source repository.
