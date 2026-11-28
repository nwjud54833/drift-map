import { NextResponse } from "next/server";
import { z } from "zod";
import { isUuid, readJsonBody } from "@/lib/server/api";
import { AppError, BadRequestError, isAppError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { executeWithIdempotency } from "@/lib/server/idempotency";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { getHostedBaselinePayload, promoteWorkspaceBaseline } from "@/lib/server/services/baseline-service";

type Context = { params: Promise<{ workspaceId: string }> };

export const GET = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]/baseline", defaultCacheControl: "private, no-store" },
  async (request, ctx, context: Context) => {
    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

    await enforceRateLimit({ key: `baseline:read:${workspaceId}:${ctx.ipAddress}`, limit: 240, windowSeconds: 60 });

    try {
      const result = await getHostedBaselinePayload(request, workspaceId, ctx.ipAddress);
      if (result.notModified) {
        return new NextResponse(null, {
          status: 304,
          headers: {
            ETag: result.etag,
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
            Vary: "Authorization, Cookie",
          },
        });
      }
      return NextResponse.json(result.payload, {
        headers: {
          ETag: result.etag,
          "Cache-Control": "private, no-store",
          "Referrer-Policy": "no-referrer",
          Vary: "Authorization, Cookie",
        },
      });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError("Unable to load the workspace baseline.", 500, "baseline_read_failed");
    }
  },
);

const promoteBody = z.object({
  document: z.string().min(1).max(2 * 1024 * 1024),
  versionLabel: z.string().trim().min(1).max(100).optional(),
  commitSha: z.string().trim().regex(/^[0-9a-f]{7,64}$/i).optional(),
  actor: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_.\-[\]]+$/).optional(),
}).strict();

/** Atomically save a passing main-branch contract as the selected baseline. */
export const POST = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]/baseline" },
  async (request, ctx, context: Context) => {
    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

    await enforceRateLimit({ key: `baseline:promote:${workspaceId}:${ctx.ipAddress}`, limit: 60, windowSeconds: 60 });

    let body: unknown;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      if (error instanceof RangeError) {
        return NextResponse.json({ error: "Candidate document exceeds the 4 MiB request limit." }, { status: 413 });
      }
      throw new BadRequestError("Request body must be valid JSON.");
    }

    const input = promoteBody.safeParse(body);
    if (!input.success) {
      throw new BadRequestError("Provide a candidate document under 2 MiB and an optional version label.");
    }

    try {
      return await executeWithIdempotency({
        request,
        scope: `baseline:promote:${workspaceId}`,
        payload: input.data,
        execute: async () => {
          const result = await promoteWorkspaceBaseline({
            request,
            workspaceId,
            input: input.data,
            ipAddress: ctx.ipAddress,
          });
          return { status: 200, body: result };
        },
      });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError("Unable to promote the workspace baseline.", 500, "baseline_promote_failed");
    }
  },
);
