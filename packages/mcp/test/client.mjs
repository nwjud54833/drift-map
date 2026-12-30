import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
export async function connect(
  entry = fileURLToPath(new URL("../dist/server.js", import.meta.url)),
) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    stderr: "pipe",
    env: {},
  });
  let logs = "";
  transport.stderr.on("data", (b) => {
    logs += b;
  });
  const client = new Client({ name: "driftmap-fixture", version: "1" });
  await client.connect(transport);
  const { tools } = await client.listTools();
  return {
    client,
    pid: transport.pid,
    tools,
    logs: () => logs,
    call: (name, args) => client.callTool({ name, arguments: args }),
  };
}
