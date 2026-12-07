import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "unauthenticated" }),
}));

import { DriftMapLogo } from "@/components/brand/driftmap-logo";
import { SiteHeader } from "@/components/driftmap/site-header";
import { LandingV4 } from "@/components/driftmap/landing-v4";
import { AuthPage } from "@/components/auth/auth-page";

describe("Cartographic Shift DriftMap logo & favicons", () => {
  it("renders a transparent isometric SVG with cyan-to-magenta path, cyan pin, and no background box", () => {
    const html = renderToStaticMarkup(
      <DriftMapLogo size={36} className="custom-mark" title="DriftMap emblem" />,
    );

    expect(html).toContain("<svg");
    expect(html).toContain('width="36"');
    expect(html).toContain('height="36"');
    expect(html).toContain('class="custom-mark"');
    expect(html).toContain('aria-label="DriftMap emblem"');
    expect(html).toContain("#22D3EE");
    expect(html).toContain("#A855F7");
    expect(html).toContain("#EC4899");
    expect(html).not.toContain("<rect");
  });

  it("assigns distinct SVG gradient IDs when multiple logos render on the same page", () => {
    const html = renderToStaticMarkup(
      <div>
        <DriftMapLogo size={24} />
        <DriftMapLogo size={32} />
      </div>,
    );

    const tileIds = [...html.matchAll(/id="(dm-tile-top-[^"]+)"/g)].map((match) => match[1]);
    expect(tileIds).toHaveLength(2);
    expect(new Set(tileIds).size).toBe(2);
  });

  it("uses DriftMapLogo across SiteHeader, LandingV4, and AuthPage without legacy box marks", () => {
    const headerHtml = renderToStaticMarkup(<SiteHeader />);
    expect(headerHtml).toContain("#22D3EE");
    expect(headerHtml).toContain("#EC4899");
    expect(headerHtml).not.toContain("bg-[#111116] border border-white/15");

    const landingHtml = renderToStaticMarkup(<LandingV4 />);
    expect(landingHtml).toContain("#22D3EE");
    expect(landingHtml).not.toContain("#F4786C");

    const authHtml = renderToStaticMarkup(<AuthPage mode="signin" />);
    expect(authHtml).toContain("#22D3EE");
    expect(authHtml).not.toContain("logo-icon-180.png");
    expect(authHtml).not.toContain("auth-brand-icon");
  });

  it("ships transparent Cartographic Shift SVG favicons in app/icon.svg and public/logos/driftmap-icon.svg", () => {
    const appIcon = readFileSync(resolve(process.cwd(), "app/icon.svg"), "utf8");
    const publicIcon = readFileSync(resolve(process.cwd(), "public/logos/driftmap-icon.svg"), "utf8");

    for (const svg of [appIcon, publicIcon]) {
      expect(svg).toContain("<svg");
      expect(svg).toContain("#22D3EE");
      expect(svg).toContain("#A855F7");
      expect(svg).toContain("#EC4899");
      expect(svg).not.toContain("<rect");
      expect(svg).not.toContain("#0B1020");
    }
  });
});
