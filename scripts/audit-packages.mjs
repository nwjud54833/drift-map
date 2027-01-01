// Audits packaged CLI (.tgz) and VS Code (.vsix) artifacts for secrets, forbidden files,
// and emits CycloneDX-format JSON SBOM files using zero external dependencies.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const downloads = resolve(root, "frontend/public/downloads");
const manifest = JSON.parse(readFileSync(resolve(root, "frontend/lib/downloads/manifest.json"), "utf8"));

const FORBIDDEN_PATHS = [
  /(^|\/)\.env(\.|$)/i,
  /(^|\/)\.git(\/|$)/i,
  /\.(pem|key|p12|pfx|crt)$/i,
  /id_rsa|id_ed25519/i,
  /credentials\.json/i,
];

const SECRET_PATTERNS = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{25,}\b/,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\b(?:dma|dmr|dmc|dmd|dmp)_[A-Za-z0-9_-]{24,}\b/,
  /(?:AUTH_SECRET|NEXTAUTH_SECRET|SUPABASE_SERVICE_ROLE_KEY)\s*[:=]\s*["'][^"'\s]{16,}["']/i,
  /postgresql?:\/\/[^:\s]+:[^@\s]+@(?!127\.0\.0\.1|localhost)/i,
];

function checkArchive(name, entries, textSampleFn) {
  const issues = [];
  const cli = name.endsWith(".tgz");
  const expected = cli ? [
    "package/package.json", "package/LICENSE", "package/README.md",
    "package/dist/cli.js", "package/dist/THIRD-PARTY-NOTICES.txt",
  ] : [
    "extension.vsixmanifest", "[Content_Types].xml", "extension/package.json",
    "extension/readme.md", "extension/changelog.md", "extension/icon.png",
    "extension/LICENSE.txt", "extension/JS-YAML-LICENSE.txt", "extension/ZOD-LICENSE.txt",
    "extension/dist/extension.cjs",
  ];
  if (entries.length !== expected.length || expected.some(path => !entries.includes(path))) {
    return ["Unexpected or missing package members in " + name];
  }
  for (const entry of entries) {
    for (const pat of FORBIDDEN_PATHS) {
      if (pat.test(entry)) issues.push(`Forbidden path in ${name}: ${entry}`);
    }
    if (!entry.endsWith(".png")) {
      const content = textSampleFn(entry);
      for (const pat of SECRET_PATTERNS) {
        if (pat.test(content)) issues.push(`Potential secret matched ${pat} in ${name}:${entry}`);
      }
      if (/(?:^|\/)package\.json$/.test(entry)) {
        try {
          const pkgJson = JSON.parse(content);
          const expectedName = cli ? "driftmap-cli" : "driftmap";
          if (pkgJson.name !== expectedName || pkgJson.license !== "MIT" ||
              pkgJson.version !== (cli ? manifest.cli.version : manifest.vscode.version) ||
              (!cli && (pkgJson.publisher !== "driftmap" || pkgJson.main !== "./dist/extension.cjs")) ||
              (cli && pkgJson.bin?.driftmap !== "dist/cli.js")) {
            issues.push("Incorrect package identity, version, entry point or license in " + name);
          }
          for (const hook of ["preinstall", "install", "postinstall", "prepare"]) {
            if (pkgJson.scripts && pkgJson.scripts[hook]) {
              issues.push(`Lifecycle install script "${hook}" found in ${name}:${entry}`);
            }
          }
        } catch {
          issues.push(`Malformed package.json in ${name}:${entry}`);
        }
      }
    }
  }
  return issues;
}

const candidate = process.argv[2] === "--candidate";
if (candidate) {
  if (process.argv[3] !== "driftmap-cli-0.2.0-rc.1.tgz") throw Error("Unexpected candidate");
  manifest.cli = { ...manifest.cli, name: process.argv[3], version: "0.2.0-rc.1",
    sha256: "733910b90100d60a96b9fef58b3a8cc2ad5a3af14a91587c79f4ec555b02bb7e",
    bytes: 1003618 };
}
const cliArchive = resolve(candidate ? root : downloads, manifest.cli.name);
const vsixArchive = resolve(downloads, manifest.vscode.name);
if (!existsSync(cliArchive) || !existsSync(vsixArchive)) {
  throw new Error("Run scripts/package-downloads.mjs before auditing packages.");
}

const cliEntries = execFileSync("tar", ["-tzf", cliArchive], { encoding: "utf8" })
  .split(/\r?\n/)
  .filter(Boolean);
const issues = [
  ...checkArchive(manifest.cli.name, cliEntries, (entry) =>
    execFileSync("tar", ["-xOf", cliArchive, entry], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }),
  ),
];

const vsixListPs = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z = [System.IO.Compression.ZipFile]::OpenRead('${vsixArchive.replace(/'/g, "''")}')
try { $z.Entries | ForEach-Object { $_.FullName } } finally { $z.Dispose() }
`;
const vsixEntries =
  process.platform === "win32"
    ? execFileSync("powershell.exe", ["-NoProfile", "-Command", vsixListPs], { encoding: "utf8" })
        .split(/\r?\n/)
        .filter(Boolean)
    : execFileSync("unzip", ["-Z1", vsixArchive], { encoding: "utf8" })
        .split(/\r?\n/)
        .filter(Boolean);

const readVsixEntry = (entry) => {
  if (process.platform !== "win32") {
    // Info-ZIP treats member names as glob patterns, including [Content_Types].xml.
    const literal = entry.replace(/[*?\[]/g, "[$&]");
    return execFileSync("unzip", ["-p", vsixArchive, literal], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  }
  const ps = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z = [System.IO.Compression.ZipFile]::OpenRead('${vsixArchive.replace(/'/g, "''")}')
try {
  $e = $z.GetEntry('${entry.replace(/'/g, "''")}')
  $sr = New-Object System.IO.StreamReader($e.Open())
  try { [Console]::Out.Write($sr.ReadToEnd()) } finally { $sr.Dispose() }
} finally { $z.Dispose() }
`;
  return execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
};
issues.push(...checkArchive(manifest.vscode.name, vsixEntries, readVsixEntry));

if (issues.length) {
  console.error("Package audit FAILED:\n" + issues.join("\n"));
  process.exit(1);
}

// Verify SHA-256 matches manifest
for (const key of ["vscode", "cli"]) {
  const pkg = manifest[key];
  const bytes = readFileSync(key === "cli" ? cliArchive : vsixArchive);
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== pkg.sha256 || bytes.length !== pkg.bytes) {
    throw new Error(`Integrity mismatch for ${pkg.name}`);
  }
}

// Emit CycloneDX 1.5 SBOMs from each package's actual lockfile source
const cliLock = JSON.parse(readFileSync(resolve(root, "packages/driftmap/package-lock.json"), "utf8"));
const frontendLock = JSON.parse(readFileSync(resolve(root, "frontend/package-lock.json"), "utf8"));
const bundledComponents = (lock, pkgNames) =>
  pkgNames.map((name) => {
    const meta = lock.packages["node_modules/" + name];
    if (!meta?.integrity || !meta.version || !meta.license) {
      throw new Error("Incomplete dependency metadata for " + name);
    }
    return {
      type: "library",
      name,
      version: meta?.version ?? "unknown",
      licenses: meta?.license ? [{ license: { id: meta.license } }] : [],
    };
  });

// The CLI pins its own esbuild aliases. The VSIX resolves from frontend.
// js-yaml's command-line parser is not part of either bundle.
const bundled = ["js-yaml", "zod"];

const emitSbom = (outFile, componentName, version, components) => {
  const sbom = {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    metadata: {
      component: { type: "application", name: componentName, version },
    },
    components,
  };
  writeFileSync(resolve(root, outFile), JSON.stringify(sbom, null, 2) + "\n");
};

emitSbom("docs/sbom-cli.json", "driftmap-cli", manifest.cli.version, bundledComponents(cliLock, bundled));
emitSbom(
  "docs/sbom-vscode.json",
  "driftmap.driftmap",
  manifest.vscode.version,
  bundledComponents(frontendLock, bundled),
);

console.log(
  JSON.stringify(
    {
      status: "ok",
      cli: { name: manifest.cli.name, entries: cliEntries.length, sha256: manifest.cli.sha256 },
      vscode: { name: manifest.vscode.name, entries: vsixEntries.length, sha256: manifest.vscode.sha256 },
      issues: 0,
    },
    null,
    2,
  ),
);
