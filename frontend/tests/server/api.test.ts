import { beforeEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));

import {
  MAX_API_BODY_BYTES,
  readJsonBody,
  requireAuthenticatedMutation,
  requireJsonContentType,
  requireSameOrigin,
} from "@/lib/server/api";

beforeEach(() => { vi.clearAllMocks(); });

describe("API JSON body limits", () => {
  it("parses a bounded JSON body", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Orders" }),
    });

    await expect(readJsonBody(request)).resolves.toEqual({ name: "Orders" });
  });

  it("stops reading an oversized streamed body even without Content-Length", async () => {
    let cancelled = false;
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(pulls === 1 ? MAX_API_BODY_BYTES : 1));
      },
      cancel() { cancelled = true; },
    });
    const request = { headers: new Headers(), body } as Request;

    await expect(readJsonBody(request)).rejects.toThrow("Request body is too large.");
    expect(pulls).toBe(2);
    expect(cancelled).toBe(true);
  });
});

describe("mutation CSRF and Content-Type guards", () => {
  it("accepts JSON parameters but rejects other media types with a JSON prefix", () => {
    const check = (type: string) => requireJsonContentType(new Request("https://driftmap.in/api", {
      headers: { "content-type": type },
    }));
    expect(check("Application/JSON; charset=utf-8")).toBeNull();
    expect(check("application/json-seq")?.status).toBe(415);
  });

  it("rejects mismatched Origin, malformed null Origin, and cross-site Sec-Fetch-Site", () => {
    expect(requireSameOrigin(new Request("https://driftmap.in/api/v1/workspaces", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    }))?.status).toBe(403);

    expect(requireSameOrigin(new Request("https://driftmap.in/api/v1/workspaces", {
      method: "POST",
      headers: { origin: "null" },
    }))?.status).toBe(403);

    expect(requireSameOrigin(new Request("https://driftmap.in/api/v1/workspaces", {
      method: "POST",
      headers: { "sec-fetch-site": "cross-site" },
    }))?.status).toBe(403);

    expect(requireSameOrigin(new Request("https://driftmap.in/api/v1/workspaces", {
      method: "POST",
      headers: { "sec-fetch-site": "same-site" },
    }))?.status).toBe(403);
  });

  it("allows matching same-origin and non-browser requests without Sec-Fetch-Site/Origin", () => {
    expect(requireSameOrigin(new Request("https://driftmap.in/api/v1/workspaces", {
      method: "POST",
      headers: { origin: "https://driftmap.in", "sec-fetch-site": "same-origin" },
    }))).toBeNull();

    expect(requireSameOrigin(new Request("https://driftmap.in/api/v1/workspaces", {
      method: "POST",
    }))).toBeNull();
  });

  it("accepts exact operator-configured AUTH_URL origin behind a reverse proxy while blocking foreign origins", () => {
    const prev = process.env.AUTH_URL;
    try {
      process.env.AUTH_URL = "https://driftmap.in";
      expect(requireSameOrigin(new Request("http://0.0.0.0:8080/api/v1/workspaces", {
        method: "POST",
        headers: { origin: "https://driftmap.in", "sec-fetch-site": "same-origin" },
      }))).toBeNull();
      expect(requireSameOrigin(new Request("http://0.0.0.0:8080/api/v1/workspaces", {
        method: "POST",
        headers: { origin: "https://evil.example", "sec-fetch-site": "same-origin" },
      }))?.status).toBe(403);
    } finally {
      if (prev === undefined) delete process.env.AUTH_URL;
      else process.env.AUTH_URL = prev;
    }
  });

  it("enforces application/json when a JSON body is expected", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } });

    expect(requireJsonContentType(new Request("https://driftmap.in/api/v1/workspaces", {
      method: "POST",
      headers: { "content-type": "text/plain" },
    }))?.status).toBe(415);

    const missingContentType = await requireAuthenticatedMutation(
      new Request("https://driftmap.in/api/v1/workspaces", {
        method: "POST",
        body: "{}",
      }),
      { expectJsonBody: true },
    );
    expect(missingContentType.ok).toBe(false);
    if (!missingContentType.ok) expect(missingContentType.response.status).toBe(415);

    const deleteWithoutBody = await requireAuthenticatedMutation(
      new Request("https://driftmap.in/api/v1/workspaces/id", {
        method: "DELETE",
        headers: { origin: "https://driftmap.in" },
      }),
    );
    expect(deleteWithoutBody).toEqual({ ok: true, userId: "user-1" });
  });
});
