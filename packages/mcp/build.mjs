import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const { metafile } = await build({
  entryPoints: ["src/server.ts", "src/worker.ts"],
  outdir: "dist",
  platform: "node",
  target: "node22",
  format: "esm",
  bundle: true,
  metafile: true,
  alias: {
    "@": resolve("../../frontend"),
    "js-yaml": resolve("node_modules/js-yaml"),
  },
  external: ["@modelcontextprotocol/sdk/*", "zod"],
  tsconfig: "tsconfig.json",
  minifyWhitespace: true,
  legalComments: "none",
});
// No ambient filesystem, HTTP, database, or child process imports in analysis.
for (const { path } of metafile.outputs["dist/worker.js"].imports) {
  if (!["node:worker_threads", "zod"].includes(path))
    throw Error("Unexpected analysis dependency: " + path);
}
writeFileSync(
  "dist/THIRD-PARTY-NOTICES.txt",
  "js-yaml\n\n" + readFileSync("node_modules/js-yaml/LICENSE", "utf8"),
);
