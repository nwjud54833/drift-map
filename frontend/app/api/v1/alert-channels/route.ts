import { createAlertChannel, createChannelSchema } from "@/lib/monitoring/config";
import { assertMonitorsEnabled } from "@/lib/monitoring/limits";
import { admit, inTransaction } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";
import { apiError, readJsonBody, requireAuthenticatedMutation, requireAuthenticatedUser } from "@/lib/server/api";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;
  try {
    await admit(auth.userId, "billing.read");
    const channels = await inTransaction((tx) =>
      tx.alertChannel.findMany({
        where: { userId: auth.userId },
        orderBy: { createdAt: "desc" },
        select: { id: true, kind: true, name: true, urlHint: true, events: true, enabled: true, createdAt: true },
      }),
    );
    return Response.json({ channels }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedMutation(request, { expectJsonBody: true });
  if (!auth.ok) return auth.response;
  const parsed = createChannelSchema.safeParse(await readJsonBody(request, 4096).catch(() => null));
  if (!parsed.success) return apiError("Invalid alert channel configuration.", 400);
  try {
    assertMonitorsEnabled();
    await admit(auth.userId, "workspace.create");
    const channel = await inTransaction((tx) => createAlertChannel(tx, auth.userId, parsed.data));
    return Response.json({ channel }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}
