import { NextResponse } from "next/server";
import { isUuid, requireAuthenticatedUser } from "@/lib/server/api";
import { BadRequestError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { deleteWorkspaceWebhook } from "@/lib/server/services/webhook-service";

type Context = { params: Promise<{ workspaceId: string; webhookId: string }> };

export const DELETE = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]/webhooks/[webhookId]", enforceSameOrigin: true },
  async (_request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { workspaceId, webhookId } = await context.params;
    if (!isUuid(workspaceId) || !isUuid(webhookId)) throw new BadRequestError("Invalid workspace or webhook ID.");
    await deleteWorkspaceWebhook(authResult.userId, workspaceId, webhookId, ctx.ipAddress);
    return new NextResponse(null, { status: 204 });
  },
);
