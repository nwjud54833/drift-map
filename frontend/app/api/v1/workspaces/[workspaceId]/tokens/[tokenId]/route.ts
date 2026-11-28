import { NextResponse } from "next/server";
import { isUuid, requireAuthenticatedUser } from "@/lib/server/api";
import { BadRequestError, NotFoundError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { revokeWorkspaceToken } from "@/lib/server/services/token-service";

type Context = { params: Promise<{ workspaceId: string; tokenId: string }> };

export const DELETE = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]/tokens/[tokenId]", enforceSameOrigin: true },
  async (_request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { workspaceId, tokenId } = await context.params;
    if (!isUuid(workspaceId) || !isUuid(tokenId)) throw new BadRequestError("Invalid token or workspace ID.");
    const revoked = await revokeWorkspaceToken(authResult.userId, workspaceId, tokenId, ctx.ipAddress);
    if (!revoked) throw new NotFoundError("Active token not found.");
    return new NextResponse(null, { status: 204 });
  },
);
