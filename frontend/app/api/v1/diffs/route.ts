import { NextResponse } from "next/server";
import { z } from "zod";
import type { ContractDirection } from "@/lib/contract/types";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { AppError, BadRequestError, isAppError } from "@/lib/server/errors";
import { parsePagination, withApiHandler } from "@/lib/server/http";
import { executeWithIdempotency } from "@/lib/server/idempotency";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { createOrComputePayloadDiff, getDiffDetail, listWorkspaceDiffs, saveSnapshotDiff } from "@/lib/server/services/diff-service";

const directions = ["response", "request", "event"] as const;
const sideSchema = z.object({
  label: z.string().trim().min(1).max(120),
  payloads: z.array(z.unknown()).min(1).max(100),
}).strict();
const payloadDiffRequestSchema = z.object({
  workspaceId: z.string().uuid().optional(),
  workspaceName: z.string().trim().min(1).max(120).optional(),
  direction: z.enum(directions),
  baseline: sideSchema,
  candidate: sideSchema,
}).strict();
const snapshotDiffRequestSchema = z.object({
  workspaceId: z.string().uuid(),
  baselineSnapshotId: z.string().uuid(),
  candidateSnapshotId: z.string().uuid(),
}).strict();
const diffRequestSchema = z.union([payloadDiffRequestSchema, snapshotDiffRequestSchema]);

export const GET = withApiHandler({ route: "/api/v1/diffs" }, async (request) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get("workspaceId") ?? "";
  const baselineSnapshotId = url.searchParams.get("baselineSnapshotId") ?? "";
  const candidateSnapshotId = url.searchParams.get("candidateSnapshotId") ?? "";
  const directionParam = url.searchParams.get("direction");
  const wantsDetail = workspaceId !== "" || baselineSnapshotId !== "" || candidateSnapshotId !== "";

  try {
    if (wantsDetail) {
      if (!isUuid(workspaceId) || !isUuid(baselineSnapshotId) || !isUuid(candidateSnapshotId)) {
        throw new BadRequestError("Invalid diff identifiers.");
      }
      if (directionParam !== null && !directions.includes(directionParam as ContractDirection)) {
        throw new BadRequestError("Invalid diff direction.");
      }
      const diff = await getDiffDetail(authResult.userId, {
        workspaceId,
        baselineSnapshotId,
        candidateSnapshotId,
        direction: directionParam as ContractDirection | null,
      });
      return NextResponse.json({ diff });
    }

    const { cursor, limit } = parsePagination(request);
    const { items, nextCursor } = await listWorkspaceDiffs(authResult.userId, { cursor, limit });
    return NextResponse.json({ diffs: items, nextCursor });
  } catch (error) {
    if (isAppError(error)) throw error;
    throw new AppError("Unable to load diffs.", 500, "diff_list_failed");
  }
});

export const POST = withApiHandler(
  { route: "/api/v1/diffs", enforceSameOrigin: true },
  async (request) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;

    await enforceRateLimit({ key: `diffs:create:${authResult.userId}`, limit: 120, windowSeconds: 60 });

    const parsed = diffRequestSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid diff request.");

    try {
      return await executeWithIdempotency<Record<string, unknown>>({
        request,
        scope: `diffs:create:${authResult.userId}`,
        payload: parsed.data,
        execute: async () => {
          if ("baselineSnapshotId" in parsed.data) {
            const diff = await saveSnapshotDiff(authResult.userId, parsed.data);
            return { status: 200, body: { diff } };
          }
          const created = await createOrComputePayloadDiff(authResult.userId, parsed.data);
          return { status: 201, body: created };
        },
      });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError("Unable to save the diff.", 500, "diff_create_failed");
    }
  },
);
