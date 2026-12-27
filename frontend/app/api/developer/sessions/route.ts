import { z } from "zod";
import { inTransaction, publicLimit } from "@/lib/saas/ledger";
import { Denied } from "@/lib/saas/policy";
import { readJsonBody } from "@/lib/server/api";
import {
  correlationId,
  developerError,
  developerJson,
  extractBearerToken,
  requireBrowserSession,
  requireJsonHeader,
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
  const bearer = extractBearerToken(request);
  if (bearer && bearer.startsWith("dmp_")) {
    return developerError(
      new Denied("Personal access tokens cannot enumerate interactive sessions.", 403, "forbidden"),
      correlationId(request),
    );
  }
  const auth = await resolveUserOrDeveloper(request, ["profile:read"]);
  if (!auth.ok) return auth.response;

  try {
    await publicLimit("dev-sessions-read:" + auth.userId, 60, 60);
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
  const ctError = requireJsonHeader(request, session.requestId);
  if (ctError) return ctError;

  try {
    await publicLimit("dev-sessions-revoke:" + session.userId, 30, 60);
    const body = await readJsonBody(request, TOKEN_POLICY.maxAuthBodyBytes);
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      return developerError(new Denied("Invalid session revocation request.", 400, "invalid_request"), session.requestId);
    }
    const result = await revokeUserSessions(session.userId, parsed.data);
    return developerJson(result, 200, session.requestId);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return developerError(new Denied("Invalid JSON body.", 400, "invalid_request"), session.requestId);
    }
    if (error instanceof RangeError) {
      return developerError(new Denied("Request body is too large.", 413, "invalid_request"), session.requestId);
    }
    return developerError(error, session.requestId);
  }
}
