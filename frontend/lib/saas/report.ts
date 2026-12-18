import { type Tx, type Access, usage, observe } from "./ledger";
import { manualEnabled, recording, quotaMode } from "./rollout";
import { testBillingEnabled } from "./billing";

export async function report(tx: Tx, a: Access, administrative = false) {
  const { userId, subscription: s } = a;
  const totals = await usage(tx, a);
  const history = await tx.usageEvent.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { createdAt: true, operation: true, outcome: true, quantity: true, resource: true },
  });
  const comparisons = administrative
    ? []
    : await tx.contractDiff.findMany({
        where: { workspace: { userId } },
        orderBy: { generatedAt: "desc" },
        take: 15,
        select: { generatedAt: true, summary: true },
      });
  const bills = await tx.paymentEvent.findMany({
    where: { userId },
    orderBy: { occurredAt: "desc" },
    take: 30,
    select: { eventType: true, amountPaise: true, invoice: true, occurredAt: true },
  });
  const decision = await tx.subscriptionHistory.findFirst({
    where: { userId, action: { in: ["assign", "stripe_test.sync", "request_plan", "reject"] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, action: true, details: true },
  });
  const changes = await tx.subscriptionHistory.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { createdAt: true, action: true, details: true },
  });
  return {
    pending:
      decision?.action === "request_plan"
        ? {
            id: decision.id,
            plan: (decision.details as { plan: string }).plan,
            cycle: (decision.details as { cycle: string }).cycle,
          }
        : null,
    subscription: {
      plan: a.plan.name,
      id: a.plan.id,
      assigned: s.planId,
      status: a.state,
      cycle: s.cycle,
      complimentary: s.complimentary,
      startedAt: s.startedAt,
      endsAt: s.endsAt,
      graceUntil: s.graceUntil,
      cancelAtEnd: s.cancelAtEnd,
      managed: !!s.providerRef,
    },
    entitlements: { limits: a.limits, features: a.features, observing: observe() },
    usage: totals,
    history: history.map((e) => ({ ...e, quantity: Number(e.quantity) })),
    changes: changes.map(({ createdAt, action, details }) => {
      const doc = details as Record<string, unknown> | null;
      const info = [
        doc?.planId ?? doc?.plan,
        doc?.cycle,
        doc?.status,
        doc?.endsAt ?? doc?.end,
        doc?.suspended === true ? "suspended" : doc?.suspended === false ? "reactivated" : null,
      ]
        .filter((x): x is string => typeof x === "string")
        .join(" · ");
      return { createdAt, action, info };
    }),
    comparisons,
    invoices: bills.map((b) => ({
      ...b,
      amountPaise: b.amountPaise === null ? null : Number(b.amountPaise),
    })),
    testBilling: testBillingEnabled(),
    manual: manualEnabled(),
    recording: recording(),
    quotaMode: quotaMode(),
  };
}
export type Report = Awaited<ReturnType<typeof report>>;
