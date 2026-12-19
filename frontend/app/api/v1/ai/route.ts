import {
  requireAuthenticatedUser,
  requireAuthenticatedMutation,
  readJsonBody,
  apiError,
} from "@/lib/server/api";
import { inTransaction, admit } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";
import { credential } from "@/lib/intelligence/schema";
import { access } from "@/lib/intelligence/ledger";
import { changeKey } from "@/lib/intelligence/service";
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  const a = await requireAuthenticatedUser();
  if (!a.ok) return a.response;
  try {
    return Response.json(await inTransaction(async (tx) => (await access(tx, a.userId)).info), { headers });
  } catch (e) {
    return problem(e);
  }
}
export async function POST(req: Request) {
  const a = await requireAuthenticatedMutation(req, { expectJsonBody: true });
  if (!a.ok) return a.response;
  try {
    await admit(a.userId, "ai.credential");
    const d = credential.safeParse(await readJsonBody(req, 4096));
    if (!d.success) return apiError("Check provider and key.", 400);
    return Response.json(await changeKey(a.userId, d.data), { headers });
  } catch (e) {
    return problem(e);
  }
}
