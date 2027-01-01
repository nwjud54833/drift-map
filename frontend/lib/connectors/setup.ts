import { connector, validateScope } from "./catalog";
export function setupConnector(provider: string, scope: string, mode: string) {
  const entry = connector(provider);
  const api = mode === "api",
    mongo = provider === "mongodb";
  if (
    api
      ? !entry.capabilities.includes("api-import")
      : mongo
        ? !["validator", "schema", "samples"].includes(mode)
        : mode !== "database" || !entry.capabilities.includes("local-catalog")
  )
    throw Error("invalid_provider");
  const capture = api
    ? provider === "supabase"
      ? "postgrest"
      : null
    : mongo && mode !== "validator"
      ? null
      : provider;
  if (capture) validateScope(scope);
  const prefix = "node packages/driftmap/dist/cli.js connectors ";
  const compare = api ? "api " + provider : mongo ? "mongo " + mode : "schema";
  const path = "contracts/" + provider + "-" + mode + ".json";
  const install =
    "npm ci --prefix packages/driftmap --ignore-scripts && npm run build --prefix packages/driftmap";
  const snapshots = capture
    ? ["baseline", "candidate"].map(
        (side) =>
          prefix + "snapshot " + capture + " " + scope + " > " + side + ".json",
      )
    : [];
  const workflow = [
    "name: DriftMap compatibility",
    "on: pull_request",
    "permissions:",
    "  contents: read",
    "jobs:",
    "  compatibility:",
    "    runs-on: ubuntu-latest",
    "    timeout-minutes: 5",
    "    steps:",
    ...["base", "head"].flatMap((ref, i) => [
      "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      "        with:",
      "          persist-credentials: false",
      "          ref: $" + "{{ github.event.pull_request." + ref + ".sha }}",
      "          path: " + (i ? "candidate" : "trusted"),
      "          sparse-checkout-cone-mode: false",
      "          sparse-checkout: |",
      "            /" + path,
      ...(i
        ? []
        : [
            "            /tools/driftmap-cli.tgz",
            "            /tools/driftmap-cli.sha256",
          ]),
    ]),
    "      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce",
    "        with:",
    "          node-version: 22",
    "          package-manager-cache: false",
    "      - working-directory: trusted/tools",
    "        run: |",
    "          sha256sum --check driftmap-cli.sha256",
    "          npm install --offline --ignore-scripts --no-audit --no-fund --prefix installed ./driftmap-cli.tgz",
    "      - run: |",
    "          test ! -L candidate/contracts",
    "          test ! -L candidate/" + path,
    "          node trusted/tools/installed/node_modules/driftmap-cli/dist/cli.js connectors " +
      compare +
      " trusted/" +
      path +
      " candidate/" +
      path,
  ].join("\n");
  return {
    install,
    snapshots,
    compare: prefix + compare + " baseline.json candidate.json",
    path,
    workflow,
  };
}
