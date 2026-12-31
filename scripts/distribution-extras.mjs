import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const assets = resolve("frontend/public/downloads");
const specs = {
  mcp: ["mcp", "tgz"],
  sdk: ["sdk", "tgz"],
  python: [null, "driftmap_client_local-0.1.0-py3-none-any.whl", "0.1.0"],
  openapi: [null, "examples/v1.yaml", "3.0.3"],
  postman: [null, "examples/orders.postman_collection.json", "2.1"],
  action: [
    null,
    "examples/contract-check.yml",
    JSON.parse(readFileSync("packages/driftmap/package.json", "utf8")).version,
  ],
};
const outputs = {};
for (const [id, [pkg, suffix, format]] of Object.entries(specs)) {
  const meta = pkg
    ? JSON.parse(readFileSync("packages/" + pkg + "/package.json", "utf8"))
    : null;
  const name = meta ? meta.name + "-" + meta.version + "." + suffix : suffix;
  if (name.endsWith(".tgz") || name.endsWith(".whl")) {
    execFileSync(process.platform === "win32" ? "python" : "python3", [
      "scripts/canonical-download.py", resolve(assets, name),
    ]);
  }
  const data = readFileSync(resolve(assets, name));
  outputs[id] = {
    name,
    version: meta?.version ?? format,
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
  };
}
writeFileSync(
  "frontend/lib/downloads/extras.json",
  JSON.stringify(outputs, null, 2) + "\n",
);
writeFileSync(
  resolve(assets, "INTEGRATIONS.sha256"),
  Object.values(outputs)
    .map((x) => x.sha256 + "  " + x.name + "\n")
    .join(""),
);
