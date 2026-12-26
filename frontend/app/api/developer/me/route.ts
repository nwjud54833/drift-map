import { inTransaction, publicLimit } from "@/lib/saas/ledger";
import { developerError, developerJson, requireDeveloperToken } from "@/lib/developer/identity-auth";
import { listAccessibleWorkspaces } from "@/lib/developer/identity-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireDeveloperToken(request, ["profile:read"]);
  if (!auth.ok) return auth.response;
  const { principal, requestId } = auth;

  try {
    await publicLimit("dev-me:" + principal.userId, 60, 60);
    const workspaces = await inTransaction((tx) =>
      listAccessibleWorkspaces(
        tx,
        principal.userId,
        principal.workspaceRestricted ? principal.workspaceId : null,
      ),
    );
    const activeWorkspace = principal.workspaceId
      ? (workspaces.find((w) => w.id === principal.workspaceId) ?? null)
      : (workspaces[0] ?? null);

    return developerJson(
      {
        account: {
          id: principal.userId,
          email: principal.email,
          name: principal.name,
        },
        plan: {
          id: principal.planId,
          name: principal.planName,
          state: principal.subscriptionState,
        },
        credential: {
          id: principal.credentialId,
          source: principal.source,
          clientKind: principal.clientKind,
          scopes: principal.scopes,
          workspaceRestricted: principal.workspaceRestricted,
          expiresAt: principal.expiresAt.toISOString(),
        },
        workspace: activeWorkspace
          ? { id: activeWorkspace.id, name: activeWorkspace.name, role: activeWorkspace.role }
          : null,
        workspaceCount: workspaces.length,
      },
      200,
      requestId,
    );
  } catch (error) {
    return developerError(error, requestId);
  }
}
