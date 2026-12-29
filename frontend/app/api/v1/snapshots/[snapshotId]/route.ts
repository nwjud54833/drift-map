import { NextResponse } from "next/server";
import {
  apiError,
  isUuid,
  readJsonBody,
  requireAuthenticatedMutation,
  requireAuthenticatedUser,
} from "@/lib/server/api";
import { metered } from "@/lib/saas/meter";
import { snapshotUpdateSchema } from "@/lib/server/contracts";
type Context = { params: Promise<{ snapshotId: string }> };

export async function GET(_request: Request, context: Context) {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { snapshotId } = await context.params;
  if (!isUuid(snapshotId)) return apiError("Invalid snapshot ID.", 400);
  return metered(authResult.userId, "snapshot.read", {}, async (tx) => {
    try {
      const snapshot = await tx.contractSnapshot.findFirst({
        where: { id: snapshotId, workspace: { userId: authResult.userId } },
        include: { samples: true },
      });
      if (!snapshot) return apiError("Snapshot not found.", 404);
      return NextResponse.json({ snapshot }, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      return apiError("Unable to load the snapshot.", 500);
    }
  });
}

export async function DELETE(request: Request, context: Context) {
  const authResult = await requireAuthenticatedMutation(request);
  if (!authResult.ok) return authResult.response;
  const { snapshotId } = await context.params;
  if (!isUuid(snapshotId)) return apiError("Invalid snapshot ID.", 400);
  return metered(authResult.userId, "snapshot.delete", {}, async (tx) => {
    try {
      const result = await (async () => {
        const snapshot = await tx.contractSnapshot.findFirst({
          where: { id: snapshotId, workspace: { userId: authResult.userId } },
          select: { id: true, workspaceId: true },
        });
        if (!snapshot) return null;
        const workspace = await tx.workspace.findFirst({
          where: { id: snapshot.workspaceId, userId: authResult.userId },
          select: { id: true, baselineSnapshotId: true, candidateSnapshotId: true },
        });
        if (!workspace) return null;
        await tx.workspace.update({
          where: { id: workspace.id },
          data: {
            ...(workspace.baselineSnapshotId === snapshot.id ? { baselineSnapshot: { disconnect: true } } : {}),
            ...(workspace.candidateSnapshotId === snapshot.id ? { candidateSnapshot: { disconnect: true } } : {}),
          },
        });
        await tx.accessGrant.updateMany({
          where: {
            workspaceId: workspace.id,
            kind: "review",
            revokedAt: null,
            OR: [{ binding: { startsWith: snapshot.id + ":" } }, { binding: { endsWith: ":" + snapshot.id } }],
          },
          data: { revokedAt: new Date() },
        });
        await tx.contractSnapshot.delete({ where: { id: snapshot.id } });
        return { id: snapshot.id };
      })();
      if (!result) return apiError("Snapshot not found.", 404);
      return new NextResponse(null, { status: 204 });
    } catch {
      return apiError("Unable to delete the snapshot.", 500);
    }
  });
}

export async function PATCH(request: Request, context: Context) {
  const authResult = await requireAuthenticatedMutation(request, { expectJsonBody: true });
  if (!authResult.ok) return authResult.response;
  const { snapshotId } = await context.params;
  if (!isUuid(snapshotId)) return apiError("Invalid snapshot ID.", 400);
  return metered(authResult.userId, "snapshot.update", { request, writes: true, feature: "cloud" }, async (tx) => {
    try {
      const parsed = snapshotUpdateSchema.safeParse(await readJsonBody(request));
      if (!parsed.success) return apiError("Invalid snapshot request.", 400);
      const result = await tx.contractSnapshot.updateMany({
        where: { id: snapshotId, workspace: { userId: authResult.userId } },
        data: parsed.data,
      });
      if (result.count !== 1) return apiError("Snapshot not found.", 404);
      const snapshot = await tx.contractSnapshot.findFirst({
        where: { id: snapshotId, workspace: { userId: authResult.userId } },
        include: { samples: true },
      });
      return NextResponse.json({ snapshot }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return apiError(
        error instanceof RangeError ? error.message : "Unable to rename the snapshot.",
        error instanceof RangeError ? 413 : 500,
      );
    }
  });
}
