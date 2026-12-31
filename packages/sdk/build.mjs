import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..", "frontend");
const esbuildPath = join(here, "..", "driftmap", "node_modules", "esbuild", "lib", "main.js");
const tsPath = join(root, "node_modules", "typescript", "lib", "typescript.js");

if (!existsSync(esbuildPath)) {
  throw new Error("Missing esbuild. Run `npm ci` in packages/driftmap before building packages/sdk.");
}
if (!existsSync(tsPath)) {
  throw new Error("Missing TypeScript. Run `npm ci` in frontend before building packages/sdk.");
}

const { build } = await import(esbuildPath.startsWith("/") ? esbuildPath : `file:///${esbuildPath.replace(/\\/g, "/")}`);
const { default: ts } = await import(tsPath.startsWith("/") ? tsPath : `file:///${tsPath.replace(/\\/g, "/")}`);

mkdirSync(join(here, "dist"), { recursive: true });

for (const [format, ext] of [["esm", "js"], ["cjs", "cjs"]]) {
  await build({
    entryPoints: [join(root, "lib", "developer", "sdk.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format,
    alias: { "@": root },
    outfile: join(here, "dist", `index.${ext}`),
    legalComments: "eof",
  });
}

const program = ts.createProgram(
  ["sdk", "engine"].map((name) => join(root, "lib", "developer", `${name}.ts`)),
  {
    strict: true,
    declaration: true,
    emitDeclarationOnly: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    paths: { "@/*": [`${root}/*`] },
  },
);

const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  throw new Error(diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, " ")).join("\n"));
}

const files = {};
program.emit(undefined, (name, data) => {
  files[basename(name)] = data;
});

const sanitize = (source, key) =>
  source
    .replace(/^import .*|^export (?:\*|\{.*\}) from .*/gm, "")
    .replaceAll('import("@/lib/contract/types").', "")
    .replace(/\bWorkspace\b/g, key === "types" ? "StoredWorkspace" : "Workspace");

const output = ["types", "insights", "engine", "sdk"]
  .map((key) => {
    const content = files[`${key}.d.ts`];
    if (!content) throw new Error(`Expected emitted declaration for ${key}.d.ts`);
    return sanitize(content, key);
  })
  .join("\n")
  .trimStart();

if (/import\(["']@\//.test(output)) {
  throw new Error("Generated declaration bundle still contains unresolved @/ imports.");
}

for (const ext of ["ts", "cts"]) {
  writeFileSync(join(here, "dist", `index.d.${ext}`), output, "utf8");
}

copyFileSync(join(here, "..", "..", "LICENSE"), join(here, "LICENSE"));
writeFileSync(join(here, "dist", "THIRD-PARTY-NOTICES.txt"),
  ["js-yaml", "zod"].map(name => name + "\n" + readFileSync(join(root, "node_modules", name, "LICENSE"), "utf8")).join("\n"));
console.log("built packages/sdk/dist/index.{js,cjs,d.ts,d.cts}");
