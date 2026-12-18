import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/access";
import { ADMIN_PAGE_ROBOTS, formatUtcDateKey, utcDayStart } from "@/lib/admin/helpers";
import { prisma } from "@/lib/db/prisma";
import { inTransaction } from "@/lib/saas/ledger";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Overview · DriftMap",
  robots: ADMIN_PAGE_ROBOTS,
};

interface OverviewCard {
  label: string;
  total: number;
  last7Days: number | string;
  last30Days: number | string;
  note?: string;
}

export default async function AdminOverviewPage() {
  await requireAdmin();

  const now = new Date();
  const sevenDaysStart = utcDayStart(now, -6);
  const thirtyDaysStart = utcDayStart(now, -29);

  const [
    totalUsers,
    [registered7, registered30],
    totalCompletedOnboarding,
    totalWorkspaces,
    workspaces7d,
    workspaces30d,
    totalSnapshots,
    snapshots7d,
    snapshots30d,
    totalDiffs,
    diffs7d,
    diffs30d,
    totalEarlyAccess,
    earlyAccess7d,
    earlyAccess30d,
    profiles7d,
    profiles30d,
  ] = await Promise.all([
    prisma.user.count(),
    inTransaction((tx) => Promise.all([
      tx.user.count({ where: { registeredAt: { gte: sevenDaysStart, lte: now } } }),
      tx.user.count({ where: { registeredAt: { gte: thirtyDaysStart, lte: now } } }),
    ])),
    prisma.user.count({ where: { surveyCompleted: true } }),
    prisma.workspace.count(),
    prisma.workspace.count({ where: { createdAt: { gte: sevenDaysStart } } }),
    prisma.workspace.count({ where: { createdAt: { gte: thirtyDaysStart } } }),
    prisma.contractSnapshot.count(),
    prisma.contractSnapshot.count({ where: { createdAt: { gte: sevenDaysStart } } }),
    prisma.contractSnapshot.count({ where: { createdAt: { gte: thirtyDaysStart } } }),
    prisma.contractDiff.count(),
    prisma.contractDiff.count({ where: { generatedAt: { gte: sevenDaysStart } } }),
    prisma.contractDiff.count({ where: { generatedAt: { gte: thirtyDaysStart } } }),
    prisma.earlyAccessRequest.count(),
    prisma.earlyAccessRequest.count({ where: { createdAt: { gte: sevenDaysStart } } }),
    prisma.earlyAccessRequest.count({ where: { createdAt: { gte: thirtyDaysStart } } }),
    prisma.userProfile.count({ where: { createdAt: { gte: sevenDaysStart } } }),
    prisma.userProfile.count({ where: { createdAt: { gte: thirtyDaysStart } } }),
  ]);

  const cards: OverviewCard[] = [
    {
      label: "Total users",
      total: totalUsers,
      last7Days: registered7,
      last30Days: registered30,
      note: "Only recorded registration dates are counted in these windows.",
    },
    {
      label: "Total workspaces",
      total: totalWorkspaces,
      last7Days: workspaces7d,
      last30Days: workspaces30d,
    },
    {
      label: "Total snapshots",
      total: totalSnapshots,
      last7Days: snapshots7d,
      last30Days: snapshots30d,
    },
    {
      label: "Total diffs",
      total: totalDiffs,
      last7Days: diffs7d,
      last30Days: diffs30d,
      note: "Windowed by ContractDiff.generatedAt",
    },
    {
      label: "Total early-access requests",
      total: totalEarlyAccess,
      last7Days: earlyAccess7d,
      last30Days: earlyAccess30d,
    },
    {
      label: "Completed onboarding surveys",
      total: totalCompletedOnboarding,
      last7Days: profiles7d,
      last30Days: profiles30d,
      note: "Total from User.surveyCompleted; 7d/30d from UserProfile.createdAt",
    },
  ];

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Overview</h1>
        <p className="font-mono text-xs text-[#9496A1]">
          Read-only production metrics. All 7-day ({formatUtcDateKey(sevenDaysStart)}) and 30-day ({formatUtcDateKey(thirtyDaysStart)}) windows use UTC day boundaries (00:00 UTC).
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) => (
          <article
            key={card.label}
            className="obsidian-card rounded-2xl border border-white/[0.08] bg-[#0A0A0D] p-5 space-y-3"
          >
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#9496A1]">
              {card.label}
            </p>
            <p className="font-mono text-3xl font-semibold text-white tabular-nums">
              {card.total}
            </p>
            <dl className="grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-3 font-mono text-xs">
              <div>
                <dt className="text-[10px] uppercase text-[#5E606E]">Last 7 days (UTC)</dt>
                <dd className="mt-0.5 text-[#D4D4DA]">{card.last7Days}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-[#5E606E]">Last 30 days (UTC)</dt>
                <dd className="mt-0.5 text-[#D4D4DA]">{card.last30Days}</dd>
              </div>
            </dl>
            {card.note && (
              <p className="font-mono text-[10px] text-[#777985]">{card.note}</p>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
