import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const useSessionMock = vi.hoisted(() => vi.fn());
const signOutMock = vi.hoisted(() => vi.fn());
const usePathnameMock = vi.hoisted(() => vi.fn(() => "/workbench"));

vi.mock("next-auth/react", () => ({
  useSession: useSessionMock,
  signOut: signOutMock,
}));

vi.mock("next/navigation", () => ({
  usePathname: usePathnameMock,
}));

import { SiteHeader } from "@/components/driftmap/site-header";
import { WorkbenchToolbar } from "@/components/driftmap/workbench-toolbar";

function baseToolbarProps(cloudStatus: string | null) {
  return {
    workspaces: [],
    active: null,
    mode: "local" as const,
    onChangeMode: () => undefined,
    onSelectWorkspace: () => undefined,
    onOpenDrawer: () => undefined,
    onFormatJSON: () => undefined,
    onInferAndCompare: () => undefined,
    streaming: false,
    onToggleStreaming: () => undefined,
    payloadBytes: 0,
    onCopyMarkdown: () => undefined,
    onExportCI: () => undefined,
    onExportJSON: () => undefined,
    onShareReview: () => undefined,
    sharingReview: false,
    pending: false,
    onLoadExampleDiff: () => undefined,
    cloudStatus,
    onSignIn: () => undefined,
  };
}

describe("workbench auth controls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePathnameMock.mockReturnValue("/workbench");
  });

  it("renders a visible Sign in link to /signin and keeps Workbench -> when signed out", () => {
    useSessionMock.mockReturnValue({ data: null, status: "unauthenticated" });

    const html = renderToStaticMarkup(<SiteHeader />);
    expect(html).toContain('href="/signin"');
    expect(html).toContain(">Sign in</a>");
    expect(html).toContain('href="/workbench"');
    expect(html).toContain(">Workbench</span>");
    expect(html).not.toContain("Sign out");
  });

  it("renders the signed-in user email and Sign out button in the workbench header", () => {
    useSessionMock.mockReturnValue({
      data: { user: { id: "user-1", email: "alice@example.com", name: "Alice" } },
      status: "authenticated",
    });

    const html = renderToStaticMarkup(<SiteHeader />);
    expect(html).toContain("alice@example.com");
    for (const href of ["/pricing","/billing#subscription","/billing#usage","/billing","/billing#credentials","/account"])
      expect(html).toContain('href="' + href + '"');
    expect(html).toContain("truncate");
    expect(html).toContain(">Sign out</button>");
    expect(html).not.toContain('href="/signin"');
  });

  it("disables the Cloud toggle and shows a Sign in to use cloud link when signed out", () => {
    const signedOutHtml = renderToStaticMarkup(<WorkbenchToolbar {...baseToolbarProps(null)} />);
    expect(signedOutHtml).toMatch(/<button[^>]*aria-label="Cloud"[^>]*disabled=""[^>]*>/);
    expect(signedOutHtml).toContain('href="/signin"');
    expect(signedOutHtml).toContain(">Sign in to use cloud</a>");

    const signedInHtml = renderToStaticMarkup(
      <WorkbenchToolbar {...baseToolbarProps("alice@example.com")} />,
    );
    expect(signedInHtml).toMatch(/<button type="button" aria-label="Cloud" aria-pressed="false"[^>]*>/);
    expect(signedInHtml).not.toMatch(/<button[^>]*aria-label="Cloud"[^>]*disabled=""[^>]*>/);
    expect(signedInHtml).not.toContain("Sign in to use cloud");
  });
});
