// Run with Node from the repository root. Only manifest metadata is emitted.
import { readFileSync, writeFileSync } from "node:fs";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const lines = new Set();
const names = new Set();
for (const root of ["frontend", "packages/driftmap"]) {
  const { packages } = read(root + "/package-lock.json");
  for (const [path, pkg] of Object.entries(packages)) {
    if (!path) continue;
    const name = pkg.name ?? path.split("node_modules/").pop();
    lines.add(
      [
        name,
        pkg.version,
        pkg.license || "REVIEW",
        root,
        pkg.dev ? "dev" : "runtime/optional",
      ].join("\t"),
    );
  }
}
for (const root of [
  "frontend/app",
  "frontend/components",
  "frontend/lib",
  "frontend/scripts",
  "frontend/auth.ts",
  "frontend/middleware.ts",
  "frontend/bin",
  "action",
]) {
  const { execFileSync } = await import("node:child_process");
  for (const path of execFileSync("git", ["ls-files", "--", root], {
    encoding: "utf8",
  })
    .trim()
    .split("\n")) {
    if (!/\.[cm]?[jt]sx?$/.test(path)) continue;
    for (const [, name] of readFileSync(path, "utf8").matchAll(
      /\b(?:env|process\.env)\.([A-Z][A-Z0-9_]+)/g,
    ))
      names.add(name);
  }
}
for (const key of [
  "AUTH_URL",
  "DRIFTMAP_TEST_DATABASE_CONFIRMATION",
  "RUN_DB_TESTS",
  "DRIFTMAP_TEST_SUPABASE_ACL",
  "DRIFTMAP_BASELINE_PATH",
  "DRIFTMAP_CANDIDATE_PATH",
  "DRIFTMAP_GITHUB_TOKEN",
])
  names.add(key);
writeFileSync(
  "docs/phase5-licenses.tsv",
  [
    "package\tversion\tdeclared license\tlockfile root\tusage",
    ...Array.from(lines).sort(),
    "",
  ].join("\n"),
);
writeFileSync(
  "docs/phase5-environment.txt",
  Array.from(names).sort().join("\n") + "\n",
);
