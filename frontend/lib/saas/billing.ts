import { notify } from "./notifications";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Checkout, Subscription } from "@/generated/prisma/client";
import { Denied } from "./policy";
import { inTransaction, lockCustomer, type Tx } from "./ledger";

export interface BillingProvider {
  checkout(order: Checkout, name: string, customer?: string): Promise<{ session: string; url: string }>;
  session(id: string): Promise<{ id: string; customer: string; subscription: string; status: string }>;
  subscription(id: string): Promise<RemoteSubscription>;
  cancel(id: string): Promise<void>;
}
const unavailable = () => new Denied("Test billing is unavailable.", 503, "provider");
export function testBillingEnabled() {
  const database = process.env.DATABASE_URL;
  if (!database || !URL.canParse(database)) return false;
  const target = new URL(database);
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
    target.pathname !== "/driftmap_test" ||
    Array.from(target.searchParams.keys()).some((key) => key !== "schema") ||
    target.searchParams.get("schema") !== "driftmap_test"
  )
    return false;
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.DRIFTMAP_BILLING === "stripe_test" &&
    !!process.env.STRIPE_TEST_SECRET_KEY?.startsWith("sk_test_") &&
    !!process.env.STRIPE_TEST_WEBHOOK_SECRET?.startsWith("whsec_")
  );
}

const ref = z
  .string()
  .regex(/^[a-z]+_[A-Za-z0-9_]+$/)
  .max(200);
const remoteSchema = z.object({
  livemode: z.literal(false),
  id: ref,
  customer: ref,
  status: z.string(),
  cancel_at_period_end: z.boolean(),
  metadata: z.object({ order: z.string().uuid() }),
  items: z.object({
    data: z
      .array(
        z.object({
          current_period_start: z.number().int(),
          current_period_end: z.number().int(),
          quantity: z.literal(1),
          price: z.object({
            currency: z.literal("inr"),
            unit_amount: z.number().int(),
            recurring: z.object({ interval: z.enum(["month", "year"]), interval_count: z.literal(1) }),
          }),
        }),
      )
      .length(1),
  }),
});
type RemoteSubscription = z.infer<typeof remoteSchema>;

async function stripe(path: string, body?: Record<string, string>, key?: string) {
  if (!testBillingEnabled()) throw unavailable();
  const response = await fetch("https://api.stripe.com/v1/" + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
    headers: {
      Authorization: "Bearer " + process.env.STRIPE_TEST_SECRET_KEY,
      "Stripe-Version": "2025-04-30.basil",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: body ? new URLSearchParams(body) : undefined,
  });
  if (!response.ok) throw unavailable();
  const result = await response.json();
  if (result.livemode !== false) throw unavailable();
  return result;
}

export const testStripe: BillingProvider = {
  async checkout(order, name, customer) {
    const data = await stripe(
      "checkout/sessions",
      {
        mode: "subscription",
        ...(customer ? { customer } : {}),
        "subscription_data[metadata][order]": order.id,
        "metadata[order]": order.id,
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": "inr",
        "line_items[0][price_data][unit_amount]": String(order.paise),
        "line_items[0][price_data][product_data][name]": "DriftMap " + name,
        "line_items[0][price_data][recurring][interval]": order.cycle === "monthly" ? "month" : "year",
        allow_promotion_codes: "true",
        expires_at: String(Math.floor(+order.expiresAt / 1000)),
        success_url: "http://localhost:3000/billing?checkout=returned",
        cancel_url: "http://localhost:3000/billing",
      },
      order.id,
    );
    if (new URL(data.url).origin !== "https://checkout.stripe.com" || !data.id.startsWith("cs_test_"))
      throw unavailable();
    return { session: data.id as string, url: data.url as string };
  },
  async session(id) {
    return z
      .object({ id: ref, customer: ref, subscription: ref, status: z.literal("complete") })
      .parse(await stripe("checkout/sessions/" + ref.parse(id)));
  },
  async subscription(id) {
    return remoteSchema.parse(await stripe("subscriptions/" + ref.parse(id)));
  },
  async cancel(id) {
    await stripe("subscriptions/" + ref.parse(id), { cancel_at_period_end: "true" });
  },
};

export async function beginCheckout(
  tx: Tx,
  s: Subscription,
  planId: string,
  cycle: Checkout["cycle"],
  provider = testStripe,
) {
  if (!testBillingEnabled()) throw unavailable();
  const plan = await tx.plan.findUnique({ where: { id: planId } });
  if (!plan?.available || !plan.selfServe || plan.currency !== "INR" || plan.id === "free")
    throw new Denied("Plan unavailable.", 403, "plan");
  const paise = cycle === "annual" ? plan.annualPaise : plan.monthlyPaise;
  if (paise <= 0) throw new Denied("Contact the owner for this plan.", 403, "pricing");
  const userId = s.userId;
  if ((s.providerRef && s.status !== "canceled") || s.suspended)
    throw new Denied("Manage the current subscription first.", 409, "subscription");
  const pending = await tx.checkout.findFirst({
    where: { userId, subscriptionRef: null, expiresAt: { gt: new Date() } },
  });
  if (pending)
    throw new Denied(
      "An existing checkout is still pending. Check billing history before retrying.",
      409,
      "pending",
    );
  const customer = await tx.billingCustomer.findUnique({ where: { userId } });
  const order = await tx.checkout.create({
    data: { userId, planId, cycle, paise, expiresAt: new Date(Date.now() + 3600000) },
  });
  const result = await provider.checkout(order, plan.name, customer?.externalId);
  await tx.checkout.update({ where: { id: order.id }, data: { sessionRef: result.session } });
  return { url: result.url };
}

export async function cancel(tx: Tx, s: Subscription, provider = testStripe) {
  if (s.cancelAtEnd) return;
  if (
    !s.endsAt ||
    s.endsAt <= new Date() ||
    !["active", "trialing", "past_due"].includes(s.status) ||
    s.planId === "free"
  )
    throw new Denied("No renewable subscription.", 409, "not_renewable");
  if (s.providerRef) await provider.cancel(s.providerRef);
  await tx.subscription.update({ where: { userId: s.userId }, data: { cancelAtEnd: true } });
  const change = await tx.subscriptionHistory.create({
    data: { userId: s.userId, action: "cancel_at_end", details: { plan: s.planId, end: s.endsAt.toISOString() } },
  });
  await notify(tx, s.userId, [
    {
      key: "change:" + change.id,
      kind: "Subscription",
      message: "Your plan will end on " + s.endsAt.toISOString().slice(0, 10) + " UTC.",
    },
  ]);
}

export function verifySignature(body: string, signature: string, secret: string, now = Date.now()) {
  const parts = signature.split(",");
  const stamp = parts.find((p) => p.startsWith("t="))?.slice(2) ?? "";
  if (!secret || !/^\d{10}$/.test(stamp) || Math.abs(now / 1000 - Number(stamp)) > 300) return false;
  const mac = createHmac("sha256", secret)
    .update(stamp + "." + body)
    .digest();
  return parts.some((p) => /^v1=[a-f0-9]{64}$/.test(p) && timingSafeEqual(mac, Buffer.from(p.slice(3), "hex")));
}

// Fetch current provider state under the customer lock. Event order and browser redirects
// never determine the plan. Historical checkouts cannot resurrect a previous subscription.
export async function reconcile(tx: Tx, order: Checkout, provider = testStripe) {
  if (!order.sessionRef) throw unavailable();
  const userId = order.userId;
  const s = await tx.subscription.findUniqueOrThrow({ where: { userId } });
  if (order.subscriptionRef && s.providerRef !== order.subscriptionRef) return "superseded";
  if (!order.subscriptionRef) {
    const newer = await tx.checkout.findFirst({ where: { userId, createdAt: { gt: order.createdAt } } });
    if (newer || s.updatedAt > order.createdAt) return "superseded";
  }
  const session = await provider.session(order.sessionRef);
  if (session.id !== order.sessionRef || session.status !== "complete") throw unavailable();
  const remote = remoteSchema.parse(await provider.subscription(session.subscription));
  const item = remote.items.data[0];
  if (
    remote.id !== session.subscription ||
    remote.customer !== session.customer ||
    remote.metadata.order !== order.id ||
    item.price.unit_amount !== order.paise ||
    item.price.recurring.interval !== (order.cycle === "annual" ? "year" : "month") ||
    (order.subscriptionRef && remote.id !== order.subscriptionRef)
  )
    throw unavailable();
  if (!order.subscriptionRef && !["active", "trialing"].includes(remote.status)) throw unavailable();
  const customer = await tx.billingCustomer.upsert({
    where: { userId },
    create: { userId, provider: "stripe_test", externalId: remote.customer },
    update: {},
  });
  if (customer.externalId !== remote.customer) throw unavailable();
  await tx.checkout.update({ where: { id: order.id }, data: { subscriptionRef: remote.id } });
  const status =
    remote.status === "unpaid"
      ? "expired"
      : z.enum(["active", "canceled", "past_due", "trialing", "expired"]).parse(remote.status);
  const endsAt = new Date(item.current_period_end * 1000);
  const startedAt = s.providerRef === remote.id ? s.startedAt : new Date(item.current_period_start * 1000);
  const graceUntil =
    status === "past_due"
      ? s.providerRef === remote.id && s.status === "past_due"
        ? s.graceUntil
        : new Date(Math.min(Date.now(), item.current_period_start * 1000) + 3 * 86400000)
      : null;
  if (
    s.providerRef === remote.id &&
    s.status === status &&
    s.endsAt?.getTime() === +endsAt &&
    s.cancelAtEnd === remote.cancel_at_period_end
  )
    return "unchanged";
  await tx.subscription.update({
    where: { userId },
    data: {
      planId: order.planId,
      status,
      cycle: order.cycle,
      providerRef: remote.id,
      startedAt,
      endsAt,
      cancelAtEnd: remote.cancel_at_period_end,
      graceUntil,
      complimentary: false,
    },
  });
  const change = await tx.subscriptionHistory.create({
    data: {
      userId,
      action: "stripe_test.sync",
      details: { status, plan: order.planId, end: endsAt.toISOString() },
    },
  });
  await notify(tx, userId, [
    {
      key: "change:" + change.id,
      kind: "Subscription",
      message: `Test subscription updated · ${order.planId} · ${status}. No live payment was collected.`,
    },
  ]);
  return "updated";
}

const eventSchema = z.object({
  id: ref,
  livemode: z.literal(false),
  created: z.number().int().positive(),
  type: z.string().max(100),
  data: z.object({
    object: z.object({
      id: ref,
      customer: ref.nullish(),
      invoice: ref.nullish(),
      charge: ref.nullish(),
      currency: z.string().optional(),
      amount: z.number().int().safe().optional(),
      amount_paid: z.number().int().safe().optional(),
    }),
  }),
});
export async function receiveEvent(payload: unknown, provider = testStripe) {
  const event = eventSchema.parse(payload);
  if (
    !/^(checkout\.session\.completed|customer\.subscription\.(created|updated|deleted)|invoice\.(paid|payment_failed|payment_succeeded)|charge\.(refunded|dispute\..+|succeeded)|refund\..+)$/.test(
      event.type,
    )
  )
    return "ignored";
  const obj = event.data.object;
  return inTransaction(async (tx) => {
    const isCheckout = event.type === "checkout.session.completed";
    const isSub = event.type.startsWith("customer.subscription.");
    const initial = isCheckout ? await tx.checkout.findUnique({ where: { sessionRef: obj.id } }) : null;
    const customer = obj.customer
      ? await tx.billingCustomer.findUnique({ where: { externalId: obj.customer } })
      : null;
    const related = obj.charge ? await tx.paymentEvent.findFirst({ where: { reference: obj.charge } }) : null;
    const userId = initial?.userId ?? customer?.userId ?? related?.userId;
    if (!userId) throw unavailable(); // Provider retries if checkout binding has not arrived yet.
    await lockCustomer(tx, userId);
    if (await tx.paymentEvent.findUnique({ where: { id: event.id } })) return "duplicate";
    if (isCheckout || isSub || event.type.startsWith("invoice.")) {
      const s = await tx.subscription.findUniqueOrThrow({ where: { userId } });
      const subRef = isSub ? obj.id : s.providerRef;
      const order =
        initial ?? (subRef ? await tx.checkout.findUnique({ where: { subscriptionRef: subRef } }) : null);
      if (order && order.userId === userId) await reconcile(tx, order, provider);
      else if (isSub && !s.providerRef) throw unavailable();
    }
    await tx.paymentEvent.create({
      data: {
        id: event.id,
        userId,
        eventType: event.type,
        reference: obj.id,
        invoice: event.type.startsWith("invoice.") ? obj.id : obj.invoice,
        amountPaise: obj.currency === "inr" ? (obj.amount_paid ?? obj.amount) : null,
        occurredAt: new Date(event.created * 1000),
      },
    });
    return "recorded";
  });
}
