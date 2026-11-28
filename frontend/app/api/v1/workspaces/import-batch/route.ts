import { readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { workspaceBatchImportSchema } from "@/lib/server/contracts";
import { BadRequestError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { executeWithIdempotency } from "@/lib/server/idempotency";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { importLocalWorkspacesBatch } from "@/lib/server/services/workspace-service";

export const POST = withApiHandler(
  { route: "/api/v1/workspaces/import-batch", enforceSameOrigin: true, requireJson: true },
  async (request, ctx) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;

    await enforceRateLimit({ key: `workspaces:import:${authResult.userId}`, limit: 15, windowSeconds: 3600 });

    const parsed = workspaceBatchImportSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid workspace batch import payload.");

    return executeWithIdempotency({
      request,
      scope: `workspaces:import:${authResult.userId}`,
      payload: parsed.data,
      execute: async () => {
        const workspaces = await importLocalWorkspacesBatch(authResult.userId, parsed.data, ctx.ipAddress);
        return { status: 201, body: { workspaces } };
      },
    });
  },
);
