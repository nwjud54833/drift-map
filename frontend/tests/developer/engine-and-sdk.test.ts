import { describe, expect, it } from "vitest";
import { DriftError, Workspace, compare, filter, render } from "@/lib/developer/sdk";

const WORKSPACE_ID = "6f9619ff-8b86-4d3a-a5a5-6d2a7e5b6c10";

describe("developer engine and SDK module", () => {
  it("validates custom rule IDs against the shared rule catalog", () => {
    expect(() => compare({ id: 1 }, { id: 1 }, { rules: { RULE_FAKE_ID: "warning" } })).toThrow(DriftError);
    const report = compare(
      { id: 1, currency: "USD" },
      { id: 1 },
      { direction: "response", rules: { RULE_REQUIRED_FIELD_REMOVED: "warning" } },
    );
    expect(report.breaking).toBe(false);
    expect(filter(report, "warning")).toHaveLength(1);
    const markdown = render(report, "markdown");
    expect(markdown).toContain("RULE_REQUIRED_FIELD_REMOVED");
    expect(markdown).toContain("| Severity | Path | Rule | Baseline | Candidate | Explanation |");
  });

  it("enforces HTTPS except loopback and preserves structured HTTP error metadata", async () => {
    expect(() => new Workspace(WORKSPACE_ID, { baseUrl: "http://example.com" })).toThrow(DriftError);
    const ws = new Workspace(WORKSPACE_ID, {
      fetch: async () =>
        new Response(JSON.stringify({ error: "Token revoked", code: "token" }), {
          status: 401,
          headers: { "content-type": "application/json", "retry-after": "5" },
        }),
    });
    await expect(ws.read("abc_123")).rejects.toMatchObject({
      name: "DriftError",
      code: "http",
      status: 401,
      serverCode: "token",
      retryAfter: 5,
    });
  });
});
