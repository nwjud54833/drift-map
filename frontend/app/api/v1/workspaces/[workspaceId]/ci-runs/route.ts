import { NextResponse } from "next/server";
import type { CiVerdict } from "@/generated/prisma/client";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { ciCheckRunCreateSchema } from "@/lib/server/contracts";
import { BadRequestError } from "@/lib/server/errors";
import { parsePagination, withApiHandler } from "@/lib/server/http";
import { executeWithIdempotency } from "@/lib/server/idempotency";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { listCiRuns, recordCiRun } from "@/lib/server/services/ci-run-service";

type Context = { params: Promise<{ workspaceId: string }> };

export const GET = withApiHandler({ route: "/api/v1/workspaces/[workspaceId]/ci-runs" }, async (request, _ctx, context: Context) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { workspaceId } = await context.params;
  if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

  const { cursor, limit } = parsePagination(request);
  const url = new URL(request.url);
  const branch = url.searchParams.get("branch")?.trim() || null;
  const rawVerdict = url.searchParams.get("verdict")?.trim() || null;
  if (rawVerdict && !["pass", "warn", "fail", "error"].includes(rawVerdict)) {
    throw new BadRequestError("Invalid CI run verdict filter.");
  }

  const { items, nextCursor } = await listCiRuns(authResult.userId, workspaceId, {
    cursor,
    limit,
    branch,
    verdict: rawVerdict as CiVerdict | null,
  });
  return NextResponse.json({ runs: items, nextCursor });
});

export const POST = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]/ci-runs" },
  async (request, ctx, context: Context) => {
    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

    await enforceRateLimit({ key: `ci-runs:create:${workspaceId}:${ctx.ipAddress}`, limit: 120, windowSeconds: 60 });

    const parsed = ciCheckRunCreateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid CI check run payload.");

    return executeWithIdempotency({
      request,
      scope: `ci-runs:create:${workspaceId}`,
      payload: parsed.data,
      execute: async () => {
        const run = await recordCiRun({
          request,
          workspaceId,
          input: parsed.data,
          ipAddress: ctx.ipAddress,
        });
        return { status: 201, body: { run } };
      },
    });
  },
);
