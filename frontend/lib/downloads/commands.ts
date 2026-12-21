import manifest from "./manifest.json";

// This registry release has a different command surface from the local package.
export const registry = "driftmap-cli@0.1.1";
export const install = "npm install --save-dev " + registry;
export const archiveInstall = "npm install --save-dev ./" + manifest.cli.name;
export const rules = '{"rules":{"RULE_REQUIRED_FIELD_REMOVED":"warning"}}';
export const examples = [
  {
    label: "JSON",
    args: "compare before.json after.json",
    result: "/note   Optional field added",
    severity: "warning",
    exit: 0,
    note: "Add a note to the response. The default gate lets warnings pass.",
  },
  {
    label: "OpenAPI",
    args: "compare v1.yaml v2.yaml",
    result: "No contract changes",
    severity: "safe",
    exit: 0,
    note: "Compare two OpenAPI 3.0 documents. In this example only the API version label changed.",
  },
  {
    label: "Breaking",
    args: "compare old.json new.json",
    result: "/currency   Required field removed",
    severity: "breaking",
    exit: 1,
    note: "Removing currency breaks clients that expect it. The default gate fails.",
  },
  {
    label: "Report",
    args: "compare old.json new.json --format json --out report.json",
    result: "report.json   1 breaking change",
    severity: "breaking",
    exit: 1,
    note: "Write a JSON report to disk. Saving the file does not suppress the failure exit code.",
  },
  {
    label: "CI gate",
    args: "compare before.json after.json --fail-on warning",
    result: "/note   Optional field added",
    severity: "warning",
    exit: 1,
    note: "Fail the build on warnings as well as breaking changes.",
  },
  {
    label: "Rules",
    args: "diff old.json new.json --config rules.json",
    result: "/currency   Required field removed",
    severity: "warning",
    exit: 0,
    note: "Use the downloaded CLI package for this example. Save the override as rules.json to reclassify the removal for this run.",
  },
] as const;
export const workflow = `name: Contract check
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  compare:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: nwjud54833/drift-map@v2.5.12
        with:
          baseline-path: contracts/old.json
          candidate-path: contracts/new.json
          fail-on: breaking
          github-token: \${{ secrets.GITHUB_TOKEN }}`;
