import Link from "next/link";
import extras from "@/lib/downloads/extras.json";
import { ArrowDown, ArrowUpRight, Cable, ShieldCheck } from "lucide-react";
import { compare } from "@/lib/developer/engine";
import { pageMetadata } from "@/lib/seo/metadata";
import { CopyLine } from "../../downloads/interactive";
import { Config, Example } from "./interactive";

export const metadata = pageMetadata({
  title: "DriftMap MCP Server | Local API Contract Checks",
  description:
    "Compare JSON and OpenAPI contracts with eight local tools for Claude Code, Cursor, OpenCode, Codex and VS Code. Explore the MCP server and setup guide.",
  canonical: "/integrations/mcp",
});
const catalog = [
  [
    "compare_contracts",
    "Compare JSON samples or two OpenAPI documents. Inspect pointers, types, severities and rule IDs.",
  ],
  [
    "detect_breaking_changes",
    "Return breaking findings only, with counts across all four severity levels.",
  ],
  [
    "suggest_compatible_changes",
    "Get a rule-based recommendation for each change. Your files stay untouched.",
  ],
  [
    "check_compatibility_policy",
    "Test a breaking or warning threshold and apply optional rule overrides.",
  ],
  [
    "validate_openapi",
    "Check the supported OpenAPI 3.0 and 3.1 subset. At least one HTTP operation is required.",
  ],
  [
    "generate_mock",
    "Build one JSON example from a supported schema fragment. No mock service is started.",
  ],
  [
    "analyze_dependency_impact",
    "Trace breaking fields through the consumer relationships you supply.",
  ],
  [
    "generate_report",
    "Return a Markdown table with findings and migration guidance.",
  ],
];
const baseline = { id: 42, currency: "USD", total: 19 };
const scenarios = [
  { label: "Remove field", candidate: { id: 42, total: 19 } },
  { label: "Change type", candidate: { ...baseline, total: "19.00" } },
  { label: "Keep shape", candidate: { ...baseline, total: 25 } },
];

export default function MCPPage() {
  const { mcp } = extras;
  const examples = scenarios.map(({ label, candidate }) => {
    const { changes, summary } = compare(baseline, candidate);
    return {
      label,
      candidate: JSON.stringify(candidate),
      count: summary.breaking,
      change: changes[0] ?? null,
    };
  });
  return (
    <main className="dm-downloads mcp-page">
      <header className="mcp-hero">
        <div>
          <div className="dl-label">
            <Cable size={16} aria-hidden />
            Model Context Protocol
          </div>
          <h1>DriftMap MCP</h1>
          <p>
            Catch breaking API changes inside your coding agent. Compare JSON
            and OpenAPI contracts with the same engine as DriftMap Workbench.
          </p>
          <div className="dl-actions">
            <a href="#setup" className="dl-primary">
              Set up locally <ArrowDown size={16} aria-hidden />
            </a>
            <a href="#tools" className="dl-guide">
              Explore 8 tools <ArrowUpRight size={15} aria-hidden />
            </a>
          </div>
        </div>
        <Example baseline={JSON.stringify(baseline)} examples={examples} />
      </header>
      <section id="setup" className="dl-split">
        <div>
          <h2>Install the local preview</h2>
          <p>
            Use Node.js 22.14 or later. From the directory containing the
            reviewed archive, verify its SHA-256 checksum and install it into a
            trusted project.
          </p>
          <p>
            <a
              className="dl-primary"
              href={"/downloads/" + mcp.name}
              download={mcp.name}
            >
              Download MCP {mcp.version}
            </a>
          </p>
          <p>
            SHA-256 <code>{mcp.sha256}</code>
          </p>
          <CopyLine
            label="archive installation"
            value="npm install --ignore-scripts ./driftmap-mcp-0.1.0.tgz"
          />
          <details>
            <summary>Building from a source checkout</summary>
            <p>
              Run these commands from the repository root. Copy the resulting
              archive into your project before installing.
            </p>
            <CopyLine
              label="source build"
              value={"cd packages/mcp\nnpm ci --ignore-scripts\nnpm pack"}
            />
          </details>
          <p>
            The package is unpublished. Use only a reviewed archive or source
            checkout.
          </p>
        </div>
        <div>
          <h2>Connect your agent</h2>
          <p>
            Replace <code>/absolute/project</code> with your project path. On
            Windows, use forward slashes, for example <code>C:/dev/orders</code>
            .
          </p>
          <Config />
        </div>
      </section>
      <section id="tools">
        <h2>Available tools</h2>
        <dl className="mcp-tools">
          {catalog.map(([name, detail]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{detail}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section>
        <h2>Verify your connection</h2>
        <p>
          Open a fresh agent session and try this synthetic review. Expect one
          breaking removal at <code>/currency</code>, then zero violations when
          the field is restored.
        </p>
        <CopyLine
          label="agent review prompt"
          value={
            'Use DriftMap detect_breaking_changes on baseline {"id":42,"currency":"USD"} and candidate {"id":42}. Ask suggest_compatible_changes for guidance. Restore the missing field in memory and run check_compatibility_policy. Show both summaries without editing files.'
          }
        />
        <details>
          <summary>The server is missing or disconnects</summary>
          <p>
            Check the absolute Node executable and script paths. Run{" "}
            <code>node --version</code> and use Node 22.14 or later. A server
            started in the terminal waits silently for protocol messages.
            Restart it in your client.
          </p>
        </details>
        <details>
          <summary>The tool rejects my input</summary>
          <p>
            Send inline JSON strings for both snapshots. Keep them in the same
            format, inline external references and split large documents into
            smaller operations.
          </p>
        </details>
        <details>
          <summary>My comparison timed out</summary>
          <p>
            Wait for active calls to finish. Reduce the input size and retry. If
            a transport frame exceeds 1 MiB, reconnect the server.
          </p>
        </details>
      </section>
      <section className="mcp-privacy">
        <h2>
          <ShieldCheck size={23} aria-hidden /> What stays local
        </h2>
        <p>
          DriftMap MCP runs over standard input and output. It receives inline
          text, never opens contract files or remote references, and needs no
          API key. Each document is limited to 256 KiB and each analysis to four
          seconds.
        </p>
        <p>
          Your agent may send prompts, contracts and tool results to its model
          provider. For sensitive work, use an approved offline client and local
          model. Remove secrets before sharing any sample. Treat names, paths
          and generated examples as untrusted data.
        </p>
      </section>
      <footer>
        <Link href="/downloads">Developer downloads</Link>
        <Link href="/docs/integrations">Integrations</Link>
        <Link href="/privacy">Privacy</Link>
      </footer>
    </main>
  );
}
