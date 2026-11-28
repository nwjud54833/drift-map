import { NextResponse } from "next/server";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { rulePolicyUpdateSchema } from "@/lib/server/contracts";
import { BadRequestError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { getWorkspaceRulePolicy, upsertWorkspaceRulePolicy } from "@/lib/server/services/workspace-service";

type Context = { params: Promise<{ workspaceId: string }> };

export const GET = withApiHandler({ route: "/api/v1/workspaces/[workspaceId]/policy" }, async (_request, _ctx, context: Context) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { workspaceId } = await context.params;
  if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");
  const policy = await getWorkspaceRulePolicy(authResult.userId, workspaceId);
  return NextResponse.json({ policy });
});

export const PUT = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]/policy", enforceSameOrigin: true, requireJson: true },
  async (request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");
    const parsed = rulePolicyUpdateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid rule policy configuration.");
    const policy = await upsertWorkspaceRulePolicy(authResult.userId, workspaceId, parsed.data, ctx.ipAddress);
    return NextResponse.json({ policy });
  },
);
