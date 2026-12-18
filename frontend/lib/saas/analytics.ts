import type { Tx } from "./ledger";
import { staff } from "./staff";
import { Denied } from "./policy";
import { Prisma } from "@/generated/prisma/client";

function stateAt(instant: Prisma.Sql) {
  return Prisma.sql`CASE
 WHEN s.suspended OR s.status='suspended' THEN 'suspended'
 WHEN s.status='past_due' THEN CASE WHEN s."graceUntil">${instant} THEN 'past_due' ELSE 'expired' END
 WHEN s.status IN ('expired','canceled') THEN s.status::text
 WHEN s.status='trialing' AND s."endsAt" IS NULL THEN 'expired'
 WHEN s."endsAt"<=${instant} THEN CASE WHEN s."cancelAtEnd" THEN 'canceled' ELSE 'expired' END
 ELSE s.status::text END`;
}
export const subscriptionState = stateAt(Prisma.sql`now()`);

export const windows = [7, 30, 90, 365] as const;
export function windowStart(days: number, now: Date) {
  if (!windows.some((x) => x === days)) throw new Denied("Invalid time window.", 409, "period");
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days + 1));
}

const daySql = Prisma.sql`to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD')`;
type Events = {
  day: string;
  comparisons: number;
  api: number;
  rate: number;
  users: number;
  ci: number;
  overages: number;
};
async function events(tx: Tx, from: Date, end: Date, userId?: string) {
  return tx.$queryRaw<Events[]>`
 SELECT ${daySql} AS day,
 count(*) FILTER(WHERE operation='compare' AND outcome='ok' AND resource='comparisons')::int comparisons,
 count(*) FILTER(WHERE resource='apiRequests' AND outcome='debited')::int api,
 count(*) FILTER(WHERE outcome='rate')::int rate,
 count(DISTINCT "userId") FILTER(WHERE outcome='ok')::int users,
 count(*) FILTER(WHERE resource='ci' AND outcome='ok')::int ci,
 count(*) FILTER(WHERE outcome='would_reject')::int overages
 FROM "UsageEvent" WHERE "createdAt">=${from} AND "createdAt"<=${end}
 ${userId === undefined ? Prisma.empty : Prisma.sql`AND "userId"=${userId}`} GROUP BY 1 ORDER BY 1`;
}
export async function customerSeries(tx: Tx, userId: string, now: Date) {
  const daily = await events(tx, windowStart(365, now), now, userId);
  const storage = await tx.$queryRaw<{ source: string; bytes: number }[]>`
 SELECT e.source,sum(e.bytes)::float8 bytes FROM "StorageEntry" e JOIN "Workspace" w ON w.id=e."workspaceId"
 WHERE w."userId"=${userId} GROUP BY e.source ORDER BY 2 DESC`;
  const monthly = await tx.$queryRaw<{ month: string; comparisons: number; api: number; ci: number }[]>`
 SELECT to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM') AS "month",
 count(*) FILTER(WHERE operation='compare' AND outcome='ok' AND resource='comparisons')::int comparisons,
 count(*) FILTER(WHERE outcome='debited' AND resource='apiRequests')::int api,
 count(*) FILTER(WHERE resource='ci' AND outcome='ok')::int ci
 FROM "UsageEvent" WHERE "userId"=${userId} AND "createdAt">=date_trunc('month',${now}::timestamptz)-interval '11 months'
 AND "createdAt"<=${now} GROUP BY 1 ORDER BY 1 DESC`;
  return { daily, storage, monthly, asOf: now };
}
export async function analytics(tx: Tx, id: string, days: number, now = new Date()) {
  if ((await staff(tx, id)) !== "owner") throw new Denied("Owner access required.", 403, "role");
  const start = windowStart(days, now);
  const previous = new Date(+start - days * 86400000);
  const lastDay = new Date(now);
  lastDay.setUTCHours(0, 0, 0, 0);
  const since = windowStart(30, now);
  const activity = await events(tx, previous, now);
  const [audience] = await tx.$queryRaw<
    { daily: number; weekly: number; monthly: number; active: number; prior: number }[]
  >`
 SELECT count(distinct "userId") FILTER(WHERE "createdAt">=${lastDay})::int daily,
 count(distinct "userId") FILTER(WHERE "createdAt">=${windowStart(7, now)})::int weekly,
 count(distinct "userId") FILTER(WHERE "createdAt">=${since})::int monthly,
 count(distinct "userId") FILTER(WHERE "createdAt">=${start})::int active,
 count(distinct "userId") FILTER(WHERE "createdAt"<${start} AND "createdAt">=${previous})::int prior
 FROM "UsageEvent" WHERE outcome='ok' AND "createdAt">=${new Date(Math.min(+previous, +since))} AND "createdAt"<=${now}`;
  const registrations = await tx.$queryRaw<{ day: string; signups: number }[]>`
 SELECT to_char("registeredAt" AT TIME ZONE 'UTC','YYYY-MM-DD') AS "day",count(*)::int signups
 FROM "User" WHERE "registeredAt">=${previous} AND "registeredAt"<=${now} GROUP BY 1`;
  const [base] = await tx.$queryRaw<
    {
      customers: number;
      undated: number;
      bytes: number;
      comparisons: number;
      lifetime: number;
      pending: number;
    }[]
  >`
 SELECT count(*)::int customers,count(*) FILTER(WHERE "registeredAt" IS NULL)::int undated,
 (select coalesce(sum(bytes),0)::float8 from "StorageEntry") bytes,
 (select count(*)::int from "ContractDiff") comparisons,
 (select count(*)::int from "UsageEvent" where operation='compare' and outcome='ok' and resource='comparisons') AS lifetime,
 (select count(*)::int from (select distinct on ("userId") action from "SubscriptionHistory"
 where action in ('request_plan','reject','assign','stripe_test.sync') order by "userId","createdAt" desc,id desc) h where action='request_plan') pending
 FROM "User"`;
  const distribution = await tx.$queryRaw<
    {
      plan: string;
      state: string;
      gift: boolean;
      cycle: string;
      currency: string;
      amount: number;
      fixed: boolean;
      accounts: number;
    }[]
  >`
 WITH account AS (SELECT s.*, ${stateAt(Prisma.sql`${now}::timestamptz`)} AS state FROM "Subscription" s)
 SELECT CASE WHEN state IN ('expired','canceled') THEN 'free' ELSE a."planId" END plan,state,complimentary gift,
 cycle::text cycle,p.currency, CASE WHEN cycle='annual' THEN p."annualPaise" ELSE p."monthlyPaise" END amount,
 (p."durationDays" IS NOT NULL OR a."cancelAtEnd" OR a."providerRef" IS NOT NULL OR EXISTS
 (SELECT FROM (SELECT details FROM "SubscriptionHistory" WHERE "userId"=a."userId" AND action='assign' ORDER BY "createdAt" DESC,id DESC LIMIT 1) t WHERE t.details ? 'days' OR t.details ? 'fixedDays')) AS fixed,count(*)::int accounts
 FROM account a JOIN "Plan" p ON p.id=a."planId" GROUP BY 1,2,3,4,5,6,7`;
  const history = await tx.$queryRaw<
    { day: string; assignments: number; trials: number; cancellations: number; requests: number }[]
  >`
 SELECT ${daySql} AS "day",count(*) FILTER(WHERE action='assign' AND details->>'status'='active')::int assignments,
 count(*) FILTER(WHERE action='assign' AND details->>'status'='trialing')::int trials,
 count(*) FILTER(WHERE action='cancel_at_end' OR (action='assign' AND details->>'status'='canceled'))::int cancellations,
 count(*) FILTER(WHERE action='request_plan')::int requests
 FROM "SubscriptionHistory" WHERE "createdAt">=${previous} AND "createdAt"<=${now} GROUP BY 1`;
  // Observe each request and assignment only until the next decision or the period boundary.
  const rates = await tx.$queryRaw<
    { current: boolean; requested: number; converted: number; assigned: number; canceled: number }[]
  >`
 WITH stages AS (SELECT action,details,"createdAt">=${start} AS "current",
 lead(action) over w AS following, lead(details) over w AS result
 FROM "SubscriptionHistory" WHERE "createdAt">=${previous} AND "createdAt"<=${now}
 AND action IN ('request_plan','reject','assign','stripe_test.sync')
 WINDOW w AS (PARTITION BY "userId",("createdAt">=${start}) ORDER BY "createdAt",id)),
 terms AS (SELECT action,details,"createdAt">=${start} AS "current",lead(action) over w AS following,lead(details) over w AS result
 FROM "SubscriptionHistory" WHERE "createdAt">=${previous} AND "createdAt"<=${now}
 AND action IN ('assign','cancel_at_end','stripe_test.sync')
 WINDOW w AS (PARTITION BY "userId",("createdAt">=${start}) ORDER BY "createdAt",id))
 SELECT "current",count(*) FILTER(WHERE action='request_plan')::int requested,
 count(*) FILTER(WHERE action='request_plan' AND following='assign' AND result->>'status'='active'
 AND details->>'plan'=result->>'planId' AND details->>'cycle'=result->>'cycle')::int converted,
 count(*) FILTER(WHERE action='assign')::int assigned,
 count(*) FILTER(WHERE action='assign' AND (following='cancel_at_end' OR (following='assign' AND result->>'status'='canceled')))::int canceled
 FROM (SELECT * FROM stages WHERE action='request_plan' UNION ALL SELECT * FROM terms WHERE action='assign' AND details->>'status'='active' AND details->>'planId'<>'free') a GROUP BY "current"`;
  // Only assignments with contemporaneous price evidence contribute to this series.
  const quotes = await tx.$queryRaw<{ month: string; currency: string; value: number; terms: number }[]>`
 SELECT to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM') AS "month",details->>'currency' AS currency,
 sum((details->>'quotedMinor')::numeric)::float8 AS value,count(*)::int AS terms
 FROM "SubscriptionHistory"
 WHERE action='assign' AND details->>'status'='active' AND details->>'complimentary'='false'
 AND NOT (details ? 'days') AND details->>'currency' ~ '^[A-Z]{3}$' AND details->>'quotedMinor' ~ '^[1-9][0-9]*$'
 AND "createdAt">=${start} AND "createdAt"<=${now}
 GROUP BY 1,2 ORDER BY 1 DESC,2`;
  const points = new Map<string, Partial<Events & (typeof history)[number] & { signups: number }>>();
  for (const row of [...activity, ...registrations, ...history])
    points.set(row.day, { ...points.get(row.day), ...row });
  const series = Array.from({ length: 2 * days }, (_, i) => {
    const day = new Date(+previous + i * 86400000).toISOString().slice(0, 10);
    return {
      ...{
        day,
        signups: 0,
        comparisons: 0,
        users: 0,
        rate: 0,
        api: 0,
        ci: 0,
        overages: 0,
        assignments: 0,
        trials: 0,
        cancellations: 0,
        requests: 0,
      },
      ...points.get(day),
    };
  });
  const projected: Record<string, { monthly: number; accounts: number }> = {};
  let complimentary = 0,
    manual = 0;
  for (const row of distribution) {
    if (row.state !== "active" || row.plan === "free") continue;
    if (row.gift) {
      complimentary += row.accounts;
      continue;
    }
    manual += row.accounts;
    if (row.fixed || !row.amount) continue;
    const currency = (projected[row.currency] ??= { monthly: 0, accounts: 0 });
    currency.accounts += row.accounts;
    currency.monthly += (row.amount * row.accounts) / (row.cycle === "annual" ? 12 : 1);
  }
  return { base, audience, quotes, series, distribution, projected, rates, manual, complimentary, days, now };
}
export type Analytics = Awaited<ReturnType<typeof analytics>>;
