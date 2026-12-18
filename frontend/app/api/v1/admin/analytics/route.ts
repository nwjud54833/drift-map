import { requireAdmin } from "@/lib/admin/access";
import { analytics } from "@/lib/saas/analytics";
import { admit, inTransaction } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";
import { apiError } from "@/lib/server/api";

export async function GET(req: Request) {
  const admin = await requireAdmin({ api: true });
  if (!admin.ok) return admin.response;
  const id = admin.userId;
  if (!id) return apiError("Not found.", 404);
  try {
    await admit(id, "admin.analytics");
    const days = Number(new URL(req.url).searchParams.get("days") ?? 30);
    const data = await inTransaction((tx) => analytics(tx, id, days));
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}
