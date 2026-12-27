import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { inTransaction } from "@/lib/saas/ledger";
import { listAccessibleWorkspaces } from "@/lib/developer/identity-service";
import { DeveloperAccessDashboard } from "./dashboard-client";
import "@/app/auth/developer/developer-access.css";

export const metadata = {
  title: "Developer Access | DriftMap",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function DeveloperAccessPage() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/signin?callbackUrl=%2Fsettings%2Fdeveloper-access");

  const data = await inTransaction(async (tx) => {
    const now = new Date();
    const [sessions, tokens, events, workspaces, ciGrants] = await Promise.all([
      tx.developerSession.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: now } },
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
      tx.personalAccessToken.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          name: true,
          tokenPrefix: true,
          scopes: true,
          workspaceId: true,
          createdAt: true,
          lastUsedAt: true,
          expiresAt: true,
          revokedAt: true,
          revocationReason: true,
          workspace: { select: { name: true } },
        },
      }),
      tx.developerSecurityEvent.findMany({
        where: { userId },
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
      listAccessibleWorkspaces(tx, userId),
      tx.accessGrant.findMany({
        where: { userId, kind: "ci", revokedAt: null, expiresAt: { gt: now } },
        select: { id: true, workspaceId: true, issuedAt: true, expiresAt: true },
      }),
    ]);

    return {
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
      tokens: tokens.map((t) => ({
        id: t.id,
        name: t.name,
        tokenPrefix: t.tokenPrefix,
        scopes: t.scopes,
        workspaceId: t.workspaceId,
        workspaceName: t.workspace?.name ?? null,
        createdAt: t.createdAt.toISOString(),
        lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
        expiresAt: t.expiresAt.toISOString(),
        revokedAt: t.revokedAt?.toISOString() ?? null,
        revocationReason: t.revocationReason,
      })),
      events: events.map((e) => ({
        id: e.id,
        event: e.event,
        clientKind: e.clientKind,
        targetId: e.targetId,
        scopes: e.scopes,
        metadata: e.metadata as Record<string, unknown>,
        createdAt: e.createdAt.toISOString(),
      })),
      workspaces: workspaces.map((w) => ({ id: w.id, name: w.name, role: w.role })),
      ciGrantCount: ciGrants.length,
    };
  });

  return (
    <main className="da-shell">
      <DeveloperAccessDashboard
        email={session.user?.email ?? session.user?.name ?? "Signed-in account"}
        initial={data}
      />
    </main>
  );
}
