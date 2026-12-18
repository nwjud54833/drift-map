import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin/access";
import { AdminPagination } from "@/components/admin/pagination";
import { RevealEmailButton } from "@/components/admin/reveal-email-button";
import {
  ADMIN_PAGE_ROBOTS,
  formatUtcTimestamp,
  maskEmail,
  parseAdminPagination,
  parseAdminSearchQuery,
} from "@/lib/admin/helpers";
import { prisma } from "@/lib/db/prisma";
import { inTransaction } from "@/lib/saas/ledger";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Users · DriftMap",
  robots: ADMIN_PAGE_ROBOTS,
};

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();

  const resolvedParams = (await searchParams) ?? {};
  const { page, pageSize, take, skip } = parseAdminPagination(
    resolvedParams.page,
    resolvedParams.pageSize,
  );
  const query = parseAdminSearchQuery(resolvedParams.q);

  const where = query
    ? { email: { contains: query, mode: "insensitive" as const } }
    : {};

  const [totalCount, users] = await Promise.all([
    prisma.user.count({ where }),
    inTransaction((tx) => tx.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        registeredAt: true,
        surveyCompleted: true,
        _count: { select: { workspaces: true } },
        workspaces: {
          select: { updatedAt: true },
          orderBy: { updatedAt: "desc" },
          take: 1,
        },
      },
      orderBy: [{ email: "asc" }, { id: "asc" }],
      take,
      skip,
    })),
  ]);

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Users</h1>
        <p className="font-mono text-xs text-[#9496A1]">
          Emails are masked by default. Older accounts may have no recorded registration date. Activity shows the latest workspace update in UTC.
        </p>
      </header>

      <form method="GET" action="/admin/users" className="flex flex-wrap items-center gap-2">
        <label htmlFor="admin-user-search" className="sr-only">
          Filter users by email substring
        </label>
        <input
          id="admin-user-search"
          type="search"
          name="q"
          defaultValue={query}
          maxLength={200}
          placeholder="Search by email substring…"
          className="w-full sm:w-80 rounded-lg border border-white/[0.12] bg-[#0A0A0D] px-3 py-2 font-mono text-xs text-white placeholder-[#5E606E] focus:border-white/30 focus:outline-none"
        />
        {pageSize !== 25 && <input type="hidden" name="pageSize" value={String(pageSize)} />}
        <button type="submit" className="btn-geist-primary rounded-lg px-3.5 py-2 text-xs">
          Search
        </button>
        {query && (
          <Link href="/admin/users" className="btn-geist-secondary rounded-lg px-3 py-2 font-mono text-xs">
            Clear
          </Link>
        )}
      </form>

      <div className="rounded-2xl border border-white/[0.08] bg-[#0A0A0D] p-4 space-y-4">
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full min-w-[780px] border-collapse text-left font-mono text-xs">
            <thead className="sticky top-0 z-10 bg-[#0E0E13] text-[10px] uppercase tracking-wider text-[#9496A1] border-b border-white/[0.08]">
              <tr>
                <th className="py-2.5 px-3">Name</th>
                <th className="py-2.5 px-3">Email (masked)</th>
                <th className="py-2.5 px-3">Created date</th>
                <th className="py-2.5 px-3">Last activity</th>
                <th className="py-2.5 px-3 text-right">Workspaces</th>
                <th className="py-2.5 px-3">Onboarding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#5E606E]">
                    {query ? "No users match that email filter." : "No users found yet."}
                  </td>
                </tr>
              ) : (
                users.map((user) => {
                  const masked = maskEmail(user.email);
                  const latestWorkspaceUpdate = user.workspaces[0]?.updatedAt ?? null;
                  return (
                    <tr key={user.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-3 text-white">{user.name ?? "—"}</td>
                      <td className="py-2.5 px-3">
                        <RevealEmailButton
                          targetType="user"
                          targetId={user.id}
                          maskedEmail={masked}
                        />
                      </td>
                      <td className="py-2.5 px-3 text-[#777985]">
                        {user.registeredAt ? formatUtcTimestamp(user.registeredAt) : "Unknown date"}
                      </td>
                      <td className="py-2.5 px-3 text-[#D4D4DA]">
                        {formatUtcTimestamp(latestWorkspaceUpdate)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-white tabular-nums">
                        {user._count.workspaces}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] border ${
                            user.surveyCompleted
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                              : "border-white/[0.12] bg-white/[0.03] text-[#9496A1]"
                          }`}
                        >
                          {user.surveyCompleted ? "Completed" : "Not completed"}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <AdminPagination
          basePath="/admin/users"
          page={page}
          pageSize={pageSize}
          totalCount={totalCount}
          extraParams={query ? { q: query } : undefined}
        />
      </div>
    </div>
  );
}
