import { createMonitor, createMonitorSchema } from "@/lib/monitoring/config";
import { assertMonitorsEnabled } from "@/lib/monitoring/limits";
import { loadMonitoringOverview } from "@/lib/monitoring/queries";
import { admit, inTransaction } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";
import { apiError, readJsonBody, requireAuthenticatedMutation, requireAuthenticatedUser } from "@/lib/server/api";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;
  try {
    await admit(auth.userId, "billing.read");
    const data = await inTransaction((tx) => loadMonitoringOverview(tx, auth.userId));
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedMutation(request, { expectJsonBody: true });
  if (!auth.ok) return auth.response;
  const parsed = createMonitorSchema.safeParse(await readJsonBody(request, 8192).catch(() => null));
  if (!parsed.success) return apiError("Invalid monitor configuration.", 400);
  try {
    assertMonitorsEnabled();
    await admit(auth.userId, "workspace.create");
    const monitor = await inTransaction((tx) => createMonitor(tx, auth.userId, parsed.data));
    return Response.json({ monitor }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}
