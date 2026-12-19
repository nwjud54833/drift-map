import { updateMonitor, updateMonitorSchema } from "@/lib/monitoring/config";
import { assertMonitorsEnabled } from "@/lib/monitoring/limits";
import { loadMonitorDetail } from "@/lib/monitoring/queries";
import { admit, inTransaction } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";
import {
  apiError,
  isUuid,
  readJsonBody,
  requireAuthenticatedMutation,
  requireAuthenticatedUser,
} from "@/lib/server/api";

type Context = { params: Promise<{ monitorId: string }> };

export async function GET(_request: Request, context: Context) {
  const { monitorId } = await context.params;
  if (!isUuid(monitorId)) return apiError("Invalid monitor ID.", 400);
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;
  try {
    await admit(auth.userId, "billing.read");
    const detail = await inTransaction((tx) => loadMonitorDetail(tx, auth.userId, monitorId));
    if (!detail) return apiError("Monitor not found.", 404);
    return Response.json(detail, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}

export async function PATCH(request: Request, context: Context) {
  const { monitorId } = await context.params;
  if (!isUuid(monitorId)) return apiError("Invalid monitor ID.", 400);
  const auth = await requireAuthenticatedMutation(request, { expectJsonBody: true });
  if (!auth.ok) return auth.response;
  const parsed = updateMonitorSchema.safeParse(await readJsonBody(request, 8192).catch(() => null));
  if (!parsed.success) return apiError("Invalid monitor update.", 400);
  try {
    const isPauseOnly = Object.keys(parsed.data).length === 1 && parsed.data.enabled === false;
    if (!isPauseOnly) assertMonitorsEnabled();
    await admit(auth.userId, "workspace.update");
    const monitor = await inTransaction((tx) => updateMonitor(tx, auth.userId, monitorId, parsed.data));
    if (!monitor) return apiError("Monitor not found.", 404);
    return Response.json({ monitor }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}

export async function DELETE(request: Request, context: Context) {
  const { monitorId } = await context.params;
  if (!isUuid(monitorId)) return apiError("Invalid monitor ID.", 400);
  const auth = await requireAuthenticatedMutation(request);
  if (!auth.ok) return auth.response;
  try {
    await admit(auth.userId, "workspace.delete");
    const removed = await inTransaction((tx) =>
      tx.monitor.deleteMany({ where: { id: monitorId, userId: auth.userId } }),
    );
    if (!removed.count) return apiError("Monitor not found.", 404);
    return Response.json({ deleted: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}
