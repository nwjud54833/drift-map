const { buildSync } = require("../../packages/driftmap/node_modules/esbuild");
const path = require("node:path");
for (const name of ["extension", "check"])
  buildSync({
    entryPoints: ["src/" + name + ".ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node18",
    external: ["vscode"],
    alias: { "@": path.resolve("../../frontend") },
    outfile: "dist/" + name + ".cjs",
    minify: true,
    legalComments: "inline",
  });
