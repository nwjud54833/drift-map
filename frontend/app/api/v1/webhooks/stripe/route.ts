import { NextResponse } from "next/server";
import { PayloadTooLargeError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { processStripeWebhookEvent } from "@/lib/server/services/stripe-service";

export const dynamic = "force-dynamic";

const MAX_STRIPE_EVENT_BYTES = 512 * 1024;

export const POST = withApiHandler({ route: "/api/v1/webhooks/stripe" }, async (request) => {
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_STRIPE_EVENT_BYTES) {
    throw new PayloadTooLargeError("Stripe webhook event exceeds size limit.");
  }
  const result = await processStripeWebhookEvent(rawBody, request.headers.get("stripe-signature"));
  return NextResponse.json({ received: true, ...result });
});
