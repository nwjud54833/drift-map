import { NextResponse } from "next/server";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { snapshotCreateSchema } from "@/lib/server/contracts";
import { AppError, BadRequestError, isAppError } from "@/lib/server/errors";
import { parsePagination, withApiHandler } from "@/lib/server/http";
import { executeWithIdempotency } from "@/lib/server/idempotency";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { createWorkspaceSnapshot, listWorkspaceSnapshots } from "@/lib/server/services/snapshot-service";

type Context = { params: Promise<{ workspaceId: string }> };

export const GET = withApiHandler({ route: "/api/v1/workspaces/[workspaceId]/snapshots" }, async (request, _ctx, context: Context) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { workspaceId } = await context.params;
  if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

  const { cursor, limit } = parsePagination(request);
  const includeSamples = new URL(request.url).searchParams.get("samples") !== "false";

  try {
    const { items, nextCursor } = await listWorkspaceSnapshots(authResult.userId, workspaceId, {
      cursor,
      limit,
      includeSamples,
    });
    return NextResponse.json({ snapshots: items, nextCursor });
  } catch (error) {
    if (isAppError(error)) throw error;
    throw new AppError("Unable to load snapshots.", 500, "snapshot_list_failed");
  }
});

export const POST = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]/snapshots", enforceSameOrigin: true },
  async (request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

    await enforceRateLimit({ key: `snapshots:create:${authResult.userId}`, limit: 120, windowSeconds: 60 });

    const parsed = snapshotCreateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid snapshot request.");

    try {
      return await executeWithIdempotency({
        request,
        scope: `snapshots:create:${authResult.userId}:${workspaceId}`,
        payload: parsed.data,
        execute: async () => {
          const result = await createWorkspaceSnapshot(authResult.userId, workspaceId, parsed.data, ctx.ipAddress);
          return { status: 201, body: result };
        },
      });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError("Unable to save the snapshot.", 500, "snapshot_create_failed");
    }
  },
);
