import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const useSessionMock = vi.hoisted(() => vi.fn());
const signOutMock = vi.hoisted(() => vi.fn());
const usePathnameMock = vi.hoisted(() => vi.fn(() => "/downloads"));

vi.mock("next-auth/react", () => ({
  useSession: useSessionMock,
  signOut: signOutMock,
}));

vi.mock("next/navigation", () => ({
  usePathname: usePathnameMock,
}));

import { SiteHeader } from "@/components/driftmap/site-header";
import { SiteFooter } from "@/components/driftmap/landing-v4";

describe("Downloads navigation integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSessionMock.mockReturnValue({ data: null, status: "unauthenticated" });
    usePathnameMock.mockReturnValue("/downloads");
  });

  it("places Downloads immediately after Pricing in desktop navigation with all three dropdown links", () => {
    const html = renderToStaticMarkup(<SiteHeader />);
    const navMatch = html.match(/<nav class="dm-switch"[^>]*>([\s\S]*?)<\/nav>/);
    expect(navMatch).not.toBeNull();
    const nav = navMatch![1];

    const positions = [
      nav.indexOf("Home</a>"),
      nav.indexOf(">Workbench</span></a>"),
      nav.indexOf(">Docs</a>"),
      nav.indexOf(">Pricing</a>"),
      nav.indexOf(">Downloads"),
    ];
    for (const pos of positions) expect(pos).toBeGreaterThan(-1);
    for (let i = 1; i < positions.length; i++) {
      expect(positions[i]).toBeGreaterThan(positions[i - 1]);
    }

    expect(nav).toContain('href="/downloads/vscode"');
    expect(nav).toContain("VS Code Extension");
    expect(nav).toContain('href="/downloads/cli"');
    expect(nav).toContain("Command Line Interface");
    expect(nav).toContain('href="/downloads"');
    expect(nav).toContain("All Downloads");
    expect(nav).toContain('aria-current="page"');
    expect(html).toContain('class="dm-mobile-downloads"');
  });

  it("links Downloads from the footer and preserves the Sell Micro SaaS backlink when enabled", () => {
    const previous = process.env.NEXT_PUBLIC_SHOW_LISTING_LINK;
    process.env.NEXT_PUBLIC_SHOW_LISTING_LINK = "on";
    try {
      const html = renderToStaticMarkup(
        <SiteFooter onOpenWorkbench={() => undefined} onLaunchGraph={() => undefined} />,
      );
      expect(html).toContain('href="/downloads"');
      expect(html).toContain(">Downloads</a>");
      expect(html).toContain("https://sellmicrosaas.com/listing/https-driftmap-in-saas/");
      expect(html).toContain("Listed on Sell Micro SaaS");
    } finally {
      if (previous === undefined) delete process.env.NEXT_PUBLIC_SHOW_LISTING_LINK;
      else process.env.NEXT_PUBLIC_SHOW_LISTING_LINK = previous;
    }
  });
});
