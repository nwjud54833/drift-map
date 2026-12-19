import { requireAdmin } from "@/lib/admin/access";
import { inTransaction, admit } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";
import { readJsonBody, apiError, requireSameOrigin, requireJsonContentType } from "@/lib/server/api";
import { admin } from "@/lib/intelligence/schema";
import { manage, overview } from "@/lib/intelligence/service";
async function handle(req: Request) {
  const auth = await requireAdmin({ api: true });
  if (!auth.ok) return auth.response;
  if (!auth.userId) return apiError("Owner required.", 403);
  const actor = auth.userId;
  try {
    await admit(actor, "admin.ai");
    const headers = { "Cache-Control": "private, no-store" };
    if (req.method === "GET") {
      const id = new URL(req.url).searchParams.get("customer")?.slice(0, 128) ?? "";
      return Response.json(await inTransaction((tx) => overview(tx, actor, id)), { headers });
    }
    const denied = requireSameOrigin(req) ?? requireJsonContentType(req);
    if (denied) return denied;
    const parsed = admin.safeParse(await readJsonBody(req, 64000));
    if (!parsed.success) return apiError("Review the policy fields, confirmation and audit reason.", 400);
    return Response.json(await manage(actor, parsed.data), { headers });
  } catch (e) {
    return problem(e);
  }
}
export { handle as POST, handle as GET };
