import { NextResponse } from "next/server";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { AppError, BadRequestError, isAppError } from "@/lib/server/errors";
import { parsePagination, withApiHandler } from "@/lib/server/http";
import { workspaceCreateSchema } from "@/lib/server/contracts";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { createWorkspace, listWorkspaces } from "@/lib/server/services/workspace-service";

export const GET = withApiHandler({ route: "/api/v1/workspaces" }, async (request) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;

  const { cursor, limit } = parsePagination(request);
  const url = new URL(request.url);
  const organizationId = url.searchParams.get("organizationId")?.trim() || null;
  if (organizationId && !isUuid(organizationId)) {
    throw new BadRequestError("Invalid organization ID.");
  }
  const includeArchived = url.searchParams.get("archived") === "true";

  try {
    const { items, nextCursor } = await listWorkspaces(authResult.userId, {
      cursor,
      limit,
      organizationId,
      includeArchived,
    });
    return NextResponse.json({ workspaces: items, nextCursor });
  } catch (error) {
    if (isAppError(error)) throw error;
    throw new AppError("Unable to load workspaces.", 500, "workspace_list_failed");
  }
});

export const POST = withApiHandler(
  { route: "/api/v1/workspaces", enforceSameOrigin: true },
  async (request, ctx) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;

    await enforceRateLimit({ key: `workspaces:create:${authResult.userId}`, limit: 60, windowSeconds: 60 });

    const parsed = workspaceCreateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid workspace request.");

    try {
      const workspace = await createWorkspace(authResult.userId, parsed.data, ctx.ipAddress);
      return NextResponse.json({ workspace }, { status: 201 });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError("Unable to create the workspace.", 500, "workspace_create_failed");
    }
  },
);
