import { NextResponse } from "next/server";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { snapshotUpdateSchema } from "@/lib/server/contracts";
import { AppError, BadRequestError, isAppError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { deleteSnapshot, getSnapshotDetail, updateSnapshot } from "@/lib/server/services/snapshot-service";

type Context = { params: Promise<{ snapshotId: string }> };

export const GET = withApiHandler({ route: "/api/v1/snapshots/[snapshotId]" }, async (_request, _ctx, context: Context) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { snapshotId } = await context.params;
  if (!isUuid(snapshotId)) throw new BadRequestError("Invalid snapshot ID.");

  try {
    const snapshot = await getSnapshotDetail(authResult.userId, snapshotId);
    return NextResponse.json({ snapshot });
  } catch (error) {
    if (isAppError(error)) throw error;
    throw new AppError("Unable to load the snapshot.", 500, "snapshot_read_failed");
  }
});

export const DELETE = withApiHandler(
  { route: "/api/v1/snapshots/[snapshotId]", enforceSameOrigin: true },
  async (_request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { snapshotId } = await context.params;
    if (!isUuid(snapshotId)) throw new BadRequestError("Invalid snapshot ID.");

    try {
      await deleteSnapshot(authResult.userId, snapshotId, ctx.ipAddress);
      return new NextResponse(null, { status: 204 });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError("Unable to delete the snapshot.", 500, "snapshot_delete_failed");
    }
  },
);

export const PATCH = withApiHandler(
  { route: "/api/v1/snapshots/[snapshotId]", enforceSameOrigin: true },
  async (request, _ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { snapshotId } = await context.params;
    if (!isUuid(snapshotId)) throw new BadRequestError("Invalid snapshot ID.");

    const parsed = snapshotUpdateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid snapshot request.");

    try {
      const snapshot = await updateSnapshot(authResult.userId, snapshotId, parsed.data);
      return NextResponse.json({ snapshot });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError("Unable to rename the snapshot.", 500, "snapshot_update_failed");
    }
  },
);
