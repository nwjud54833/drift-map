import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "unauthenticated" }),
}));

import { AuthPage } from "@/components/auth/auth-page";

describe("sign-in providers", () => {
  it.each(["signin", "signup"] as const)("offers both providers without guest access on %s", (mode) => {
    const html = renderToStaticMarkup(<AuthPage mode={mode} />);

    expect(html).toContain("Continue with Google");
    expect(html).toContain("Continue with GitHub");
    expect(html).not.toContain("Continue locally");
    expect(html).not.toContain('href="/workbench"');
    expect(html).toContain("Local workspaces stay in this browser.");
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/terms"');
    expect(html).not.toContain("End-to-end encrypted in transit");
    expect(html).not.toContain("<150ms");
  });
});
