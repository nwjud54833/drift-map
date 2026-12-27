import { describe, expect, it, vi } from "vitest";

const authState = { userId: null as string | null };

vi.mock("@/lib/db/prisma", () => ({
  prisma: {},
}));

vi.mock("@/auth", () => ({
  auth: vi.fn(async () => (authState.userId ? { user: { id: authState.userId } } : null)),
}));

vi.mock("@/components/auth/auth-page", () => ({
  AuthPage: (props: { callbackUrl?: string; mode: string }) => props,
}));

import { POST as authorizePost } from "@/app/api/developer/auth/authorize/route";
import { POST as devicePost } from "@/app/api/developer/auth/device/route";
import { POST as revokePost } from "@/app/api/developer/auth/revoke/route";
import { POST as tokenPost } from "@/app/api/developer/auth/token/route";
import { GET as meGet } from "@/app/api/developer/me/route";
import { DELETE as sessionsDelete, GET as sessionsGet } from "@/app/api/developer/sessions/route";
import { POST as tokensPost } from "@/app/api/developer/tokens/route";
import SignInPage from "@/app/signin/page";
import { requireDeveloperToken, resolveUserOrDeveloper } from "@/lib/developer/identity-auth";

describe("developer auth HTTP guardrails", () => {
  it("rejects tokens passed via any query parameter and sets no-store headers", async () => {
    for (const key of ["access_token", "token", "refresh_token", "id_token"]) {
      const res = await requireDeveloperToken(
        new Request(`https://driftmap.in/api/developer/me?${key}=dma_secret1234567890`),
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.response.status).toBe(400);
        expect(res.response.headers.get("cache-control")).toBe("private, no-store");
        expect(res.response.headers.get("referrer-policy")).toBe("no-referrer");
        expect(res.response.headers.get("x-request-id")).toBeTruthy();
      }
    }
  });

  it("rejects unauthenticated requests to /api/developer/me with 401 and no-store", async () => {
    const res = await meGet(new Request("https://driftmap.in/api/developer/me"));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("blocks cross-origin and missing-origin mutations on /api/developer/sessions", async () => {
    const cross = await sessionsDelete(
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
    expect(cross.status).toBe(403);
    expect(cross.headers.get("cache-control")).toBe("private, no-store");

    const missing = await sessionsDelete(
      new Request("https://driftmap.in/api/developer/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientKind: "all" }),
      }),
    );
    expect(missing.status).toBe(403);
  });

  it("requires application/json Content-Type (415) on developer mutation endpoints", async () => {
    const tokenRes = await tokenPost(
      new Request("https://driftmap.in/api/developer/auth/token", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "{}",
      }),
    );
    expect(tokenRes.status).toBe(415);

    const deviceRes = await devicePost(
      new Request("https://driftmap.in/api/developer/auth/device", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "client_id=cli",
      }),
    );
    expect(deviceRes.status).toBe(415);

    authState.userId = "user-1";
    try {
      const sameOrigin = {
        Origin: "https://driftmap.in",
        "Sec-Fetch-Site": "same-origin",
        "Content-Type": "text/plain",
      };
      expect(
        (
          await authorizePost(
            new Request("https://driftmap.in/api/developer/auth/authorize", {
              method: "POST",
              headers: sameOrigin,
              body: "{}",
            }),
          )
        ).status,
      ).toBe(415);
      expect(
        (
          await tokensPost(
            new Request("https://driftmap.in/api/developer/tokens", {
              method: "POST",
              headers: sameOrigin,
              body: "{}",
            }),
          )
        ).status,
      ).toBe(415);
      expect(
        (
          await sessionsDelete(
            new Request("https://driftmap.in/api/developer/sessions", {
              method: "DELETE",
              headers: sameOrigin,
              body: "{}",
            }),
          )
        ).status,
      ).toBe(415);
    } finally {
      authState.userId = null;
    }
  });

  it("rejects oversized (413) and malformed JSON (400) bodies before database access", async () => {
    const huge = JSON.stringify({ grant_type: "refresh_token", refresh_token: "a".repeat(20_000) });
    for (const handler of [tokenPost, devicePost, revokePost]) {
      const res = await handler(
        new Request("https://driftmap.in/api/developer/auth/endpoint", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Content-Length": String(huge.length) },
          body: huge,
        }),
      );
      expect(res.status).toBe(413);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    }

    for (const handler of [tokenPost, devicePost, revokePost]) {
      const res = await handler(
        new Request("https://driftmap.in/api/developer/auth/endpoint", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{not-json",
        }),
      );
      expect(res.status).toBe(400);
    }
  });

  it("denies PAT enumeration on GET /api/developer/sessions and propagates X-Request-Id", async () => {
    const res = await sessionsGet(
      new Request("https://driftmap.in/api/developer/sessions", {
        headers: {
          Authorization: "Bearer dmp_patTokenValue1234567890",
          "X-Request-Id": "req_12345678",
        },
      }),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("x-request-id")).toBe("req_12345678");
  });

  it("does not fall back to browser cookies when an explicit Authorization header is malformed", async () => {
    authState.userId = "user-with-cookie";
    try {
      const res = await resolveUserOrDeveloper(
        new Request("https://driftmap.in/api/developer/sessions", {
          headers: { Authorization: "Bearer invalid_short" },
        }),
        ["profile:read"],
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.response.status).toBe(401);
    } finally {
      authState.userId = null;
    }
  });

  it("allowlists SignInPage callbackUrl strictly to prevent open redirects", async () => {
    const okAccess = (await SignInPage({
      searchParams: Promise.resolve({ callbackUrl: "/settings/developer-access" }),
    })) as unknown as { props: { callbackUrl?: string } };
    expect(okAccess.props.callbackUrl).toBe("/settings/developer-access");

    const okDev = (await SignInPage({
      searchParams: Promise.resolve({ callbackUrl: "/auth/developer?client_id=cli&state=abc123" }),
    })) as unknown as { props: { callbackUrl?: string } };
    expect(okDev.props.callbackUrl).toBe("/auth/developer?client_id=cli&state=abc123");

    for (const evil of [
      "https://evil.example/auth/developer",
      "//evil.example/auth/developer",
      "/\\evil.example",
      "/auth/developer-evil",
      "/workbench",
      "/auth/developer?" + "a".repeat(1100),
    ]) {
      const res = (await SignInPage({
        searchParams: Promise.resolve({ callbackUrl: evil }),
      })) as unknown as { props: { callbackUrl?: string } };
      expect(res.props.callbackUrl).toBeUndefined();
    }
  });
});
