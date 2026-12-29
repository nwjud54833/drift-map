import { NextResponse } from "next/server";
import {
  apiError,
  isUuid,
  readJsonBody,
  requireAuthenticatedMutation,
  requireAuthenticatedUser,
} from "@/lib/server/api";
import { metered } from "@/lib/saas/meter";
import { extractBearerToken, requireDeveloperToken } from "@/lib/developer/identity-auth";
import { workspaceCreateSchema } from "@/lib/server/contracts";

export async function GET(request: Request) {
  const bearer = extractBearerToken(request);
  let userId: string;
  let restrictedWorkspaceId: string | null = null;
  if (bearer && (bearer.startsWith("dma_") || bearer.startsWith("dmp_"))) {
    const devAuth = await requireDeveloperToken(request, ["workspaces:read"]);
    if (!devAuth.ok) return devAuth.response;
    userId = devAuth.principal.userId;
    restrictedWorkspaceId = devAuth.principal.workspaceRestricted ? devAuth.principal.workspaceId : null;
  } else {
    const sessionAuth = await requireAuthenticatedUser();
    if (!sessionAuth.ok) return sessionAuth.response;
    userId = sessionAuth.userId;
  }
  const authResult = { userId, restrictedWorkspaceId };
  return metered(authResult.userId, "workspace.list", {}, async (tx) => {
    try {
      const ids = request ? new URL(request.url).searchParams.getAll("include") : [];
      if (ids.length > 12 || ids.some((id) => !isUuid(id))) return apiError("Invalid workspace selection.", 400);
      const workspaceFilter = authResult.restrictedWorkspaceId
        ? { userId: authResult.userId, id: authResult.restrictedWorkspaceId }
        : { userId: authResult.userId };
      if (ids.length) {
        if (authResult.restrictedWorkspaceId && ids.some((id) => id !== authResult.restrictedWorkspaceId)) {
          return apiError("Token is restricted to a different workspace.", 403);
        }
        const workspaces = await tx.workspace.findMany({
          where: { ...workspaceFilter, id: { in: ids } },
          include: { snapshots: { orderBy: { createdAt: "asc" }, include: { samples: true } } },
        });
        return NextResponse.json({ workspaces }, { headers: { "Cache-Control": "private, no-store" } });
      }
      const workspaces = await tx.workspace.findMany({
        where: workspaceFilter,
        orderBy: { updatedAt: "desc" },
        select: {
          _count: { select: { snapshots: true } },
          id: true,
          name: true,
          direction: true,
          baselineSnapshotId: true,
          candidateSnapshotId: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      return NextResponse.json({ workspaces }, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      return apiError("Unable to load workspaces.", 500);
    }
  });
}

export async function POST(request: Request) {
  const authResult = await requireAuthenticatedMutation(request, { expectJsonBody: true });
  if (!authResult.ok) return authResult.response;
  let data: ReturnType<typeof workspaceCreateSchema.parse>;
  try {
    const parsed = workspaceCreateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return apiError("Invalid workspace request.", 400);
    data = parsed.data;
  } catch (error) {
    return apiError(
      error instanceof RangeError ? error.message : "Request body must be valid JSON.",
      error instanceof RangeError ? 413 : 400,
    );
  }
  return metered(
    authResult.userId,
    "workspace.create",
    { request, writes: true, feature: "cloud", createWorkspace: true },
    async (tx) => {
      try {
        const workspace = await tx.workspace.create({
          data: { ...data, userId: authResult.userId },
          select: {
            id: true,
            name: true,
            direction: true,
            baselineSnapshotId: true,
            candidateSnapshotId: true,
            createdAt: true,
            updatedAt: true,
          },
        });
        return NextResponse.json({ workspace }, { status: 201 });
      } catch {
        return apiError("Unable to create the workspace.", 500);
      }
    },
  );
}
