import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import MCPPage from "@/app/integrations/mcp/page";
import Downloads from "@/app/downloads/page";
it("links to the MCP preview and renders real engine findings with an unpublished install path", () => {
  expect(renderToStaticMarkup(<Downloads />)).toContain(
    'href="/integrations/mcp"',
  );
  const html = renderToStaticMarkup(<MCPPage />);
  expect(html).toContain("1 breaking");
  expect(html).toContain("/currency");
  expect(html).toContain("package is unpublished");
  expect(html).not.toContain("npx driftmap-mcp");
  for (const item of [
    "Claude Code",
    "OpenCode",
    "VS Code",
    "Codex",
    "Cursor",
    "generate_mock",
    "analyze_dependency_impact",
    "check_compatibility_policy",
    "generate_report",
    "detect_breaking_changes",
    "validate_openapi",
    "suggest_compatible_changes",
    "compare_contracts",
  ])
    expect(html).toContain(item);
});
