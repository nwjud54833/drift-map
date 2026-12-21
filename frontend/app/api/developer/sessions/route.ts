import { z } from "zod";
import { inTransaction } from "@/lib/saas/ledger";
import { Denied } from "@/lib/saas/policy";
import { readJsonBody } from "@/lib/server/api";
import {
  developerError,
  developerJson,
  requireBrowserSession,
  resolveUserOrDeveloper,
} from "@/lib/developer/identity-auth";
import { TOKEN_POLICY } from "@/lib/developer/identity-policy";
import { revokeUserSessions } from "@/lib/developer/identity-service";

export const dynamic = "force-dynamic";

const deleteSchema = z
  .object({
    sessionId: z.string().uuid().optional(),
    clientKind: z.enum(["cli", "vscode", "all"]).optional(),
  })
  .strict()
  .refine((v) => Boolean(v.sessionId || v.clientKind), "Provide sessionId or clientKind.");

export async function GET(request: Request) {
  const auth = await resolveUserOrDeveloper(request, ["profile:read"]);
  if (!auth.ok) return auth.response;

  try {
    const now = new Date();
    const sessions = await inTransaction((tx) =>
      tx.developerSession.findMany({
        where: { userId: auth.userId, revokedAt: null, expiresAt: { gt: now } },
        orderBy: { lastUsedAt: "desc" },
        select: {
          id: true,
          clientKind: true,
          clientName: true,
          deviceLabel: true,
          platform: true,
          scopes: true,
          workspaceId: true,
          createdAt: true,
          lastUsedAt: true,
          expiresAt: true,
          workspace: { select: { name: true } },
        },
      }),
    );
    return developerJson(
      {
        sessions: sessions.map((s) => ({
          id: s.id,
          clientKind: s.clientKind,
          clientName: s.clientName,
          deviceLabel: s.deviceLabel,
          platform: s.platform,
          scopes: s.scopes,
          workspaceId: s.workspaceId,
          workspaceName: s.workspace?.name ?? null,
          createdAt: s.createdAt.toISOString(),
          lastUsedAt: s.lastUsedAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
        })),
      },
      200,
      auth.requestId,
    );
  } catch (error) {
    return developerError(error, auth.requestId);
  }
}

export async function DELETE(request: Request) {
  const session = await requireBrowserSession(request, true);
  if (!session.ok) return session.response;

  try {
    const body = await readJsonBody(request, TOKEN_POLICY.maxAuthBodyBytes);
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      return developerError(new Denied("Invalid session revocation request.", 400, "invalid_request"), session.requestId);
    }
    const result = await revokeUserSessions(session.userId, parsed.data);
    return developerJson(result, 200, session.requestId);
  } catch (error) {
    return developerError(error, session.requestId);
  }
}
