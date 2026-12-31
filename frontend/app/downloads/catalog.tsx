import Link from "next/link";
import { ArrowUpRight, Download } from "lucide-react";
import extras from "@/lib/downloads/extras.json";
import manifest from "@/lib/downloads/manifest.json";
import { workflow } from "@/lib/downloads/commands";
import { CopyLine } from "./interactive";

const items = [
  [
    "cli",
    "DriftMap CLI",
    "Node.js 20+",
    "Local candidate · npm has 0.1.1",
    "Install the verified archive. Save the two example files below in your project.",
    "npm install --save-dev --ignore-scripts ./" +
      manifest.cli.name +
      "\nnpx --no-install driftmap diff old.json new.json --format markdown",
    "/downloads/cli",
  ],
  [
    "vscode",
    "VS Code extension",
    "VS Code 1.90+ (1.x)",
    "Local VSIX",
    "Install in desktop VS Code. Select two JSON files in Explorer and run DriftMap: Compare API Contracts from the Command Palette.",
    "code --install-extension " + manifest.vscode.name,
    "/downloads/vscode",
  ],
  [
    "mcp",
    "DriftMap MCP",
    "Node.js 22.14+",
    "Local candidate",
    "Install the archive and configure your client with the setup guide. Ask it to detect breaking changes between the two order examples.",
    "npm install --ignore-scripts ./" + extras.mcp.name,
    "/integrations/mcp",
  ],
  [
    "action",
    "GitHub Actions",
    "GitHub · Ubuntu runner",
    "Workflow template",
    "Save as .github/workflows/contracts.yml. Commit the CLI archive at the repository root and old.json and new.json in contracts/. Removing currency fails the check.",
    workflow,
    "/downloads/cli#github-actions",
  ],
  [
    "sdk",
    "JavaScript & TypeScript",
    "Node.js 20+ · ESM / CJS",
    "Local SDK",
    "Install the archive, then compare a previous response with a candidate. Type declarations are included.",
    "npm install --ignore-scripts ./" +
      extras.sdk.name +
      "\nnode -e \"const {compare}=require('driftmap-sdk-local'); console.log(compare({id:1,currency:'USD'},{id:1}).summary)\"",
    "/docs/sdk/javascript",
  ],
  [
    "python",
    "Python",
    "Python 3.10+ · Node.js 20+",
    "Local wheel",
    "Install the CLI archive first for offline comparisons. Install the wheel, then run the example in Python.",
    "python -m pip install ./" +
      extras.python.name +
      "\n\nfrom driftmap import compare\nprint(compare('{\"id\":1,\"currency\":\"USD\"}', '{\"id\":1}', cli='node_modules/driftmap-cli/dist/cli.js')['summary'])",
    "/docs/sdk/python",
  ],
  [
    "openapi",
    "OpenAPI",
    "3.0 / 3.1 · JSON or YAML",
    "Example spec",
    "Install the CLI archive. Copy v1.yaml to v2.yaml and change the id type from integer to string to review a schema change.",
    "npx --no-install driftmap diff v1.yaml v2.yaml",
    "/docs/cli",
  ],
  [
    "postman",
    "Postman",
    "Collection v2.1 · JSON",
    "Example collection",
    "Use the local JavaScript SDK. Export a collection with saved JSON examples. This checks inferred response shapes without running requests or scripts.",
    "node -e \"const {infer}=require('driftmap-sdk-local'); console.log(infer(require('./orders.postman_collection.json')).operations.length)\"",
    "/docs/integrations",
  ],
] as const;
const assets = { ...manifest, ...extras };
export function Catalog({ full = false }: { full?: boolean }) {
  return (
    <section id="catalog">
      <div className="catalog-heading">
        <h2>Developer tools</h2>
        {!full && (
          <Link className="dl-guide" href="/integrations">
            All integrations <ArrowUpRight size={15} />
          </Link>
        )}
      </div>
      <p>
        Choose a tool for setup instructions, an example and its SHA-256
        checksum. Desktop packages target Windows, macOS and Linux.
      </p>
      <div className="catalog-list">
        {items.map(
          ([id, title, platform, status, description, example, guide]) => {
            const file = assets[id];
            return (
              <details key={id} id={"tool-" + id} open={full && id === "cli"}>
                <summary>
                  <span>{title}</span>
                  <code>{platform}</code>
                  <small>
                    {status} · {file.version.slice(0, 8)}
                  </small>
                </summary>
                <div className="catalog-body">
                  <div>
                    <p>{description}</p>
                    <div className="dl-actions">
                      <a
                        className="dl-primary"
                        download={file.name.split("/").pop()}
                        href={"/downloads/" + file.name}
                      >
                        <Download size={15} aria-hidden />
                        Download {file.name.split(".").pop()?.toUpperCase()}
                      </a>
                      <Link className="dl-guide" href={guide}>
                        {title} guide <ArrowUpRight size={15} />
                      </Link>
                    </div>
                    <p>SHA-256</p>
                    <code>{file.sha256}</code>
                  </div>
                  <div>
                    <CopyLine label={title + " example"} value={example} />
                  </div>
                </div>
              </details>
            );
          },
        )}
      </div>
      <div className="dl-actions">
        <span>Order examples</span>
        {["old.json", "new.json"].map((file) => (
          <a
            key={file}
            download
            className="dl-guide"
            href={"/downloads/examples/" + file}
          >
            {file} <Download size={14} />
          </a>
        ))}
        <a download className="dl-guide" href="/downloads/INTEGRATIONS.sha256">
          Integration checksums
        </a>
      </div>
    </section>
  );
}
