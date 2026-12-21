import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/prisma", () => ({
  prisma: {},
}));

vi.mock("@/auth", () => ({
  auth: vi.fn(async () => null),
}));

import { POST as tokenPost } from "@/app/api/developer/auth/token/route";
import { GET as meGet } from "@/app/api/developer/me/route";
import { DELETE as sessionsDelete } from "@/app/api/developer/sessions/route";
import { requireDeveloperToken } from "@/lib/developer/identity-auth";

describe("developer auth HTTP guardrails", () => {
  it("rejects tokens passed via query parameters and sets no-store headers", async () => {
    const res = await requireDeveloperToken(
      new Request("https://driftmap.in/api/developer/me?access_token=dma_secret1234567890"),
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(400);
      expect(res.response.headers.get("cache-control")).toBe("private, no-store");
      expect(res.response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(res.response.headers.get("x-request-id")).toBeTruthy();
    }
  });

  it("rejects unauthenticated requests to /api/developer/me with 401 and no-store", async () => {
    const res = await meGet(new Request("https://driftmap.in/api/developer/me"));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("blocks cross-origin mutations on /api/developer/sessions", async () => {
    const res = await sessionsDelete(
      new Request("https://driftmap.in/api/developer/sessions", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://attacker.example",
          "Sec-Fetch-Site": "cross-site",
        },
        body: JSON.stringify({ clientKind: "all" }),
      }),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("rejects oversized token bodies before database processing", async () => {
    const huge = JSON.stringify({ grant_type: "refresh_token", refresh_token: "a".repeat(20_000) });
    const req = new Request("https://driftmap.in/api/developer/auth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": String(huge.length) },
      body: huge,
    });
    const res = await tokenPost(req);
    expect(res.status).toBe(413);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});
