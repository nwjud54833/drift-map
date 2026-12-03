import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/access";
import {
  ADMIN_PAGE_ROBOTS,
  getAdminHealthRuntimeMeta,
  inspectEnvPresence,
  OPTIONAL_HEALTH_ENV_NAMES,
  REQUIRED_HEALTH_ENV_NAMES,
} from "@/lib/admin/helpers";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Health · DriftMap",
  robots: ADMIN_PAGE_ROBOTS,
};

export default async function AdminHealthPage() {
  await requireAdmin();

  let dbReachable = false;
  let dbLatencyMs: number | null = null;
  let dbErrorClass: string | null = null;

  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbReachable = true;
    dbLatencyMs = Math.max(0, Date.now() - startedAt);
  } catch (error) {
    dbErrorClass = error instanceof Error ? error.constructor.name : "Error";
  }

  const runtime = getAdminHealthRuntimeMeta();
  const requiredEnv = inspectEnvPresence(REQUIRED_HEALTH_ENV_NAMES);
  const optionalEnv = inspectEnvPresence(OPTIONAL_HEALTH_ENV_NAMES);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Health</h1>
        <p className="font-mono text-xs text-[#9496A1]">
          Runtime diagnostics. Environment variables report SET or NOT SET boolean status only; values and raw DB errors are never rendered.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="obsidian-card rounded-2xl border border-white/[0.08] bg-[#0A0A0D] p-4 space-y-1">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#5E606E]">Database (SELECT 1)</p>
          <p className={`font-mono text-sm font-medium ${dbReachable ? "text-emerald-300" : "text-rose-300"}`}>
            {dbReachable ? `reachable (${dbLatencyMs} ms)` : `error (${dbErrorClass})`}
          </p>
        </div>

        <div className="obsidian-card rounded-2xl border border-white/[0.08] bg-[#0A0A0D] p-4 space-y-1">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#5E606E]">Commit</p>
          <p className="font-mono text-sm font-medium text-white">{runtime.commit}</p>
        </div>

        <div className="obsidian-card rounded-2xl border border-white/[0.08] bg-[#0A0A0D] p-4 space-y-1">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#5E606E]">App version</p>
          <p className="font-mono text-sm font-medium text-white">{runtime.appVersion}</p>
        </div>

        <div className="obsidian-card rounded-2xl border border-white/[0.08] bg-[#0A0A0D] p-4 space-y-1">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#5E606E]">Environment</p>
          <p className="font-mono text-sm font-medium text-white">{runtime.environment}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <EnvChecklistTable title="Required variables" rows={requiredEnv} />
        <EnvChecklistTable title="Optional variables" rows={optionalEnv} />
      </div>
    </div>
  );
}

function EnvChecklistTable({
  title,
  rows,
}: {
  title: string;
  rows: readonly { name: string; status: "SET" | "NOT SET" }[];
}) {
  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#0A0A0D] p-4 space-y-3">
      <h2 className="font-mono text-xs uppercase tracking-wider text-[#9496A1]">{title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left font-mono text-xs">
          <thead className="sticky top-0 z-10 bg-[#0E0E13] text-[10px] uppercase tracking-wider text-[#9496A1] border-b border-white/[0.08]">
            <tr>
              <th className="py-2 px-3">Variable</th>
              <th className="py-2 px-3 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {rows.map((row) => (
              <tr key={row.name}>
                <td className="py-2 px-3 text-white">{row.name}</td>
                <td className="py-2 px-3 text-right">
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-[10px] border ${
                      row.status === "SET"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-200"
                    }`}
                  >
                    {row.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
