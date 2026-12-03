import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/access";
import { AdminPagination } from "@/components/admin/pagination";
import {
  ADMIN_PAGE_ROBOTS,
  formatUtcTimestamp,
  maskEmail,
  parseAdminPagination,
} from "@/lib/admin/helpers";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Workspaces · DriftMap",
  robots: ADMIN_PAGE_ROBOTS,
};

export default async function AdminWorkspacesPage({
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

  const [totalCount, workspaces] = await Promise.all([
    prisma.workspace.count(),
    prisma.workspace.findMany({
      select: {
        id: true,
        name: true,
        direction: true,
        updatedAt: true,
        user: { select: { email: true } },
        _count: { select: { snapshots: true } },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take,
      skip,
    }),
  ]);

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Workspaces</h1>
        <p className="font-mono text-xs text-[#9496A1]">
          Workspace metadata only (timestamps in UTC). Snapshot payloads and diff contents are never queried or shown.
        </p>
      </header>

      <div className="rounded-2xl border border-white/[0.08] bg-[#0A0A0D] p-4 space-y-4">
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full min-w-[700px] border-collapse text-left font-mono text-xs">
            <thead className="sticky top-0 z-10 bg-[#0E0E13] text-[10px] uppercase tracking-wider text-[#9496A1] border-b border-white/[0.08]">
              <tr>
                <th className="py-2.5 px-3">Workspace name</th>
                <th className="py-2.5 px-3">Owner email (masked)</th>
                <th className="py-2.5 px-3">Direction</th>
                <th className="py-2.5 px-3 text-right">Snapshots</th>
                <th className="py-2.5 px-3">Last updated (UTC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {workspaces.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#5E606E]">
                    No workspaces created yet.
                  </td>
                </tr>
              ) : (
                workspaces.map((workspace) => (
                  <tr key={workspace.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-3 text-white">{workspace.name}</td>
                    <td className="py-2.5 px-3 text-[#D4D4DA]">
                      {maskEmail(workspace.user.email) || "—"}
                    </td>
                    <td className="py-2.5 px-3 text-[#9496A1]">{workspace.direction}</td>
                    <td className="py-2.5 px-3 text-right text-white tabular-nums">
                      {workspace._count.snapshots}
                    </td>
                    <td className="py-2.5 px-3 text-[#D4D4DA]">
                      {formatUtcTimestamp(workspace.updatedAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <AdminPagination
          basePath="/admin/workspaces"
          page={page}
          pageSize={pageSize}
          totalCount={totalCount}
        />
      </div>
    </div>
  );
}
