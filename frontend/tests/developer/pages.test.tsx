import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import DocsIndexPage from "@/app/docs/page";
import DocsPlaygroundPage from "@/app/docs/playground/page";
import DocsApiReferencePage from "@/app/docs/api-reference/page";
import DocsIntegrationsPage from "@/app/docs/integrations/page";
import { DocArticleView } from "@/components/developer/doc-article-view";
import { DocsShell } from "@/components/developer/docs-shell";
import { ACTION_PIN_SHA, findDocArticle } from "@/lib/developer/docs-content";

vi.mock("next/navigation", () => ({
  usePathname: () => "/docs",
}));

describe("developer docs pages SSR", () => {
  it("renders the Docs index and shell with quick links and search", () => {
    const html = renderToStaticMarkup(
      <DocsShell>
        <DocsIndexPage />
      </DocsShell>,
    );
    expect(html).toContain("Introduction to DriftMap");
    expect(html).toContain("Search 59 guides");
    expect(html).toContain("/docs/playground");
    expect(html).toContain("/docs/api-reference");
    expect(html).toContain("/docs/integrations");
  });

  it("renders Playground, API Reference, Integrations, and SDK guides", () => {
    const playground = renderToStaticMarkup(<DocsPlaygroundPage />);
    expect(playground).toContain("Contract Diff Playground");
    expect(playground).toContain("Payment webhook");

    const apiRef = renderToStaticMarkup(<DocsApiReferencePage />);
    expect(apiRef).toContain("Synthetic explorer only");
    expect(apiRef).toContain("/api/v1/workspaces/{workspaceId}/baseline");
    expect(apiRef).toContain("/developer/openapi.json");
    expect(apiRef).toContain("<code");
    expect(apiRef).not.toContain("`Authorization: Bearer");
    expect(apiRef).not.toContain("`documentBytes`");

    const integrations = renderToStaticMarkup(<DocsIntegrationsPage />);
    expect(integrations).toContain(ACTION_PIN_SHA);
    expect(integrations).toContain("GitLab CI");
    expect(integrations).toContain("Slack");

    const jsDoc = findDocArticle("sdk/javascript");
    const pyDoc = findDocArticle("sdk/python");
    expect(jsDoc && renderToStaticMarkup(<DocArticleView article={jsDoc} />)).toContain("driftmap-sdk-local");
    expect(pyDoc && renderToStaticMarkup(<DocArticleView article={pyDoc} />)).toContain("driftmap-client-local");
  });
});
