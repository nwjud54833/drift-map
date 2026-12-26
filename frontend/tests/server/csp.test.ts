import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { config as middlewareConfig, middleware } from "../../middleware";

describe("Content Security Policy", () => {
  it("uses a fresh nonce and restricts executable content to the app", () => {
    const first = middleware(new NextRequest("https://driftmap.test/"));
    const second = middleware(new NextRequest("https://driftmap.test/"));
    const firstPolicy = first.headers.get("Content-Security-Policy");
    const secondPolicy = second.headers.get("Content-Security-Policy");

    expect(firstPolicy).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/]+=*' 'strict-dynamic'/);
    expect(secondPolicy).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/]+=*' 'strict-dynamic'/);
    expect(firstPolicy).not.toBe(secondPolicy);
    expect(firstPolicy).toContain("img-src 'self' data: blob: https://*.googleusercontent.com https://avatars.githubusercontent.com");
    expect(firstPolicy).toContain("object-src 'none'");
    expect(firstPolicy).toContain("base-uri 'self'");
    expect(firstPolicy).toContain("frame-ancestors 'none'");
    expect(firstPolicy).toContain("upgrade-insecure-requests");
    expect(firstPolicy).not.toContain("unsafe-eval");
  });

  it("sets no-referrer on developer auth pages and endpoints only", () => {
    const cases: Array<[string, string]> = [
      ["https://driftmap.test/auth/developer", "no-referrer"],
      ["https://driftmap.test/auth/developer/", "no-referrer"],
      ["https://driftmap.test/api/developer", "no-referrer"],
      ["https://driftmap.test/api/developer/me", "no-referrer"],
      ["https://driftmap.test/api/developer/auth/token", "no-referrer"],
      ["https://driftmap.test/settings/developer-access", "strict-origin-when-cross-origin"],
      ["https://driftmap.test/signin", "strict-origin-when-cross-origin"],
      ["https://driftmap.test/api/health", "strict-origin-when-cross-origin"],
      ["https://driftmap.test/", "strict-origin-when-cross-origin"],
    ];
    for (const [url, expected] of cases) {
      const response = middleware(new NextRequest(url));
      expect(response.headers.get("Referrer-Policy"), url).toBe(expected);
    }
  });

  it("does not exclude legacy spatial HTML from the middleware matcher", () => {
    expect(middlewareConfig.matcher).toEqual(["/((?!_next/static|_next/image|favicon.ico).*)"]);
  });
});
