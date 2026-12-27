import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../../next.config";

afterEach(() => vi.unstubAllEnvs());

describe("application security headers", () => {
  it("disables X-Powered-By and applies browser hardening headers to all routes", async () => {
    expect(config.poweredByHeader).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    const rules = await config.headers?.();
    expect(rules).toHaveLength(1);
    expect(rules?.[0].source).toBe("/:path*");
    expect(rules?.[0].headers).toEqual(expect.arrayContaining([
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=()" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    ]));
    // Referrer-Policy is scoped per route in middleware. A global rule in
    // next.config.ts overrode the page-specific /auth/developer rule at runtime.
    expect(rules?.[0].headers?.some((h) => h.key.toLowerCase() === "referrer-policy")).toBe(false);
  });
});
