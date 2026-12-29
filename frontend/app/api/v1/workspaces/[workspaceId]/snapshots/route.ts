import { NextResponse } from "next/server";
import {
  apiError,
  isUuid,
  readJsonBody,
  requireAuthenticatedMutation,
  requireAuthenticatedUser,
} from "@/lib/server/api";
import { metered } from "@/lib/saas/meter";
import { parsePayloadText } from "@/lib/contract/parse";
import { parseOpenApiText } from "@/lib/contract/openapi";
import { inferContract } from "@/lib/contract/infer";
import type { PayloadSample, StoredContract } from "@/lib/contract/types";
import { snapshotCreateSchema } from "@/lib/server/contracts";
type Context = { params: Promise<{ workspaceId: string }> };

export async function GET(_request: Request, context: Context) {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { workspaceId } = await context.params;
  if (!isUuid(workspaceId)) return apiError("Invalid workspace ID.", 400);
  return metered(authResult.userId, "snapshot.list", { workspaceId }, async (tx) => {
    try {
      const workspace = await tx.workspace.findFirst({
        where: { id: workspaceId, userId: authResult.userId },
        select: { id: true },
      });
      if (!workspace) return apiError("Workspace not found.", 404);
      const snapshots = await tx.contractSnapshot.findMany({
        where: { workspaceId },
        orderBy: { createdAt: "asc" },
        include: { samples: true },
      });
      return NextResponse.json({ snapshots }, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      return apiError("Unable to load snapshots.", 500);
    }
  });
}

export async function POST(request: Request, context: Context) {
  const authResult = await requireAuthenticatedMutation(request, { expectJsonBody: true });
  if (!authResult.ok) return authResult.response;
  const { workspaceId } = await context.params;
  if (!isUuid(workspaceId)) return apiError("Invalid workspace ID.", 400);

  let body: ReturnType<typeof snapshotCreateSchema.parse>;
  try {
    const parsed = snapshotCreateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return apiError("Invalid snapshot request.", 400);
    body = parsed.data;
  } catch (error) {
    return apiError(
      error instanceof RangeError ? error.message : "Request body must be valid JSON.",
      error instanceof RangeError ? 413 : 400,
    );
  }

  return metered(
    authResult.userId,
    "snapshot.create",
    {
      request,
      workspaceId,
      writes: true,
      snapshots: 1,
      feature: "cloud",
      documentBytes:
        "documentText" in body
          ? Buffer.byteLength(body.documentText)
          : Math.max(...body.payloads.map((p) => Buffer.byteLength(JSON.stringify(p)))),
    },
    async (tx) => {
      let samples: PayloadSample[];
      let contract: StoredContract;
      try {
        if ("documentText" in body) {
          contract = parseOpenApiText(body.documentText);
          samples = [];
        } else {
          samples = parsePayloadText(JSON.stringify(body.payloads), { source: "paste" });
          contract = inferContract(samples);
        }
      } catch (error) {
        return apiError(error instanceof Error ? error.message : "Invalid payload samples.", 400);
      }

      try {
        const result = await (async () => {
          const workspace = await tx.workspace.findFirst({
            where: { id: workspaceId, userId: authResult.userId },
            select: { id: true },
          });
          if (!workspace) return null;
          const snapshot = await tx.contractSnapshot.create({
            data: {
              workspaceId,
              versionLabel: body.versionLabel,
              notes: body.notes,
              sourceFileName: body.sourceFileName,
              contract: contract as never,
              samples: {
                create: samples.map((sample) => ({
                  label: sample.label,
                  source: "paste",
                  capturedAt: new Date(sample.capturedAt),
                  value: sample.value as never,
                })),
              },
            },
            include: { samples: true },
          });
          await tx.workspace.update({
            where: { id: workspace.id },
            data: {
              [body.side === "baseline" ? "baselineSnapshotId" : "candidateSnapshotId"]: snapshot.id,
            },
          });
          const updatedWorkspace = await tx.workspace.findFirst({
            where: { id: workspace.id, userId: authResult.userId },
            select: {
              id: true,
              baselineSnapshotId: true,
              candidateSnapshotId: true,
              updatedAt: true,
            },
          });
          return { snapshot, workspace: updatedWorkspace };
        })();
        if (!result) return apiError("Workspace not found.", 404);
        return NextResponse.json(result, { status: 201 });
      } catch {
        return apiError("Unable to save the snapshot.", 500);
      }
    },
  );
}
