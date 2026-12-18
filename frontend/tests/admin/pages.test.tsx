import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const authMock = vi.hoisted(() => vi.fn());
const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
const prismaMock = vi.hoisted(() => ({
  adminRole: {findUnique: async()=>({user:{subscription:{status:"active",suspended:false}}})},
  user: { count: vi.fn(), findMany: vi.fn() },
  workspace: { count: vi.fn(), findMany: vi.fn() },
  contractSnapshot: { count: vi.fn() },
  contractDiff: { count: vi.fn() },
  earlyAccessRequest: { count: vi.fn(), findMany: vi.fn() },
  userProfile: { count: vi.fn() },
  $queryRaw: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/saas/ledger", () => ({
  inTransaction: (work: (tx: typeof prismaMock) => unknown) => work(prismaMock),
}));

import AdminLayout, { metadata as layoutMetadata } from "@/app/admin/layout";
import AdminOverviewPage, { metadata as overviewMetadata } from "@/app/admin/page";
import AdminUsersPage, { metadata as usersMetadata } from "@/app/admin/users/page";
import AdminWorkspacesPage, { metadata as workspacesMetadata } from "@/app/admin/workspaces/page";
import AdminEarlyAccessPage, { metadata as earlyAccessMetadata } from "@/app/admin/early-access/page";
import AdminHealthPage, { metadata as healthMetadata } from "@/app/admin/health/page";
import AdminAnalyticsPage, { metadata as analyticsMetadata } from "@/app/admin/analytics/page";

describe("read-only admin pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DRIFTMAP_ADMIN_EMAILS", "admin@driftmap.in");
    authMock.mockResolvedValue({ user: { id: "adm-1", email: "admin@driftmap.in" } });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sets noindex/nofollow robots metadata on admin layout and every admin page", () => {
    for (const meta of [
      layoutMetadata,
      overviewMetadata,
      usersMetadata,
      workspacesMetadata,
      earlyAccessMetadata,
      healthMetadata,
      analyticsMetadata,
    ]) {
      expect(meta.robots).toEqual({ index: false, follow: false });
    }
  });

  it("renders AdminLayout with all 7 navigation links after calling requireAdmin", async () => {
    const html = renderToStaticMarkup(await AdminLayout({ children: <div>Child content</div> }));
    expect(notFoundMock).not.toHaveBeenCalled();
    for (const label of ["Overview", "Subscriptions", "Users", "Workspaces", "Early access", "Health", "Analytics"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("a***@driftmap.in");
    expect(html).not.toContain("admin@driftmap.in");
  });

  it("enforces requireAdmin, caps take <= 50, and masks user emails on /admin/users", async () => {
    prismaMock.user.count.mockResolvedValue(1);
    prismaMock.user.findMany.mockResolvedValue([
      {
        id: "user-1",
        name: "Alice",
        email: "alice.secret@example.com",
        surveyCompleted: true,
        _count: { workspaces: 2 },
        workspaces: [{ updatedAt: new Date("2026-12-01T10:00:00.000Z") }],
      },
    ]);

    const html = renderToStaticMarkup(
      await AdminUsersPage({
        searchParams: Promise.resolve({ page: "1", pageSize: "250", q: "alice" }),
      }),
    );

    expect(authMock).toHaveBeenCalledOnce();
    const call = prismaMock.user.findMany.mock.calls[0]?.[0];
    expect(call.take).toBeLessThanOrEqual(50);
    expect(call.take).toBe(50);
    expect(call.skip).toBe(0);
    expect(html).toContain("a***@example.com");
    expect(html).toContain("Unknown date");
    expect(html).not.toContain("alice.secret");
    expect(html).not.toContain("alice.secret@example.com");

    authMock.mockResolvedValue(null);
    prismaMock.user.findMany.mockClear();
    await expect(AdminUsersPage({})).rejects.toThrow("NEXT_NOT_FOUND");
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });

  it("enforces requireAdmin, caps take <= 50, and masks owner emails on /admin/workspaces", async () => {
    prismaMock.workspace.count.mockResolvedValue(1);
    prismaMock.workspace.findMany.mockResolvedValue([
      {
        id: "ws-1",
        name: "Orders API",
        direction: "response",
        updatedAt: new Date("2026-12-02T12:00:00.000Z"),
        user: { email: "bob.private@company.io" },
        _count: { snapshots: 4 },
      },
    ]);

    const html = renderToStaticMarkup(
      await AdminWorkspacesPage({ searchParams: Promise.resolve({ pageSize: "999" }) }),
    );

    expect(authMock).toHaveBeenCalledOnce();
    const call = prismaMock.workspace.findMany.mock.calls[0]?.[0];
    expect(call.take).toBeLessThanOrEqual(50);
    expect(call.take).toBe(50);
    expect(html).toContain("Orders API");
    expect(html).toContain("b***@company.io");
    expect(html).not.toContain("bob.private");
    expect(html).not.toContain("bob.private@company.io");

    authMock.mockResolvedValue({ user: { id: "u", email: "nonadmin@example.com" } });
    prismaMock.workspace.findMany.mockClear();
    await expect(AdminWorkspacesPage({})).rejects.toThrow("NEXT_NOT_FOUND");
    expect(prismaMock.workspace.findMany).not.toHaveBeenCalled();
  });

  it("enforces requireAdmin, caps take <= 50, and masks emails on /admin/early-access", async () => {
    prismaMock.earlyAccessRequest.count.mockResolvedValue(1);
    prismaMock.earlyAccessRequest.findMany.mockResolvedValue([
      {
        id: "ea-1",
        email: "charlie.lead@startup.dev",
        githubOrg: "startup",
        repositoryCount: 5,
        createdAt: new Date("2026-12-03T08:00:00.000Z"),
      },
    ]);

    const html = renderToStaticMarkup(
      await AdminEarlyAccessPage({ searchParams: Promise.resolve({ pageSize: "100" }) }),
    );

    expect(authMock).toHaveBeenCalledOnce();
    const call = prismaMock.earlyAccessRequest.findMany.mock.calls[0]?.[0];
    expect(call.take).toBeLessThanOrEqual(50);
    expect(call.take).toBe(50);
    expect(html).toContain("c***@startup.dev");
    expect(html).not.toContain("charlie.lead");
    expect(html).not.toContain("charlie.lead@startup.dev");

    prismaMock.earlyAccessRequest.count.mockResolvedValue(0);
    prismaMock.earlyAccessRequest.findMany.mockResolvedValue([]);
    const emptyHtml = renderToStaticMarkup(await AdminEarlyAccessPage({}));
    expect(emptyHtml).toContain("No early-access requests yet.");
  });

  it("reports only SET / NOT SET for env vars and never leaks secret values on /admin/health", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://user:secret-value-123@localhost/db");
    vi.stubEnv("AUTH_SECRET", "secret-value-123");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abcdef1234567890");
    prismaMock.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);

    const html = renderToStaticMarkup(await AdminHealthPage());
    expect(html).toContain("reachable");
    expect(html).toContain("abcdef1");
    expect(html).toContain("DATABASE_URL");
    expect(html).toContain("AUTH_SECRET");
    expect(html).toContain("SET");
    expect(html).toContain("NOT SET");
    expect(html).not.toContain("secret-value-123");
    expect(html).not.toContain("postgres://");

    prismaMock.$queryRaw.mockRejectedValue(new TypeError("secret-value-123 connection refused"));
    const errorHtml = renderToStaticMarkup(await AdminHealthPage());
    expect(errorHtml).toContain("error (TypeError)");
    expect(errorHtml).not.toContain("secret-value-123");
  });

  it("renders UTC notes and registration coverage on /admin and /admin/analytics", async () => {
    prismaMock.user.count.mockResolvedValue(10);
    prismaMock.workspace.count.mockResolvedValue(4);
    prismaMock.contractSnapshot.count.mockResolvedValue(12);
    prismaMock.contractDiff.count.mockResolvedValue(6);
    prismaMock.earlyAccessRequest.count.mockResolvedValue(3);
    prismaMock.userProfile.count.mockResolvedValue(2);
    prismaMock.$queryRaw.mockResolvedValue([]);

    const overviewHtml = renderToStaticMarkup(await AdminOverviewPage());
    expect(overviewHtml).toContain("Only recorded registration dates");
    expect(overviewHtml).toContain("UTC");

    const analyticsHtml = renderToStaticMarkup(await AdminAnalyticsPage());
    expect(analyticsHtml).toContain("Traffic analytics is not enabled in this app.");
    expect(analyticsHtml).toContain("https://vercel.com/analytics");
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(3);
  });
});
