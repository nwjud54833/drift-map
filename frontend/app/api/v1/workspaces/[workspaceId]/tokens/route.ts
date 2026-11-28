import { NextResponse } from "next/server";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { tokenCreateSchema } from "@/lib/server/contracts";
import { BadRequestError, ConflictError, NotFoundError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { issueWorkspaceToken, listWorkspaceTokens } from "@/lib/server/services/token-service";

type Context = { params: Promise<{ workspaceId: string }> };

export const GET = withApiHandler({ route: "/api/v1/workspaces/[workspaceId]/tokens" }, async (_request, _ctx, context: Context) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { workspaceId } = await context.params;
  if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");
  const tokens = await listWorkspaceTokens(authResult.userId, workspaceId);
  return NextResponse.json({ tokens });
});

export const POST = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]/tokens", enforceSameOrigin: true, requireJson: true },
  async (request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

    await enforceRateLimit({ key: `tokens:create:${authResult.userId}`, limit: 60, windowSeconds: 60 });

    const parsed = tokenCreateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid API token request.");

    const issued = await issueWorkspaceToken({
      userId: authResult.userId,
      workspaceId,
      scope: parsed.data.scope,
      scopes: parsed.data.scopes,
      name: parsed.data.name,
      expiresInDays: parsed.data.expiresInDays,
      ipAddress: ctx.ipAddress,
    });
    if (issued.kind === "not_found") throw new NotFoundError("Workspace not found.");
    if (issued.kind === "no_baseline") throw new ConflictError("Set a baseline snapshot before creating a CI token.");
    if (issued.kind === "no_candidate") throw new ConflictError("Set a candidate snapshot before creating a review link.");

    return NextResponse.json(issued.data, {
      status: 201,
      headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", Vary: "Cookie" },
    });
  },
);
