import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
const userFindUniqueMock = vi.hoisted(() => vi.fn());
const earlyAccessFindUniqueMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/saas/admin-read",()=>({adminRead:async()=>null}));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    adminRole: {findUnique: async()=>({user:{subscription:{suspended:false,status:"active"}}})},
    user: { findUnique: userFindUniqueMock },
    earlyAccessRequest: { findUnique: earlyAccessFindUniqueMock },
  },
}));

import { getAdminEmails, isAdminEmail, requireAdmin } from "@/lib/admin/access";
import { POST as revealPost } from "@/app/api/v1/admin/reveal/route";

describe("admin access control", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DRIFTMAP_ADMIN_EMAILS", " ops@driftmap.in , Admin@DriftMap.in ,, ");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("denies signed-out users with notFound / 404", async () => {
    authMock.mockResolvedValue(null);

    await expect(requireAdmin()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledOnce();

    const apiResult = await requireAdmin({ api: true });
    expect(apiResult.ok).toBe(false);
    if (!apiResult.ok) {
      expect(apiResult.response.status).toBe(404);
    }
  });

  it("denies signed-in non-admin users with notFound / 404", async () => {
    authMock.mockResolvedValue({ user: { id: "u-1", email: "user@example.com" } });

    await expect(requireAdmin()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledOnce();

    const apiResult = await requireAdmin({ api: true });
    expect(apiResult.ok).toBe(false);
    if (!apiResult.ok) {
      expect(apiResult.response.status).toBe(404);
    }
  });

  it("allows mixed-case admin emails with comma/whitespace padding", async () => {
    expect(getAdminEmails()).toEqual(["ops@driftmap.in", "admin@driftmap.in"]);
    expect(isAdminEmail("  ADMIN@DRIFTMAP.IN ")).toBe(true);
    expect(isAdminEmail("visitor@example.com")).toBe(false);
    expect(isAdminEmail(null)).toBe(false);
    expect(isAdminEmail(undefined)).toBe(false);
    expect(isAdminEmail("")).toBe(false);

    authMock.mockResolvedValue({ user: { id: "adm-1", email: " Admin@DriftMap.in " } });
    const principal = await requireAdmin();
    expect(principal).toEqual({ email: "admin@driftmap.in", userId: "adm-1" });
    expect(notFoundMock).not.toHaveBeenCalled();

    const apiResult = await requireAdmin({ api: true });
    expect(apiResult).toMatchObject({ ok: true, email: "admin@driftmap.in", userId: "adm-1" });
  });

  it("denies everyone when DRIFTMAP_ADMIN_EMAILS is empty or unset", async () => {
    vi.stubEnv("DRIFTMAP_ADMIN_EMAILS", "   ,  ");
    expect(getAdminEmails()).toEqual([]);

    authMock.mockResolvedValue({ user: { id: "adm-1", email: "admin@driftmap.in" } });
    await expect(requireAdmin()).rejects.toThrow("NEXT_NOT_FOUND");

    delete process.env.DRIFTMAP_ADMIN_EMAILS;
    expect(getAdminEmails()).toEqual([]);
    const apiResult = await requireAdmin({ api: true });
    expect(apiResult.ok).toBe(false);
    if (!apiResult.ok) expect(apiResult.response.status).toBe(404);
  });

  it("enforces requireAdmin (404) and logs audit entries on POST /api/v1/admin/reveal", async () => {
    authMock.mockResolvedValue(null);
    const unauthRes = await revealPost(
      new Request("https://driftmap.in/api/v1/admin/reveal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetType: "user", id: "u-1" }),
      }),
    );
    expect(unauthRes.status).toBe(404);
    expect(userFindUniqueMock).not.toHaveBeenCalled();

    authMock.mockResolvedValue({ user: { id: "adm-1", email: "admin@driftmap.in" } });
    userFindUniqueMock.mockResolvedValue({ email: "alice.full@example.com" });
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);

    const okRes = await revealPost(
      new Request("https://driftmap.in/api/v1/admin/reveal", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://driftmap.in",
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({ targetType: "user", id: "user-99" }),
      }),
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await okRes.json()).toEqual({ email: "alice.full@example.com" });
    expect(infoSpy).toHaveBeenCalledOnce();
    const logged = JSON.parse(String(infoSpy.mock.calls[0]?.[0]));
    expect(logged).toMatchObject({
      event: "admin.email_reveal",
      actorId: "adm-1",
      targetType: "user",
      targetId: "user-99",
    });
    expect(typeof logged.timestamp).toBe("string");
  });
});
