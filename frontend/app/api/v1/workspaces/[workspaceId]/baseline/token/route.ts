import { Denied } from "@/lib/saas/policy";
import { NextResponse } from "next/server";
import { createBaselineToken, type BaselineTokenScope } from "@/lib/server/baseline-token";
import { apiError, hasRequestBody, isUuid, readJsonBody, requireAuthenticatedMutation } from "@/lib/server/api";
import { metered, issueGrant } from "@/lib/saas/meter";
import { contractPathCount, decodeBaselinePromotionNotes } from "@/lib/server/baseline-audit";
import { z } from "zod";

type Context = { params: Promise<{ workspaceId: string }> };

export async function POST(request: Request, context: Context) {
  const hasBody = hasRequestBody(request);
  const authResult = await requireAuthenticatedMutation(request, { expectJsonBody: hasBody });
  if (!authResult.ok) return authResult.response;

  const { workspaceId } = await context.params;
  if (!isUuid(workspaceId)) return apiError("Invalid workspace ID.", 400);

  let scope: BaselineTokenScope = "read";
  if (hasBody) {
    let body: unknown;
    try {
      body = await readJsonBody(request);
    } catch {
      return apiError("Token request body must be valid JSON.", 400);
    }
    const parsed = z
      .object({ scope: z.enum(["read", "promote", "badge", "review"]).default("read") })
      .strict()
      .safeParse(body);
    if (!parsed.success) return apiError("Token scope must be read, promote, badge, or review.", 400);
    scope = parsed.data.scope;
  }

  return metered(
    authResult.userId,
    "issue",
    { workspaceId, feature: scope === "review" ? "reviews" : scope === "promote" ? "promotion" : "ci" },
    async (tx, access) => {
      try {
        const workspace = await tx.workspace.findFirst({
          where: { id: workspaceId, userId: authResult.userId },
          select: {
            id: true,
            baselineSnapshot: {
              select: { id: true, versionLabel: true, notes: true, createdAt: true, contract: true },
            },
            candidateSnapshot: { select: { id: true } },
          },
        });
        if (!workspace) return apiError("Workspace not found.", 404);
        if (!workspace.baselineSnapshot)
          return apiError("Set a baseline snapshot before creating a CI token.", 409);
        if (scope === "review" && !workspace.candidateSnapshot)
          return apiError("Set a candidate snapshot before creating a review link.", 409);

        const kind = scope === "review" ? "review" : "ci";
        const binding =
          kind === "review" ? workspace.baselineSnapshot.id + ":" + workspace.candidateSnapshot!.id : "workspace";
        const grant = await issueGrant(tx, access, workspace.id, kind, binding);
        const issued = createBaselineToken(
          authResult.userId,
          workspace.id,
          scope,
          +grant.issuedAt,
          process.env.AUTH_SECRET,
          scope === "review" && workspace.candidateSnapshot
            ? {
                baselineSnapshotId: workspace.baselineSnapshot.id,
                candidateSnapshotId: workspace.candidateSnapshot.id,
              }
            : undefined,
          grant.id,
        );
        if (!issued) return apiError("Baseline token signing is unavailable.", 503);
        const audit = decodeBaselinePromotionNotes(workspace.baselineSnapshot.notes);
        return NextResponse.json(
          {
            ...issued,
            baseline: {
              revision: workspace.baselineSnapshot.versionLabel,
              pathCount: audit?.pathCount ?? contractPathCount(workspace.baselineSnapshot.contract),
              lastPromotedAt: audit?.promotedAt ?? null,
              commitSha: audit?.commitSha ?? null,
              actor: audit?.actor ?? null,
            },
          },
          { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", Vary: "Cookie" } },
        );
      } catch (error) {
        if (error instanceof Denied) throw error;
        return apiError("Unable to create a workspace baseline token.", 500);
      }
    },
  );
}
