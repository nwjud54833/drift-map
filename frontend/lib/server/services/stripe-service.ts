import { createHmac, timingSafeEqual } from "node:crypto";
import type { OrgPlan } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, ServiceUnavailableError, UnauthorizedError } from "../errors";
import { recordAuditLog } from "./audit-service";

const SIGNATURE_TOLERANCE_SECONDS = 300;

export function verifyStripeWebhookSignature(payload: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!header || !secret) return false;
  const pairs = header.split(",").map((part) => part.trim().split("="));
  const timestampRaw = pairs.find(([k]) => k === "t")?.[1];
  const signatures = pairs.filter(([k]) => k === "v1").map(([, v]) => v).filter(Boolean);
  const timestamp = Number(timestampRaw);
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > SIGNATURE_TOLERANCE_SECONDS || !signatures.length) {
    return false;
  }
  const expected = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  return signatures.some((sig) => {
    const suppliedBuf = Buffer.from(sig, "utf8");
    return suppliedBuf.length === expectedBuf.length && timingSafeEqual(expectedBuf, suppliedBuf);
  });
}

function mapPriceOrTierToPlan(tier: unknown, status: unknown): OrgPlan {
  if (status === "canceled" || status === "unpaid" || status === "incomplete_expired") return "free";
  if (tier === "enterprise") return "enterprise";
  if (tier === "team") return "team";
  if (tier === "pro") return "pro";
  return "pro";
}

export async function processStripeWebhookEvent(rawBody: string, signatureHeader: string | null) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) throw new ServiceUnavailableError("Stripe billing webhook is not configured.");
  if (!verifyStripeWebhookSignature(rawBody, signatureHeader, secret)) {
    throw new UnauthorizedError("Invalid Stripe webhook signature.");
  }

  let event: { id?: string; type?: string; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(rawBody) as typeof event;
  } catch {
    throw new BadRequestError("Malformed Stripe event payload.");
  }

  const obj = event.data?.object ?? {};
  const metadata = (obj.metadata as Record<string, unknown> | undefined) ?? {};
  const organizationId = typeof metadata.organizationId === "string" ? metadata.organizationId : null;
  const customerId = typeof obj.customer === "string" ? obj.customer : null;
  const subscriptionId = typeof obj.subscription === "string" ? obj.subscription : typeof obj.id === "string" && event.type?.startsWith("customer.subscription.") ? obj.id : null;

  if (!organizationId && !customerId) {
    return { handled: false, reason: "no_organization_identifier" };
  }

  if (event.type === "checkout.session.completed" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const nextPlan = mapPriceOrTierToPlan(metadata.plan, obj.status);
    const where = organizationId ? { id: organizationId } : { stripeCustomerId: customerId! };
    const updated = await prisma.organization.updateMany({
      where,
      data: {
        plan: event.type === "customer.subscription.deleted" ? "free" : nextPlan,
        ...(customerId ? { stripeCustomerId: customerId } : {}),
        ...(subscriptionId ? { stripeSubscriptionId: event.type === "customer.subscription.deleted" ? null : subscriptionId } : {}),
      },
    });
    if (updated.count > 0 && organizationId) {
      await recordAuditLog({
        organizationId,
        action: "billing.plan_updated",
        targetType: "organization",
        targetId: organizationId,
        metadata: { eventType: event.type, plan: event.type === "customer.subscription.deleted" ? "free" : nextPlan },
      });
    }
    return { handled: true, updated: updated.count };
  }

  return { handled: false, reason: "event_ignored" };
}
