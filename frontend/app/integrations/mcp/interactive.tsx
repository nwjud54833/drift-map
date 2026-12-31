"use client";
import { useState } from "react";
import { Terminal, CircleCheck, CircleAlert } from "lucide-react";
import type { ReportChange } from "@/lib/developer/engine";
import { CopyLine } from "../../downloads/interactive";

type Scenario = {
  label: string;
  candidate: string;
  count: number;
  change: ReportChange | null;
};
export function Example({
  baseline,
  examples,
}: {
  baseline: string;
  examples: Scenario[];
}) {
  const [index, setIndex] = useState(0);
  const { change, count, candidate } = examples[index];
  return (
    <div>
      <div className="mcp-terminal">
        <div className="mcp-head">
          <Terminal size={17} aria-hidden />
          detect_breaking_changes
        </div>
        <div
          className="mcp-options"
          role="group"
          aria-label="Synthetic order response"
        >
          {examples.map(({ label }, i) => (
            <button
              type="button"
              key={label}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mcp-code">
          <span>Baseline</span>
          <code>{baseline}</code>
          <span>Candidate</span>
          <code>{candidate}</code>
        </div>
        <div className="mcp-result" role="status" aria-atomic="true">
          {change ? (
            <>
              <b>
                <CircleAlert size={16} aria-hidden />
                {count} breaking
              </b>
              <code>
                {change.pointer} · {change.before} → {change.after}
              </code>
            </>
          ) : (
            <>
              <b className="mcp-clear">
                <CircleCheck size={16} aria-hidden />0 breaking
              </b>
              <code>No structural changes</code>
            </>
          )}
        </div>
      </div>
      <p className="mcp-caption">
        Synthetic order responses · DriftMap engine results
      </p>
    </div>
  );
}

const script = "/absolute/project/node_modules/driftmap-mcp/dist/server.js";
const local = { command: "node", args: [script] };
const openCode = { type: "local", command: ["node", script] };
const configs = [
  [
    "Claude Code",
    "Run in your project",
    'claude mcp add --transport stdio driftmap -- node "' + script + '"',
  ],
  ["Cursor", ".cursor/mcp.json", { mcpServers: { driftmap: local } }],
  ["OpenCode", "opencode.json · v1", { mcp: { driftmap: openCode } }],
  [
    "OpenCode v2",
    "opencode.jsonc · v2",
    { mcp: { servers: { driftmap: openCode } } },
  ],
  [
    "Codex",
    "~/.codex/config.toml",
    '[mcp_servers.driftmap]\ncommand = "node"\nargs = ["' + script + '"]',
  ],
  [
    "VS Code",
    ".vscode/mcp.json",
    { servers: { driftmap: { type: "stdio", ...local } } },
  ],
] as const;
export function Config() {
  const [index, setIndex] = useState(0);
  const [client, file, config] = configs[index];
  return (
    <>
      <div className="mcp-options" role="group" aria-label="MCP client">
        {configs.map(([name], i) => (
          <button
            type="button"
            key={name}
            aria-pressed={i === index}
            onClick={() => setIndex(i)}
          >
            {name}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        <p>
          <code>{file}</code>
        </p>
        <CopyLine
          key={client}
          value={
            typeof config === "string"
              ? config
              : JSON.stringify(config, null, 2)
          }
          label={client + " configuration"}
        />
      </div>
      <p>
        Restart your client and approve the local server.{" "}
        {client === "Claude Code"
          ? "Run claude mcp list."
          : client === "Cursor"
            ? "Open Cursor Settings and check the MCP server list."
            : client === "Codex"
              ? "Run codex mcp list, then open /mcp in a session."
              : client === "VS Code"
                ? "Run MCP: List Servers and start driftmap."
                : "Run opencode mcp list."}{" "}
        Check that all eight tools appear in your client.
      </p>
    </>
  );
}
