// Builds the npm CLI by bundling the frontend/ source of bin/driftmap.ts.
// Engine code is never duplicated into packages/: the bundle resolves the
// "@/*" TypeScript path alias to frontend/ and emits one plain-Node JS file.
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const frontend = join(here, "..", "..", "frontend");

mkdirSync(join(here, "dist"), { recursive: true });

await build({
  entryPoints: [join(frontend, "bin", "driftmap.ts")],
  outfile: join(here, "dist", "cli.js"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  alias: {
    "@": frontend,
    // Resolve from this package even when the frontend has its own lockfile.
    "js-yaml": join(here, "node_modules", "js-yaml"),
    zod: join(here, "node_modules", "zod"),
  },
  // Dependencies are installed in this package for the composite GitHub
  // Action. The frontend path supports building from the application repo.
  nodePaths: [join(here, "node_modules"), join(frontend, "node_modules")],
  tsconfig: join(frontend, "tsconfig.json"),
  // Omit esbuild source-path comments from the public tarball.
  minifyWhitespace: true,
  legalComments: "none",
});

console.log("built packages/driftmap/dist/cli.js");

// The standalone CLI embeds both dependencies. Retain their license notices.
const notices = ["js-yaml", "zod"].map((name) =>
  name + "\n\n" + readFileSync(join(here, "node_modules", name, "LICENSE"), "utf8"),
);
writeFileSync(join(here, "dist", "THIRD-PARTY-NOTICES.txt"), notices.join("\n\n"));
