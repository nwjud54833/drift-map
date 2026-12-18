import { requireAdmin } from "@/lib/admin/access";
import { adminCommand, administer, administration } from "@/lib/saas/admin";
import { admit, digest, inTransaction } from "@/lib/saas/ledger";
import { Denied, problem } from "@/lib/saas/policy";
import { apiError, requireJsonContentType, requireSameOrigin, readJsonBody } from "@/lib/server/api";

async function handle(request: Request) {
  try {
    const admin = await requireAdmin({ api: true });
    if (!admin.ok) return admin.response;
    const id = admin.userId;
    if (!id) return apiError("Access denied.", 403);
    await admit(id, "admin.commerce");
    if (request.method === "GET") {
      const result = await inTransaction((tx) => administration(tx, id, new URL(request.url).searchParams));
      return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
    }
    const bad = requireSameOrigin(request) ?? requireJsonContentType(request);
    if (bad) return bad;
    const input = adminCommand.safeParse(await readJsonBody(request, 16384).catch(() => null));
    if (!input.success) return apiError("Check the fields, confirmation and reason.", 400);
    const key = request.headers.get("idempotency-key");
    if (input.data.action === "announce" && !key)
      return apiError("An idempotency key is required for announcements.", 400);
    if (key !== null && !/^[\x21-\x7e]{1,256}$/.test(key)) return apiError("Invalid idempotency key.", 400);
    await inTransaction(async (tx) => {
      if (key) {
        const inserted = await tx.usageEvent.createMany({
          data: [{ userId: id, operation: "admin.mutation", requestHash: digest(key), outcome: "admin" }],
          skipDuplicates: true,
        });
        if (!inserted.count)
          throw new Denied("Action already recorded. Refresh to verify.", 409, "already_completed");
      }
      await administer(tx, id, input.data);
    });
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return problem(e);
  }
}
export const GET = handle;
export const POST = handle;
