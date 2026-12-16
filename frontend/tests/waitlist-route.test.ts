import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
const countMock = vi.hoisted(() => vi.fn());
const userFindUniqueMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/saas/admin-read",()=>({adminRead:async()=>null}));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: { findUnique: userFindUniqueMock },
    earlyAccessRequest: { count: countMock },
  },
}));

import { GET } from "@/app/api/v1/waitlist/route";

beforeEach(() => {
  vi.stubEnv("DRIFTMAP_ADMIN_EMAILS", "admin@driftmap.in,ops@driftmap.in");
  vi.clearAllMocks();
  userFindUniqueMock.mockResolvedValue({
    id: "admin-1",
    email: "admin@driftmap.in",
    emailVerified: new Date("2026-11-01T00:00:00.000Z"),
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("GET waitlist admin summary", () => {
  it("returns 401 when unauthenticated", async () => {
    authMock.mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(401);
    expect(userFindUniqueMock).not.toHaveBeenCalled();
    expect(countMock).not.toHaveBeenCalled();
  });

  it("returns only an aggregate count to a verified allowlisted admin", async () => {
    authMock.mockResolvedValue({ user: { id: "admin-1", email: "ADMIN@driftmap.in" } });
    countMock.mockResolvedValue(42);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ waitlist: { count: 42 } });
  });

  it("does not query or expose waitlist details to non-admins", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1", email: "visitor@example.com" } });
    const response = await GET();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Admin access is required." });
    expect(userFindUniqueMock).not.toHaveBeenCalled();
    expect(countMock).not.toHaveBeenCalled();
  });

  it("denies allowlisted admins whose email is unverified in Prisma", async () => {
    authMock.mockResolvedValue({ user: { id: "admin-1", email: "admin@driftmap.in" } });
    userFindUniqueMock.mockResolvedValue({ id: "admin-1", email: "admin@driftmap.in", emailVerified: null });
    const response = await GET();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Admin access is required." });
    expect(countMock).not.toHaveBeenCalled();
  });
});
