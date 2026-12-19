import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin/access";
import { ADMIN_PAGE_ROBOTS } from "@/lib/admin/helpers";
import { loadOwnerMonitorAnalytics } from "@/lib/monitoring/queries";
import { inTransaction } from "@/lib/saas/ledger";
import { staff } from "@/lib/saas/staff";

export const dynamic = "force-dynamic";
export const metadata = { title: "Monitor Ops · DriftMap Admin", robots: ADMIN_PAGE_ROBOTS };

export default async function AdminMonitorsPage() {
  const admin = await requireAdmin();
  if (!admin.userId) notFound();
  const ownerId = admin.userId;
  const data = await inTransaction(async (tx) => {
    if ((await staff(tx, ownerId)) !== "owner") return null;
    return loadOwnerMonitorAnalytics(tx);
  });
  if (!data) notFound();

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#9496A1]">Owner Operations</p>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Monitoring Scheduler & Backlog</h1>
        <p className="text-xs text-[#9496A1]">
          Live queue health, lease saturation, and 24-hour execution volume across all tenants.
        </p>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-white/10 bg-[#090909] p-4">
          <div className="font-mono text-[11px] text-[#9496A1]">Scheduler state</div>
          <div className={`mt-2 font-mono text-xl font-semibold ${data.backlog.paused ? "text-amber-300" : "text-emerald-300"}`}>
            {data.backlog.paused ? "PAUSED" : "ACTIVE"}
          </div>
          <div className="mt-1 text-[11px] text-[#9496A1]">{data.state?.reason || "Normal operation"}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#090909] p-4">
          <div className="font-mono text-[11px] text-[#9496A1]">Queue backlog</div>
          <div className="mt-2 font-mono text-xl font-semibold text-white">{data.backlog.dueCount} due</div>
          <div className="mt-1 text-[11px] text-[#9496A1]">
            Oldest due: {data.backlog.oldestDueAgeSec}s · Leased: {data.backlog.leasedCount}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#090909] p-4">
          <div className="font-mono text-[11px] text-[#9496A1]">Monitors / Failing</div>
          <div className="mt-2 font-mono text-xl font-semibold text-white">
            {data.counts.enabled} / <span className="text-rose-300">{data.counts.failing}</span>
          </div>
          <div className="mt-1 text-[11px] text-[#9496A1]">
            {data.counts.total} total · {data.counts.open_incidents} open incidents
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#090909] p-4">
          <div className="font-mono text-[11px] text-[#9496A1]">24h executions / failed alerts</div>
          <div className="mt-2 font-mono text-xl font-semibold text-white">
            {data.counts.runs_24h} / <span className="text-amber-300">{data.counts.failed_deliveries_24h}</span>
          </div>
          <div className="mt-1 text-[11px] text-[#9496A1]">
            Last tick: {data.state?.lastTickAt ? `${data.state.lastTickProcessed}/${data.state.lastTickClaimed} in ${data.state.lastTickDurationMs}ms` : "None"}
          </div>
        </div>
      </section>
    </div>
  );
}
