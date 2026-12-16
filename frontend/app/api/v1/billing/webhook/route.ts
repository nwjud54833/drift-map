import { receiveEvent, testBillingEnabled, verifySignature } from "@/lib/saas/billing";
import { readBoundedText } from "@/lib/server/api";
import { ipKey, publicLimit } from "@/lib/saas/ledger";
import { problem } from "@/lib/saas/policy";

export async function POST(request: Request) {
  if (!testBillingEnabled()) return new Response(null, { status: 404 });
  try {
    await publicLimit("webhook:" + ipKey(request), 240);
    const raw = await readBoundedText(request, 256 * 1024);
    if (
      !verifySignature(raw, request.headers.get("stripe-signature") ?? "", process.env.STRIPE_TEST_WEBHOOK_SECRET!)
    )
      return new Response(null, { status: 401 });
    return Response.json({ result: await receiveEvent(JSON.parse(raw)) });
  } catch (e) {
    if (e instanceof SyntaxError || e instanceof RangeError) return new Response(null, { status: 400 });
    return problem(e);
  }
}
