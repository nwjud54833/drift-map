import { assertMonitorsEnabled } from "@/lib/monitoring/limits";
import { sendAlertToChannel } from "@/lib/monitoring/deliveries";
import { admit, bucket, inTransaction } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";
import { apiError, isUuid, requireAuthenticatedMutation } from "@/lib/server/api";

type Context = { params: Promise<{ channelId: string }> };

export async function POST(request: Request, context: Context) {
  const { channelId } = await context.params;
  if (!isUuid(channelId)) return apiError("Invalid channel ID.", 400);
  const auth = await requireAuthenticatedMutation(request);
  if (!auth.ok) return auth.response;

  try {
    assertMonitorsEnabled();
    await admit(auth.userId, "billing.read");
    const now = new Date();
    const channel = await inTransaction(async (tx) => {
      // Rate limit test alerts to 3 per minute per channel.
      await bucket(tx, `alert-test:${channelId}`, 60, 3, now);
      return tx.alertChannel.findFirst({ where: { id: channelId, userId: auth.userId } });
    });
    if (!channel) return apiError("Channel not found.", 404);

    const deliveryId = crypto.randomUUID();
    const idempotencyKey = `test:${channel.id}:${deliveryId}`;
    const result = await sendAlertToChannel(
      channel,
      {
        id: deliveryId,
        idempotencyKey,
        event: "test",
        attempts: 0,
        payload: {
          monitorName: "DriftMap Test Alert",
          summary: "This is a test notification verifying your DriftMap alert channel.",
          severity: "info",
          details: { source: "manual-test" },
        },
      },
      { now },
    );

    await inTransaction((tx) =>
      tx.alertDelivery.create({
        data: {
          id: deliveryId,
          idempotencyKey,
          channelId: channel.id,
          event: "test",
          state: result.state === "sent" ? "sent" : "failed",
          attempts: 1,
          httpStatus: result.httpStatus,
          latencyMs: result.latencyMs,
          errorCode: result.errorCode,
          sentAt: result.state === "sent" ? now : null,
        },
      }),
    );

    return Response.json(
      { ok: result.state === "sent", state: result.state, httpStatus: result.httpStatus, errorCode: result.errorCode },
      { status: result.state === "sent" ? 200 : 502, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return problem(e);
  }
}
