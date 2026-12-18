import { Prisma } from "@/generated/prisma/client";
import { staff } from "./staff";
export { staff } from "./staff";
import { subscriptionState } from "./analytics";
import { notify, thresholds } from "./notifications";
import { z } from "zod";
import type { StaffRole } from "@/generated/prisma/client";
import { maskEmail } from "@/lib/admin/helpers";
import { changeCounter, entitlement, lockCustomer, periodFor, type Tx } from "./ledger";
import { Denied, featuresSchema, limitsSchema, monthBoundary } from "./policy";
import { reconcile } from "./billing";
import { manualEnabled, quotaMode, recording } from "./rollout";
import { currencies } from "./prices";
import { report } from "./report";

const id = z.string().min(1).max(128);
const plan = z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/);
const cycle = z.enum(["monthly", "annual"]);
const confirmed = { confirm: z.literal(true), reason: z.string().trim().min(5).max(240) };
const money = z.number().int().min(0).max(100000000);
export const adminCommand = z.discriminatedUnion("action", [
  z
    .object({ ...confirmed, action: z.literal("announce"), message: z.string().trim().min(1).max(500) })
    .strict(),
  z
    .object({ ...confirmed, action: z.literal("note"), userId: id, note: z.string().trim().min(1).max(1000) })
    .strict(),
  z.object({ ...confirmed, action: z.literal("reject"), userId: id, requestId: id }).strict(),
  z
    .object({
      ...confirmed,
      action: z.literal("plan"),
      id: plan,
      name: z.string().trim().min(1).max(60),
      durationDays: z.number().int().min(1).max(3650).nullable().optional(),
      currency: z.enum(currencies).optional(),
      monthlyPaise: money,
      annualPaise: money,
      available: z.boolean(),
      selfServe: z.boolean(),
      features: featuresSchema,
      limits: limitsSchema,
    })
    .strict(),
  z
    .object({
      ...confirmed,
      action: z.literal("assign"),
      requestId: id.optional(),
      userId: id,
      planId: plan,
      cycle,
      status: z.enum(["active", "trialing", "past_due", "canceled", "expired"]),
      complimentary: z.boolean(),
      days: z.number().int().min(1).max(3650).optional(),
    })
    .strict(),
  z
    .object({
      ...confirmed,
      action: z.literal("override"),
      userId: id,
      limits: limitsSchema.partial(),
      features: featuresSchema.partial(),
      days: z.number().int().min(1).max(3650).optional(),
    })
    .strict(),
  z.object({ ...confirmed, action: z.literal("expiry"), userId: id, endsAt: z.iso.datetime() }).strict(),
  z.object({ ...confirmed, action: z.literal("revoke"), userId: id, grantId: z.uuid() }).strict(),
  z.object({ ...confirmed, action: z.literal("suspend"), userId: id, suspended: z.boolean() }).strict(),
  z
    .object({
      ...confirmed,
      action: z.literal("adjust"),
      userId: id,
      resource: z.enum(["comparisons", "ci", "apiRequests"]),
      delta: z
        .number()
        .int()
        .min(-1000000000)
        .max(1000000000)
        .refine((v) => v !== 0),
    })
    .strict(),
  z.object({ ...confirmed, action: z.literal("reconcile"), userId: id }).strict(),
]);
type Command = z.infer<typeof adminCommand>;
export function permitted(role: StaffRole, action: Command["action"]) {
  return role === "owner" || (role === "billing" && ["adjust", "reconcile"].includes(action));
}

export async function audit(tx: Tx, actorId: string, action: string, target: string, details: unknown) {
  const json = JSON.parse(JSON.stringify(details)) as Prisma.InputJsonValue;
  await tx.adminAudit.create({ data: { actorId, action, target, details: json } });
}

export async function administer(tx: Tx, actorId: string, cmd: Command) {
  const role = await staff(tx, actorId);
  if (!permitted(role, cmd.action)) throw new Denied("Owner approval required.", 403, "role");
  if (!manualEnabled() && ["assign", "override", "expiry", "reject"].includes(cmd.action))
    throw new Denied("Manual changes are paused.", 403, "manual");
  if (cmd.action === "announce") {
    const entry = await tx.adminAudit.create({
      data: {
        action: "announce",
        actorId,
        target: "all",
        details: { message: cmd.message, reason: cmd.reason },
      },
    });
    await tx.$executeRaw`INSERT INTO "Notification" ("userId",key,kind,message) SELECT id,${"announce:" + entry.id},'Announcement',${cmd.message} FROM "User" ON CONFLICT DO NOTHING`;
    return;
  }
  if (cmd.action === "plan") {
    const { id, name, features, limits, monthlyPaise, annualPaise, available, selfServe } = cmd;
    if (id === "free" && (monthlyPaise || annualPaise || !available || selfServe || cmd.durationDays))
      throw new Denied("The fallback plan must remain free and available.", 409, "free");
    if (selfServe && Boolean(monthlyPaise) !== Boolean(annualPaise))
      throw new Denied("Set both prices or use zero for both to accept quote requests.", 409, "prices");
    if (selfServe && cmd.durationDays) throw new Denied("Custom terms are manual only.", 409, "duration");
    await tx.$queryRaw`SELECT id FROM "Plan" WHERE id=${id} FOR UPDATE`;
    const before = await tx.plan.findUnique({ where: { id } });
    const data = {
      name,
      currency: cmd.currency ?? before?.currency ?? "INR",
      features,
      limits,
      monthlyPaise,
      annualPaise,
      available,
      selfServe,
      durationDays: cmd.durationDays ?? null,
    };
    await tx.plan.upsert({ where: { id }, update: data, create: { id, ...data } });
    await audit(tx, actorId, "plan", id, { before, after: data, reason: cmd.reason });
    return;
  }
  const { userId } = cmd;
  if (cmd.action === "note") {
    await lockCustomer(tx, userId);
    await audit(tx, actorId, "note", userId, { note: cmd.note, reason: cmd.reason });
    return;
  }
  if (userId === actorId) throw new Denied("Self-management is disabled.", 403, "self");
  if (role !== "owner" && (await tx.adminRole.findUnique({ where: { userId } })))
    throw new Denied("Staff account changes require an owner.", 403, "role");
  await lockCustomer(tx, userId);
  const a = await entitlement(tx, userId);
  const now = a.now;
  const s = a.subscription;
  const where = { userId };
  const details: Record<string, unknown> = { ...cmd };
  let notice = "";
  if (cmd.action === "assign" || cmd.action === "reject") {
    const recent = await tx.subscriptionHistory.findFirst({
      where: { userId, action: { in: ["assign", "request_plan", "stripe_test.sync", "reject"] } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const pending = recent?.action === "request_plan" ? recent : null;
    if (cmd.requestId && cmd.requestId !== pending?.id)
      throw new Denied("Request changed. Refresh the customer.", 409, "stale_request");
    if (cmd.action === "reject") {
      notice = "Your upgrade request was declined. Your current plan is unchanged.";
    } else if (pending) {
      const choice = pending.details as { plan: string; cycle: string };
      if (
        choice.plan === cmd.planId &&
        choice.cycle === cmd.cycle &&
        ["active", "trialing"].includes(cmd.status)
      )
        notice = "Your plan request was approved. ";
      else if (cmd.requestId)
        throw new Denied("The selected plan or term does not match the request.", 409, "plan");
      else notice = "Your pending request was replaced by a manual plan change. ";
    }
  }
  if (cmd.action === "reject") {
    details.requestId = cmd.requestId;
  } else if (cmd.action === "assign") {
    if (s.providerRef && s.status !== "canceled")
      throw new Denied("Cancel and reconcile the managed subscription first.", 409, "managed");
    await tx.$queryRaw`SELECT id FROM "Plan" WHERE id=${cmd.planId} FOR SHARE`;
    const next = await tx.plan.findUnique({ where: { id: cmd.planId } });
    if (!next?.available) throw new Denied("Plan unavailable.", 409, "plan");
    if (cmd.status === "trialing" && !cmd.days) throw new Denied("Choose a trial duration.", 409, "duration");
    notice += `Your subscription changed to ${next.name} (${cmd.status}).`;
    // Preserve the quote at the time of assignment. Later catalog edits must not rewrite it.
    if (!cmd.days && !next.durationDays)
      details.quotedMinor = cmd.cycle === "monthly" ? next.monthlyPaise : next.annualPaise;
    details.currency = next.currency;
    const duration = cmd.days ?? next.durationDays;
    if (duration) details.fixedDays = duration;
    const endsAt = duration
      ? new Date(+now + duration * 86400000)
      : cmd.planId === "free" || cmd.complimentary
        ? null
        : monthBoundary(now, cmd.cycle === "monthly" ? 1 : 12);
    if (
      cmd.planId !== "free" &&
      !cmd.complimentary &&
      s.endsAt &&
      s.planId === cmd.planId &&
      s.cycle === cmd.cycle &&
      !cmd.days &&
      cmd.status === "active"
    ) {
      // Renew from the later of the paid-through date and today.
      if (s.endsAt > now && ["active", "past_due"].includes(s.status))
        endsAt?.setTime(
          duration
            ? +s.endsAt + duration * 86400000
            : +monthBoundary(s.endsAt, cmd.cycle === "monthly" ? 1 : 12),
        );
    }
    await tx.subscription.update({
      where,
      data: {
        planId: cmd.planId,
        cycle: cmd.cycle,
        status: cmd.status,
        complimentary: cmd.complimentary,
        startedAt: s.planId === "free" || a.state === "expired" || a.state === "canceled" ? now : s.startedAt,
        endsAt,
        graceUntil: cmd.status === "past_due" ? (s.graceUntil ?? new Date(+now + 3 * 86400000)) : null,
        cancelAtEnd: false,
        providerRef: null,
      },
    });
    details.endsAt = endsAt;
    details.previous = { plan: s.planId, state: s.status, cycle: s.cycle, endsAt: s.endsAt };
  } else if (cmd.action === "expiry") {
    const end = new Date(cmd.endsAt);
    if (s.providerRef || s.planId === "free" || !["active", "trialing"].includes(s.status) || end <= now)
      throw new Denied("Choose a future end for an active manual plan or trial.", 409, "expiry");
    details.previous = s.endsAt;
    await tx.subscription.update({ where, data: { endsAt: end } });
    notice = "Your subscription expiration changed to " + end.toISOString().slice(0, 10) + " UTC.";
  } else if (cmd.action === "revoke") {
    const result = await tx.accessGrant.updateMany({
      where: { userId, id: cmd.grantId, revokedAt: null },
      data: { revokedAt: now },
    });
    if (!result.count) throw new Denied("Credential unavailable.", 409, "grant");
  } else if (cmd.action === "suspend") {
    await tx.subscription.update({ where, data: { suspended: cmd.suspended } });
    notice = cmd.suspended ? "Your account was suspended." : "Your account was reactivated.";
  } else if (cmd.action === "override") {
    const data = {
      limits: cmd.limits,
      features: cmd.features,
      expiresAt: cmd.days ? new Date(+now + cmd.days * 86400000) : null,
    };
    notice = "Your individual plan allowances changed. Review your current limits in Billing.";
    details.previous = await tx.customerOverride.findUnique({ where });
    await tx.customerOverride.upsert({ where, create: { userId, ...data }, update: data });
  } else if (cmd.action === "adjust") {
    const period = await periodFor(tx, a);
    const newUsage = await changeCounter(tx, period.id, cmd.resource, cmd.delta);
    details.newUsage = newUsage;
    await tx.usageEvent.create({
      data: { userId, operation: "adjust", outcome: "adjusted", resource: cmd.resource, quantity: cmd.delta },
    });
    if (cmd.delta > 0) {
      await notify(
        tx,
        userId,
        thresholds(cmd.resource, newUsage, a.limits[cmd.resource], period.start.toISOString()),
      );
    }
  } else {
    const order = await tx.checkout.findFirst({
      where: s.providerRef ? { userId, subscriptionRef: s.providerRef } : { userId },
      orderBy: { createdAt: "desc" },
    });
    if (!order) throw new Denied("No checkout to reconcile.", 409, "checkout");
    details.result = await reconcile(tx, order);
  }
  await audit(tx, actorId, cmd.action, userId, details);
  const event = await tx.subscriptionHistory.create({
    data: { userId, action: cmd.action, details: JSON.parse(JSON.stringify(details)) },
  });
  if (notice)
    await notify(tx, userId, [
      {
        key: "change:" + event.id,
        kind: cmd.action === "reject" ? "Request" : "Subscription",
        message: notice,
      },
    ]);
}

export async function administration(tx: Tx, actorId: string, params: URLSearchParams) {
  const role = await staff(tx, actorId);
  const target = params.get("user");
  const query = params.get("q")?.trim().slice(0, 100);
  const filter = params.get("plan")?.slice(0, 48);
  const page = Math.max(0, Math.min(100000, Number.parseInt(params.get("page") ?? "0") || 0));
  const status = params.get("state");
  const sort = params.get("sort");
  const order =
    sort === "activity"
      ? Prisma.sql`activity DESC NULLS LAST`
      : sort === "plan"
        ? Prisma.sql`s."planId"`
        : sort === "oldest"
          ? Prisma.sql`u."registeredAt" ASC NULLS LAST`
          : Prisma.sql`u."registeredAt" DESC NULLS LAST`;
  const rows = await tx.$queryRaw<
    {
      id: string;
      email: string | null;
      registeredAt: Date | null;
      activity: Date | null;
      state: string;
      planId: string;
      suspended: boolean;
    }[]
  >`
 SELECT u.id,u.email,u."registeredAt",s."planId",s.suspended,${subscriptionState} AS state,
 (SELECT max(e."createdAt") FROM "UsageEvent" e WHERE e."userId"=u.id AND e.outcome='ok') AS activity
 FROM "User" u JOIN "Subscription" s ON s."userId"=u.id
 WHERE TRUE
 ${filter ? Prisma.sql`AND s."planId"=${filter}` : Prisma.empty}
 ${status ? Prisma.sql`AND (${subscriptionState})=${status}` : Prisma.empty}
 ${query ? Prisma.sql`AND (strpos(lower(u.email),lower(${query}))>0 OR u.id=${query})` : Prisma.empty}
 ORDER BY ${order},u.id LIMIT 26 OFFSET ${page * 25}`;
  const users = rows.map(({ planId, state, suspended, ...u }) => ({
    ...u,
    subscription: { planId, status: state, suspended },
  }));
  const plans = await tx.plan.findMany({ orderBy: { monthlyPaise: "asc" } });
  const distribution = await tx.$queryRaw<
    { planId: string; status: string; suspended: boolean; complimentary: boolean; _count: number }[]
  >`
    WITH states AS (SELECT "planId",suspended,complimentary,${subscriptionState} AS state FROM "Subscription" s)
    SELECT CASE WHEN state IN ('canceled','expired') THEN 'free' ELSE "planId" END AS "planId",
      state AS status,suspended,complimentary,count(*)::int AS "_count"
      FROM states GROUP BY 1,2,3,4`;
  const since = new Date(Date.now() - 29 * 86400000);
  since.setUTCHours(0, 0, 0, 0);
  const eventRows = await tx.usageEvent.groupBy({
    by: ["outcome", "resource"],
    where: { createdAt: { gte: since } },
    _count: true,
    _sum: { quantity: true },
  });
  const events = eventRows.map(({ _sum, ...e }) => ({ ...e, total: Number(_sum.quantity ?? 0) }));
  const total = await tx.user.count();
  const active = await tx.$queryRaw<
    { count: number }[]
  >`SELECT count(distinct "userId")::int FROM "UsageEvent" WHERE outcome='ok' AND "createdAt">=${since}`;
  const bytes = Number((await tx.storageEntry.aggregate({ _sum: { bytes: true } }))._sum.bytes ?? 0);
  const cursor = params.get("before");
  const auditBefore = cursor
    ? await tx.adminAudit.findUnique({
        where: { id: cursor.slice(0, 80) },
        select: { id: true, createdAt: true },
      })
    : null;
  const auditPage = Math.max(0, Math.min(100000, parseInt(params.get("audit") ?? "0", 10) || 0));
  const auditLog = await tx.adminAudit.findMany({
    where: {
      ...(target ? { target } : {}),
      ...(auditBefore
        ? {
            OR: [
              { createdAt: { lt: auditBefore.createdAt } },
              { createdAt: auditBefore.createdAt, id: { lte: auditBefore.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: auditPage * 25,
    take: 26,
    select: {
      id: true,
      createdAt: true,
      actorId: true,
      action: true,
      target: true,
      details: role === "owner",
    },
  });
  const payments =
    role === "analyst"
      ? []
      : await tx.paymentEvent.findMany({
          orderBy: { occurredAt: "desc" },
          take: 25,
          select: {
            userId: true,
            eventType: true,
            invoice: true,
            occurredAt: true,
            amountPaise: true,
          },
        });
  const requestPage = Math.max(0, Math.min(100000, parseInt(params.get("pending") ?? "0") || 0));
  const requests =
    role !== "owner"
      ? []
      : await tx.$queryRaw<{ userId: string; plan: string; cycle: string; createdAt: Date }[]>`
    SELECT "userId", details->>'plan' AS plan, details->>'cycle' AS cycle, "createdAt"
    FROM (SELECT DISTINCT ON ("userId") "userId", details, action, "createdAt"
      FROM "SubscriptionHistory" WHERE action IN ('assign','stripe_test.sync','request_plan','reject')
      ORDER BY "userId","createdAt" DESC,id DESC) latest
    WHERE action='request_plan' ORDER BY "createdAt" DESC,"userId" LIMIT 21 OFFSET ${requestPage * 20}`;
  let customer = null;
  if (target) {
    await lockCustomer(tx, target);
    const data = await report(tx, await entitlement(tx, target), true);
    const last = await tx.usageEvent.findFirst({
      where: { userId: target, outcome: "ok" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const profile = await tx.user.findUniqueOrThrow({
      where: { id: target },
      select: { registeredAt: true, email: true },
    });
    const overrides = await tx.customerOverride.findUnique({ where: { userId: target } });
    customer = {
      ...data,
      overrides,
      lastActivity: last?.createdAt ?? null,
      registeredAt: profile.registeredAt,
      email: maskEmail(profile.email),
      id: target,
      invoices: role === "analyst" ? [] : data.invoices,
      comparisons: [],
      usage: { ...data.usage, grants: role === "owner" ? data.usage.grants : [], workspaces: [] },
    };
  }
  await audit(tx, actorId, "inspect", target ?? "customers", { filtered: !!query, page });
  return {
    plans,
    role,
    customer,
    page,
    hasMore: users.length > 25,
    total,
    active: active[0].count,
    distribution,
    events,
    bytes,
    requests: requests.slice(0, 20),
    requestPage,
    moreRequests: requests.length > 20,
    manual: manualEnabled(),
    quotaMode: quotaMode(),
    recording: recording(),
    auditPage,
    auditCursor: auditBefore?.id ?? auditLog[0]?.id,
    moreAudit: auditLog.length > 25,
    auditLog: auditLog.slice(0, 25).map(({ details, ...row }) => ({
      note:
        role === "owner" &&
        row.action === "note" &&
        details &&
        typeof details === "object" &&
        "note" in details &&
        typeof details.note === "string"
          ? details.note
          : null,
      ...row,
      reason:
        role === "owner" &&
        details &&
        typeof details === "object" &&
        "reason" in details &&
        typeof details.reason === "string"
          ? details.reason
          : null,
    })),
    payments: payments.map((p) => ({
      ...p,
      amountPaise: p.amountPaise === null ? null : Number(p.amountPaise),
    })),
    users: users.slice(0, 25).map((u) => ({ ...u, email: maskEmail(u.email) })),
  };
}
export type Administration = Awaited<ReturnType<typeof administration>>;
