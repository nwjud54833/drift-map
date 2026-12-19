import { verifyBearerSecret } from "@/lib/outbound/crypto";
import { runSchedulerTick } from "@/lib/monitoring/scheduler";
import { inTransaction } from "@/lib/saas/ledger";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifyBearerSecret(request.headers.get("authorization"), process.env.DRIFTMAP_MONITOR_CRON_SECRET)) {
    return Response.json({ error: "Unauthorized." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const summary = await runSchedulerTick(inTransaction);
    return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("DriftMap monitor scheduler tick failed");
    return Response.json(
      { error: "Scheduler tick failed." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
