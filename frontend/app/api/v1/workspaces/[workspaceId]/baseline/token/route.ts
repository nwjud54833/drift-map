import { NextResponse } from "next/server";
import { z } from "zod";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { tokenScopeSchema } from "@/lib/server/contracts";
import { AppError, BadRequestError, ConflictError, isAppError, NotFoundError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { issueWorkspaceToken } from "@/lib/server/services/token-service";

type Context = { params: Promise<{ workspaceId: string }> };

export const POST = withApiHandler(
  {
    route: "/api/v1/workspaces/[workspaceId]/baseline/token",
    enforceSameOrigin: true,
    defaultCacheControl: "private, no-store",
  },
  async (request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;

    const { workspaceId } = await context.params;
    if (!isUuid(workspaceId)) throw new BadRequestError("Invalid workspace ID.");

    await enforceRateLimit({ key: `tokens:issue:${authResult.userId}`, limit: 60, windowSeconds: 60 });

    let scope: "read" | "promote" | "badge" | "review" | "ci" = "read";
    let name: string | undefined;
    let expiresInDays: number | undefined;
    if (request.headers.get("content-length") || request.body) {
      let body: unknown;
      try {
        body = await readJsonBody(request);
      } catch {
        throw new BadRequestError("Token request body must be valid JSON.");
      }
      const parsed = z.object({
        scope: tokenScopeSchema.default("read"),
        name: z.string().trim().min(1).max(120).optional(),
        expiresInDays: z.number().int().min(1).max(365).optional(),
      }).strict().safeParse(body);
      if (!parsed.success) throw new BadRequestError("Token scope must be read, promote, badge, review, or ci.");
      scope = parsed.data.scope;
      name = parsed.data.name;
      expiresInDays = parsed.data.expiresInDays;
    }

    try {
      const issued = await issueWorkspaceToken({
        userId: authResult.userId,
        workspaceId,
        scope,
        name,
        expiresInDays,
        ipAddress: ctx.ipAddress,
      });
      if (issued.kind === "not_found") throw new NotFoundError("Workspace not found.");
      if (issued.kind === "no_baseline") throw new ConflictError("Set a baseline snapshot before creating a CI token.");
      if (issued.kind === "no_candidate") throw new ConflictError("Set a candidate snapshot before creating a review link.");

      return NextResponse.json(issued.data, {
        headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", Vary: "Cookie" },
      });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError("Unable to create a workspace baseline token.", 500, "token_issue_failed");
    }
  },
);
