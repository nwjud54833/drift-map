import { inTransaction, publicLimit } from "@/lib/saas/ledger";
import {
  developerError,
  developerJson,
  requireBrowserSession,
} from "@/lib/developer/identity-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireBrowserSession(request, false);
  if (!session.ok) return session.response;

  try {
    await publicLimit("dev-activity:" + session.userId, 60, 60);
    const events = await inTransaction((tx) =>
      tx.developerSecurityEvent.findMany({
        where: { userId: session.userId },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          event: true,
          clientKind: true,
          targetId: true,
          scopes: true,
          metadata: true,
          createdAt: true,
        },
      }),
    );
    return developerJson(
      {
        events: events.map((e) => ({
          id: e.id,
          event: e.event,
          clientKind: e.clientKind,
          targetId: e.targetId,
          scopes: e.scopes,
          metadata: e.metadata,
          createdAt: e.createdAt.toISOString(),
        })),
      },
      200,
      session.requestId,
    );
  } catch (error) {
    return developerError(error, session.requestId);
  }
}
