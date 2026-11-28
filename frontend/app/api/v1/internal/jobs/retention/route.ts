import { NextResponse } from "next/server";
import { requireCronAuthorization } from "@/lib/server/cron-auth";
import { withApiHandler } from "@/lib/server/http";
import { runRetentionCleanup } from "@/lib/server/services/retention-service";

export const dynamic = "force-dynamic";

export const POST = withApiHandler({ route: "/api/v1/internal/jobs/retention" }, async (request) => {
  requireCronAuthorization(request);
  const summary = await runRetentionCleanup();
  return NextResponse.json({ status: "ok", ...summary });
});
