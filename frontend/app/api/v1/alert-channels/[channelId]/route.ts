import { z } from "zod";
import { assertMonitorsEnabled, MONITOR_CHANNEL_EVENTS } from "@/lib/monitoring/limits";
import { admit, inTransaction } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";
import { apiError, isUuid, readJsonBody, requireAuthenticatedMutation } from "@/lib/server/api";

type Context = { params: Promise<{ channelId: string }> };

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    enabled: z.boolean().optional(),
    events: z.array(z.enum(MONITOR_CHANNEL_EVENTS)).min(1).max(MONITOR_CHANNEL_EVENTS.length).optional(),
  })
  .strict();

export async function PATCH(request: Request, context: Context) {
  const { channelId } = await context.params;
  if (!isUuid(channelId)) return apiError("Invalid channel ID.", 400);
  const auth = await requireAuthenticatedMutation(request, { expectJsonBody: true });
  if (!auth.ok) return auth.response;
  const parsed = patchSchema.safeParse(await readJsonBody(request, 2048).catch(() => null));
  if (!parsed.success) return apiError("Invalid channel update.", 400);
  try {
    const isDisableOnly = Object.keys(parsed.data).length === 1 && parsed.data.enabled === false;
    if (!isDisableOnly) assertMonitorsEnabled();
    await admit(auth.userId, "workspace.update");
    const updated = await inTransaction(async (tx) => {
      const existing = await tx.alertChannel.findFirst({ where: { id: channelId, userId: auth.userId } });
      if (!existing) return null;
      return tx.alertChannel.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
          ...(parsed.data.events !== undefined ? { events: [...new Set(parsed.data.events)] } : {}),
        },
        select: { id: true, kind: true, name: true, urlHint: true, events: true, enabled: true, createdAt: true },
      });
    });
    if (!updated) return apiError("Channel not found.", 404);
    return Response.json({ channel: updated }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}

export async function DELETE(request: Request, context: Context) {
  const { channelId } = await context.params;
  if (!isUuid(channelId)) return apiError("Invalid channel ID.", 400);
  const auth = await requireAuthenticatedMutation(request);
  if (!auth.ok) return auth.response;
  try {
    await admit(auth.userId, "workspace.delete");
    const res = await inTransaction((tx) =>
      tx.alertChannel.deleteMany({ where: { id: channelId, userId: auth.userId } }),
    );
    if (!res.count) return apiError("Channel not found.", 404);
    return Response.json({ deleted: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}
