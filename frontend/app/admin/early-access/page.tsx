import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/access";
import { AdminPagination } from "@/components/admin/pagination";
import { RevealEmailButton } from "@/components/admin/reveal-email-button";
import {
  ADMIN_PAGE_ROBOTS,
  formatUtcTimestamp,
  maskEmail,
  parseAdminPagination,
} from "@/lib/admin/helpers";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Early Access · DriftMap",
  robots: ADMIN_PAGE_ROBOTS,
};

export default async function AdminEarlyAccessPage({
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

  const [totalCount, requests] = await Promise.all([
    prisma.earlyAccessRequest.count(),
    prisma.earlyAccessRequest.findMany({
      select: {
        id: true,
        email: true,
        githubOrg: true,
        repositoryCount: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take,
      skip,
    }),
  ]);

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Early access</h1>
        <p className="font-mono text-xs text-[#9496A1]">
          Emails are masked by default. Note: status is not tracked on the EarlyAccessRequest model on main.
        </p>
      </header>

      <div className="rounded-2xl border border-white/[0.08] bg-[#0A0A0D] p-4 space-y-4">
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full min-w-[680px] border-collapse text-left font-mono text-xs">
            <thead className="sticky top-0 z-10 bg-[#0E0E13] text-[10px] uppercase tracking-wider text-[#9496A1] border-b border-white/[0.08]">
              <tr>
                <th className="py-2.5 px-3">Email (masked)</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">GitHub org</th>
                <th className="py-2.5 px-3 text-right">Repositories</th>
                <th className="py-2.5 px-3">Created date (UTC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#5E606E]">
                    No early-access requests yet.
                  </td>
                </tr>
              ) : (
                requests.map((item) => (
                  <tr key={item.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-3">
                      <RevealEmailButton
                        targetType="earlyAccess"
                        targetId={item.id}
                        maskedEmail={maskEmail(item.email)}
                      />
                    </td>
                    <td className="py-2.5 px-3 text-[#777985]">N/A (not tracked on main)</td>
                    <td className="py-2.5 px-3 text-[#D4D4DA]">{item.githubOrg ?? "—"}</td>
                    <td className="py-2.5 px-3 text-right text-white tabular-nums">
                      {item.repositoryCount ?? "—"}
                    </td>
                    <td className="py-2.5 px-3 text-[#D4D4DA]">
                      {formatUtcTimestamp(item.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <AdminPagination
          basePath="/admin/early-access"
          page={page}
          pageSize={pageSize}
          totalCount={totalCount}
        />
      </div>
    </div>
  );
}
