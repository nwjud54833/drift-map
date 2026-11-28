import { NextResponse } from "next/server";
import { isUuid } from "@/lib/server/api";
import { BadRequestError, isAppError, ServiceUnavailableError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { getWorkspaceReviewPayload } from "@/lib/server/services/baseline-service";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ workspaceId: string }> };

export const GET = withApiHandler(
  { route: "/api/v1/workspaces/[workspaceId]/review", defaultCacheControl: "private, no-store" },
  async (request, ctx, context: Context) => {
    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

    try {
      const review = await getWorkspaceReviewPayload(request, workspaceId, ctx.ipAddress);
      return NextResponse.json(
        { review },
        { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", Vary: "Authorization" } },
      );
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new ServiceUnavailableError("Unable to load the workspace review.");
    }
  },
);
