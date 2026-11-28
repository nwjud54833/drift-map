import { NextResponse } from "next/server";
import { requireCronAuthorization } from "@/lib/server/cron-auth";
import { withApiHandler } from "@/lib/server/http";
import { processPendingWebhookDeliveries } from "@/lib/server/services/webhook-service";

export const dynamic = "force-dynamic";

export const POST = withApiHandler({ route: "/api/v1/internal/jobs/webhooks" }, async (request) => {
  requireCronAuthorization(request);
  const summary = await processPendingWebhookDeliveries();
  return NextResponse.json({ status: "ok", ...summary });
});
