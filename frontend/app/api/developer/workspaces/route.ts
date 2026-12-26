import { z } from "zod";
import { inTransaction, publicLimit } from "@/lib/saas/ledger";
import { Denied } from "@/lib/saas/policy";
import { readJsonBody } from "@/lib/server/api";
import {
  developerError,
  developerJson,
  requireDeveloperToken,
  requireJsonHeader,
} from "@/lib/developer/identity-auth";
import { TOKEN_POLICY } from "@/lib/developer/identity-policy";
import { listAccessibleWorkspaces, switchSessionWorkspace } from "@/lib/developer/identity-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireDeveloperToken(request, ["workspaces:read"]);
  if (!auth.ok) return auth.response;
  const { principal, requestId } = auth;

  try {
    await publicLimit("dev-ws-read:" + principal.userId, 60, 60);
    const workspaces = await inTransaction((tx) =>
      listAccessibleWorkspaces(
        tx,
        principal.userId,
        principal.workspaceRestricted ? principal.workspaceId : null,
      ),
    );
    return developerJson(
      {
        currentWorkspaceId: principal.workspaceId ?? workspaces[0]?.id ?? null,
        workspaces,
      },
      200,
      requestId,
    );
  } catch (error) {
    return developerError(error, requestId);
  }
}

export async function PATCH(request: Request) {
  const auth = await requireDeveloperToken(request, ["workspaces:read"]);
  if (!auth.ok) return auth.response;
  const { principal, requestId } = auth;
  const ctError = requireJsonHeader(request, requestId);
  if (ctError) return ctError;

  try {
    await publicLimit("dev-ws-write:" + principal.userId, 30, 60);
    const body = await readJsonBody(request, TOKEN_POLICY.maxAuthBodyBytes);
    const parsed = z.object({ workspace: z.string().min(1).max(120) }).strict().safeParse(body);
    if (!parsed.success) {
      return developerError(new Denied("Specify a workspace ID or name.", 400, "invalid_request"), requestId);
    }
    const workspace = await switchSessionWorkspace(principal, parsed.data.workspace);
    return developerJson({ workspace }, 200, requestId);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return developerError(new Denied("Invalid JSON body.", 400, "invalid_request"), requestId);
    }
    if (error instanceof RangeError) {
      return developerError(new Denied("Request body is too large.", 413, "invalid_request"), requestId);
    }
    return developerError(error, requestId);
  }
}
