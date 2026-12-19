import { notify, thresholds } from "./notifications";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { quotaMode, recording } from "./rollout";
import {
  utcDay,
  accessState,
  featuresSchema,
  limitsSchema,
  windowFor,
  Denied,
  labels,
  type Resource,
} from "./policy";

export type Tx = Prisma.TransactionClient;
export const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export const observe = () => quotaMode() === "observe";

// Scope raw SQL to the same schema as PrismaPg, including isolated integration databases.
export async function inTransaction<T>(fn: (tx: Tx) => Promise<T>, deadlineAt?: number) {
  const remaining = deadlineAt === undefined ? Infinity : deadlineAt - Date.now();
  if (remaining < 50) throw new Error("Transaction budget exhausted");
  const maxWait = Math.min(10000, Math.floor(remaining / 4));
  const timeout = Math.min(15000, remaining - maxWait);
  return prisma.$transaction(
    async (tx) => {
      const schema = new URL(process.env.DATABASE_URL!).searchParams.get("schema");
      await tx.$queryRaw`SELECT set_config('TimeZone','UTC',true),
      set_config('search_path',quote_ident(${schema || "public"}),true)`;
      if (deadlineAt !== undefined) {
        const ms = Math.min(timeout, deadlineAt - Date.now());
        if (ms <= 0) throw new Error("Transaction budget exhausted");
        await tx.$queryRaw`SELECT set_config('statement_timeout', ${String(ms)}, true)`;
      }
      const result = await fn(tx);
      if (deadlineAt !== undefined && Date.now() >= deadlineAt) throw new Error("Transaction budget exhausted");
      return result;
    },
    { maxWait, timeout },
  );
}

export async function lockCustomer(tx: Tx, userId: string) {
  const rows = await tx.$queryRaw<
    { userId: string }[]
  >`SELECT "userId" FROM "Subscription" WHERE "userId"=${userId} FOR UPDATE`;
  if (!rows.length) throw new Denied("Account not found.", 403, "account_missing");
}

export async function entitlement(tx: Tx, userId: string, now = new Date()) {
  const subscription = await tx.subscription.findUnique({ where: { userId } });
  if (!subscription) throw new Denied("Invalid account.", 401, "account_missing");
  const state = accessState(subscription, now);
  const planId = state === "expired" || state === "canceled" ? "free" : subscription.planId;
  // Keep plan edits ordered with quota reservations, without locking other customers.
  await tx.$queryRaw`SELECT id FROM "Plan" WHERE id=${planId} FOR SHARE`;
  const plan = await tx.plan.findUniqueOrThrow({ where: { id: planId } });
  const override = await tx.customerOverride.findUnique({ where: { userId } });
  const custom = override && (!override.expiresAt || override.expiresAt > now) ? override : null;
  const limits = { ...limitsSchema.parse(plan.limits), ...limitsSchema.partial().parse(custom?.limits ?? {}) };
  const features = {
    ...featuresSchema.parse(plan.features),
    ...featuresSchema.partial().parse(custom?.features ?? {}),
  };
  return { userId, subscription, plan, state, limits, features, now };
}
export type Access = Awaited<ReturnType<typeof entitlement>>;

// Callers hold the customer's subscription lock. Never replace an open period during a plan change.
export async function periodFor(tx: Tx, a: Access) {
  const last = await tx.usagePeriod.findFirst({ where: { userId: a.userId }, orderBy: { start: "desc" } });
  if (last && last.end > a.now) return last;
  const window = windowFor(a.now, a.plan.id === "free" ? undefined : a.subscription.startedAt);
  const start = last && last.end > window.start ? last.end : window.start;
  return tx.usagePeriod.create({ data: { userId: a.userId, start, end: window.end } });
}

export async function changeCounter(tx: Tx, periodId: string, resource: string, amount: number) {
  if (!Number.isSafeInteger(amount)) throw new Denied("Invalid adjustment.", 409, "invalid_amount");
  const key = { periodId, resource };
  const where = { periodId_resource: key };
  const previous = await tx.usageCounter.findUnique({ where });
  const used = Number(previous?.used ?? 0) + amount;
  if (!Number.isSafeInteger(used) || used < 0)
    throw new Denied("Adjustment exceeds the counter range.", 409, "invalid_amount");
  await tx.usageCounter.upsert({ where, create: { ...key, used }, update: { used } });
  return used;
}

export async function storage(tx: Tx, userId: string) {
  const { _sum } = await tx.storageEntry.aggregate({ where: { workspace: { userId } }, _sum: { bytes: true } });
  return Number(_sum.bytes ?? 0);
}

export async function checkLimit(tx: Tx, a: Access, resource: Resource, total: number, reset?: Date) {
  const max = a.limits[resource];
  if (quotaMode() === "off" || max === "unlimited" || total <= max) return;
  if (observe()) {
    await tx.usageEvent.create({
      data: { userId: a.userId, operation: "observe", resource, outcome: "would_reject", quantity: 0 },
    });
    return;
  }
  const retry = reset ? Math.max(1, Math.ceil((+reset - +a.now) / 1000)) : undefined;
  const status = resource === "documentBytes" ? 413 : 429;
  const guidance =
    resource === "documentBytes"
      ? "Reduce document size or change plan."
      : reset
        ? "Try after the quota resets or change plan."
        : "Reduce usage or change plan. Existing data is preserved.";
  throw new Denied(
    labels[resource] + " limit reached. " + guidance,
    status,
    resource,
    retry,
    max,
  );
}

async function comparisonsToday(tx: Tx, a: Access) {
  const day = utcDay(a.now);
  return tx.usageEvent.count({
    where: {
      userId: a.userId,
      resource: "comparisons",
      outcome: "ok",
      createdAt: { gte: day.start, lt: day.end },
    },
  });
}

export async function reserve(tx: Tx, a: Access, resource: "comparisons" | "ci" | "apiRequests") {
  if (!recording()) return;
  const daily = resource === "comparisons" ? 1 + (await comparisonsToday(tx, a)) : 0;
  if (daily) await checkLimit(tx, a, "daily", daily, utcDay(a.now).end);
  const period = await periodFor(tx, a);
  const used = await changeCounter(tx, period.id, resource, 1);
  await checkLimit(tx, a, resource, used, period.end);
  await notify(tx, a.userId, [
    ...thresholds(resource, used, a.limits[resource], period.start.toISOString()),
    ...thresholds("daily", daily, a.limits.daily, utcDay(a.now).start.toISOString()),
  ]);
}

export async function bucket(tx: Tx, key: string, seconds: number, limit: number, now: Date) {
  const window = Math.floor(+now / (seconds * 1000));
  const expiresAt = new Date((window + 1) * seconds * 1000);
  const id = digest(key + ":" + seconds + ":" + window);
  const [{ hits }] = await tx.$queryRaw<{ hits: number }[]>`
    INSERT INTO "RateBucket" (key,hits,"expiresAt") VALUES (${id},1,${expiresAt})
    ON CONFLICT (key) DO UPDATE SET hits=LEAST("RateBucket".hits+1,1000000) RETURNING hits`;
  if (hits > limit)
    throw new Denied(
      "Too many requests. Please retry later.",
      429,
      "rate",
      Math.max(1, Math.ceil((+expiresAt - +now) / 1000)),
      limit,
    );
  return { remaining: limit - hits, reset: Math.ceil((+expiresAt - +now) / 1000) };
}

export async function publicLimit(key: string, limit: number, seconds = 60) {
  return inTransaction(async (tx) => {
    const result = await bucket(tx, "public:" + key, seconds, limit, new Date());
    if (result.remaining === limit - 1)
      await tx.$executeRaw`DELETE FROM "RateBucket" WHERE key IN (SELECT key FROM "RateBucket" WHERE "expiresAt"<now() LIMIT 50 FOR UPDATE SKIP LOCKED)`;
    return result;
  });
}

export function ipKey(request: Request) {
  // Do not trust arbitrary client forwarding headers outside the deployment proxy.
  return process.env.VERCEL === "1" ? request.headers.get("x-real-ip")?.trim() || "unknown" : "local";
}

// Attempts are charged separately, even if a later resource transaction rolls back.
export async function admit(userId: string, operation: string, token?: string) {
  return inTransaction(async (tx) => {
    const a = await entitlement(tx, userId);
    // Always keep finite anti-abuse bounds, even during observation and on unlimited tiers.
    const commercial =
      quotaMode() === "enforce" &&
      !operation.startsWith("admin.") &&
      !["billing.read", "cancel", "revoke"].includes(operation);
    const rpm =
      commercial && a.limits.rpm !== "unlimited"
        ? a.limits.rpm
        : Math.max(1200, a.limits.rpm === "unlimited" ? 0 : a.limits.rpm);
    const burst =
      commercial && a.limits.burst !== "unlimited"
        ? a.limits.burst
        : Math.max(200, a.limits.burst === "unlimited" ? 0 : a.limits.burst);
    const result = await bucket(tx, "account:" + userId, 60, rpm, a.now);
    const recent = await bucket(tx, "burst:" + userId, 10, burst, a.now);
    if (
      observe() &&
      !operation.startsWith("admin.") &&
      !["billing.read", "cancel", "revoke"].includes(operation)
    ) {
      await checkLimit(tx, a, "rpm", rpm - result.remaining, new Date(+a.now + result.reset * 1000));
      await checkLimit(tx, a, "burst", burst - recent.remaining, new Date(+a.now + recent.reset * 1000));
    }
    await bucket(tx, "endpoint:" + userId + ":" + operation, 60, operation.startsWith("admin.") ? 60 : rpm, a.now);
    if (token) await bucket(tx, "token:" + token, 60, rpm, a.now);
    if (["compare", "promote", "snapshot.create"].includes(operation))
      await bucket(tx, "compute:" + userId, 10, Math.ceil(burst / 2), a.now);
    if (result.remaining === rpm - 1) {
      await tx.$executeRaw`DELETE FROM "RateBucket" WHERE key IN (SELECT key FROM "RateBucket" WHERE "expiresAt"<now() ORDER BY "expiresAt" LIMIT 200 FOR UPDATE SKIP LOCKED)`;
    }
    return { limit: rpm, ...result };
  });
}

export async function usage(tx: Tx, a: Access) {
  const { userId, now } = a;
  const period = await periodFor(tx, a);
  const counters = await tx.usageCounter.findMany({ where: { periodId: period.id } });
  const grants = await tx.accessGrant.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: now } },
    select: { id: true, workspaceId: true, kind: true, expiresAt: true },
  });
  const workspaces = await tx.workspace.findMany({
    where: { userId },
    select: { id: true, _count: { select: { snapshots: true } } },
  });
  const api = await tx.usageEvent.count({
    where: {
      userId,
      createdAt: { gte: period.start, lt: period.end },
      outcome: { in: ["ok", "failed", "rejected", "rate"] },
    },
  });
  const minute = await tx.rateBucket.findUnique({
    where: { key: digest("account:" + userId + ":60:" + Math.floor(+now / 60000)) },
  });
  const burst = await tx.rateBucket.findUnique({
    where: { key: digest("burst:" + userId + ":10:" + Math.floor(+now / 10000)) },
  });
  const used = {
    comparisons: 0,
    daily: await comparisonsToday(tx, a),
    apiRequests: 0,
    documentBytes: 0,
    ci: 0,
    ...Object.fromEntries(counters.map((c) => [c.resource, Number(c.used)])),
    workspaces: workspaces.length,
    snapshots: workspaces.reduce((max, w) => Math.max(max, w._count.snapshots), 0),
    bytes: await storage(tx, userId),
    tokens: grants.filter((g) => g.kind === "ci").length,
    reviews: grants.filter((g) => g.kind === "review").length,
    rpm: minute?.hits ?? 0,
    burst: burst?.hits ?? 0,
  };
  const remaining = Object.fromEntries(
    (Object.keys(a.limits) as Resource[]).map((k) => [
      k,
      a.limits[k] === "unlimited" ? "unlimited" : Math.max(0, a.limits[k] - used[k]),
    ]),
  );
  return { period, day: utcDay(now), used, remaining, grants, workspaces, api };
}
