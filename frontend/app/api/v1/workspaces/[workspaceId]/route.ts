import { NextResponse } from "next/server";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { AppError, BadRequestError, isAppError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { workspaceUpdateSchema } from "@/lib/server/contracts";
import { deleteWorkspace, getWorkspaceDetail, updateWorkspace } from "@/lib/server/services/workspace-service";

type Context = { params: Promise<{ workspaceId: string }> };

export const GET = withApiHandler({ route: "/api/v1/workspaces/[workspaceId]" }, async (_request, _ctx, context: Context) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { workspaceId } = await context.params;
  if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

  try {
    const workspace = await getWorkspaceDetail(authResult.userId, workspaceId);
    return NextResponse.json({ workspace });
  } catch (error) {
    if (isAppError(error)) throw error;
    throw new AppError("Unable to load the workspace.", 500, "workspace_read_failed");
  }
});

export const PATCH = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]", enforceSameOrigin: true },
  async (request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

    const parsed = workspaceUpdateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid workspace request.");

    try {
      const workspace = await updateWorkspace(authResult.userId, workspaceId, parsed.data, ctx.ipAddress);
      return NextResponse.json({ workspace });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError("Unable to update the workspace.", 500, "workspace_update_failed");
    }
  },
);

export const DELETE = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]", enforceSameOrigin: true },
  async (_request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

    try {
      await deleteWorkspace(authResult.userId, workspaceId, ctx.ipAddress);
      return new NextResponse(null, { status: 204 });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError("Unable to delete the workspace.", 500, "workspace_delete_failed");
    }
  },
);
