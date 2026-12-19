import { z } from "zod";
import { assertMonitorsEnabled } from "@/lib/monitoring/limits";
import { admit, inTransaction } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";
import { apiError, isUuid, readJsonBody, requireAuthenticatedMutation } from "@/lib/server/api";

type Context = { params: Promise<{ incidentId: string }> };

const patchSchema = z.object({ action: z.enum(["acknowledge", "resolve"]) }).strict();

export async function PATCH(request: Request, context: Context) {
  const { incidentId } = await context.params;
  if (!isUuid(incidentId)) return apiError("Invalid incident ID.", 400);
  const auth = await requireAuthenticatedMutation(request, { expectJsonBody: true });
  if (!auth.ok) return auth.response;
  const parsed = patchSchema.safeParse(await readJsonBody(request, 1024).catch(() => null));
  if (!parsed.success) return apiError("Invalid incident action.", 400);

  try {
    assertMonitorsEnabled();
    await admit(auth.userId, "billing.read");
    const now = new Date();
    const updated = await inTransaction(async (tx) => {
      const existing = await tx.incident.findFirst({ where: { id: incidentId, userId: auth.userId } });
      if (!existing) return null;
      return tx.incident.update({
        where: { id: existing.id },
        data:
          parsed.data.action === "acknowledge"
            ? { state: "acknowledged", acknowledgedAt: now, acknowledgedBy: auth.userId }
            : { state: "resolved", resolvedAt: now },
        select: { id: true, state: true, acknowledgedAt: true, resolvedAt: true },
      });
    });
    if (!updated) return apiError("Incident not found.", 404);
    return Response.json({ incident: updated }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}
