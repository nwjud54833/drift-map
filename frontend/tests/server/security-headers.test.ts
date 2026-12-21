import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../../next.config";

afterEach(() => vi.unstubAllEnvs());

describe("application security headers", () => {
  it("disables X-Powered-By and applies browser hardening headers to all routes", async () => {
    expect(config.poweredByHeader).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    const rules = await config.headers?.();
    expect(rules).toHaveLength(3);
    expect(rules?.[0].source).toBe("/:path*");
    expect(rules?.[0].headers).toEqual(expect.arrayContaining([
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=()" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    ]));
    expect(rules?.[1]).toEqual({
      source: "/api/developer/:path*",
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    });
    expect(rules?.[2]).toEqual({
      source: "/auth/developer",
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    });
  });
});
