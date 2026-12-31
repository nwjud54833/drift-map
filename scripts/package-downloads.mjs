// Run from the repository root with the CLI build dependencies and vsce on PATH.
// Produces local assets only. Never fetch or publish releases during a Next build.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const assets = resolve(root, "frontend/public/downloads");
const data = resolve(root, "frontend/lib/downloads");
mkdirSync(assets, { recursive: true });
mkdirSync(data, { recursive: true });

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const editor = read("extensions/vscode/package.json");
const cli = read("packages/driftmap/package.json");
const file = (pkg, ext) => {
  if (
    !/^\d+\.\d+\.\d+$/.test(pkg.version) ||
    !/^driftmap(-cli)?$/.test(pkg.name)
  )
    throw new Error("Review the package identity before building downloads.");
  return pkg.name + "-" + pkg.version + "." + ext;
};
const vsix = file(editor, "vsix");
const npm = file(cli, "tgz");

function run(cwd, tool, args) {
  const win = process.platform === "win32";
  execFileSync(
    win ? "cmd.exe" : tool,
    win ? ["/d", "/c", tool, ...args] : args,
    {
      cwd,
      stdio: "inherit",
    },
  );
}
// Use a relative destination to avoid passing checkout paths to the Windows shell.
run("extensions/vscode", "vsce", [
  "package",
  "--no-dependencies",
  "--out",
  "../../frontend/public/downloads/" + vsix,
]);
run("packages/driftmap", "npm", [
  "pack",
  "--pack-destination",
  "../../frontend/public/downloads",
]);

execFileSync(process.platform === "win32" ? "python" : "python3", [
  "scripts/canonical-download.py", resolve(assets, vsix), resolve(assets, npm),
]);

function record(name, version, requires) {
  const bytes = readFileSync(resolve(assets, name));
  return {
    name,
    version,
    requires,
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
const manifest = {
  vscode: {
    ...record(vsix, editor.version, editor.engines.vscode),
    commands: editor.contributes.commands.map((c) => c.title),
  },
  cli: record(npm, cli.version, cli.engines.node),
};
writeFileSync(
  resolve(data, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
writeFileSync(
  resolve(assets, "SHA256SUMS.txt"),
  Object.values(manifest)
    .map((p) => p.sha256 + "  " + p.name + "\n")
    .join(""),
);
