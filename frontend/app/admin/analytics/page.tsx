import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/access";
import {
  ADMIN_PAGE_ROBOTS,
  buildDailyTrendSeries,
  utcDayStart,
  type RawDayCount,
} from "@/lib/admin/helpers";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Analytics · DriftMap",
  robots: ADMIN_PAGE_ROBOTS,
};

export default async function AdminAnalyticsPage() {
  await requireAdmin();

  const now = new Date();
  const thirtyDaysStart = utcDayStart(now, -29);

  const [snapshotRows, diffRows, profileRows] = await Promise.all([
    prisma.$queryRaw<RawDayCount[]>`
      SELECT TO_CHAR(DATE_TRUNC('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
      FROM "ContractSnapshot"
      WHERE "createdAt" >= ${thirtyDaysStart}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    prisma.$queryRaw<RawDayCount[]>`
      SELECT TO_CHAR(DATE_TRUNC('day', "generatedAt"), 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
      FROM "ContractDiff"
      WHERE "generatedAt" >= ${thirtyDaysStart}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    prisma.$queryRaw<RawDayCount[]>`
      SELECT TO_CHAR(DATE_TRUNC('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
      FROM "UserProfile"
      WHERE "createdAt" >= ${thirtyDaysStart}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
  ]);

  const series = buildDailyTrendSeries(30, now, snapshotRows, diffRows, profileRows);
  const maxDailyActivity = Math.max(
    1,
    ...series.map((row) => row.snapshots + row.diffs + row.onboardingProfiles),
  );

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Analytics</h1>
        <p className="font-mono text-xs text-[#9496A1]">
          Daily counts across the last 30 UTC days using ContractSnapshot.createdAt, ContractDiff.generatedAt, and UserProfile.createdAt (User.createdAt is not tracked on main).
        </p>
      </header>

      <div className="rounded-2xl border border-amber-500/25 bg-amber-950/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3 font-mono text-xs text-amber-100">
        <span>
          Traffic analytics is not enabled in this app. Page views and visitor counts are not collected locally.
        </span>
        <a
          href="https://vercel.com/analytics"
          target="_blank"
          rel="noopener noreferrer"
          className="btn-geist-secondary rounded-lg px-3 py-1.5 text-xs text-white"
        >
          Open Vercel Analytics →
        </a>
      </div>

      <div className="rounded-2xl border border-white/[0.08] bg-[#0A0A0D] p-4">
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full min-w-[640px] border-collapse text-left font-mono text-xs">
            <thead className="sticky top-0 z-10 bg-[#0E0E13] text-[10px] uppercase tracking-wider text-[#9496A1] border-b border-white/[0.08]">
              <tr>
                <th className="py-2.5 px-3">Date (UTC)</th>
                <th className="py-2.5 px-3 text-right">Onboarding profiles</th>
                <th className="py-2.5 px-3 text-right">New snapshots</th>
                <th className="py-2.5 px-3 text-right">New diffs</th>
                <th className="py-2.5 px-3 w-48">Activity volume</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {[...series].reverse().map((row) => {
                const sum = row.snapshots + row.diffs + row.onboardingProfiles;
                const widthPercent = Math.round((sum / maxDailyActivity) * 100);
                return (
                  <tr key={row.day} className="hover:bg-white/[0.02]">
                    <td className="py-2 px-3 text-white">{row.day}</td>
                    <td className="py-2 px-3 text-right text-[#D4D4DA] tabular-nums">
                      {row.onboardingProfiles}
                    </td>
                    <td className="py-2 px-3 text-right text-sky-300 tabular-nums">
                      {row.snapshots}
                    </td>
                    <td className="py-2 px-3 text-right text-emerald-300 tabular-nums">
                      {row.diffs}
                    </td>
                    <td className="py-2 px-3">
                      <div className="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-sky-400"
                          style={{ width: `${widthPercent}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
