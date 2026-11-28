import { NextResponse } from "next/server";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { webhookCreateSchema } from "@/lib/server/contracts";
import { BadRequestError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { createWorkspaceWebhook, listWorkspaceWebhooks } from "@/lib/server/services/webhook-service";

type Context = { params: Promise<{ workspaceId: string }> };

export const GET = withApiHandler({ route: "/api/v1/workspaces/[workspaceId]/webhooks" }, async (_request, _ctx, context: Context) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { workspaceId } = await context.params;
  if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");
  const webhooks = await listWorkspaceWebhooks(authResult.userId, workspaceId);
  return NextResponse.json({ webhooks });
});

export const POST = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]/webhooks", enforceSameOrigin: true, requireJson: true },
  async (request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

    await enforceRateLimit({ key: `webhooks:create:${authResult.userId}`, limit: 30, windowSeconds: 3600 });

    const parsed = webhookCreateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid webhook endpoint configuration.");

    const webhook = await createWorkspaceWebhook(authResult.userId, workspaceId, parsed.data, ctx.ipAddress);
    return NextResponse.json({ webhook }, { status: 201 });
  },
);
