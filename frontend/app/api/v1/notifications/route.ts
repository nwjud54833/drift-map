import { z } from "zod";
import { requireAuthenticatedMutation, apiError, readJsonBody } from "@/lib/server/api";
import { admit, entitlement, inTransaction, lockCustomer, periodFor } from "@/lib/saas/ledger";
import { expiry, notify, inbox, thresholds } from "@/lib/saas/notifications";
import { problem, utcDay } from "@/lib/saas/policy";

const input = z
  .object({
    action: z.enum(["sync", "read", "all"]),
    key: z.string().min(1).max(256).optional(),
    page: z.number().int().min(0).max(100000).default(0),
  })
  .strict();
// Synchronizing writes time-sensitive reminders and is POST-only. Notification reads do
// not generate new commercial usage or inflate active-user statistics.
export async function POST(req: Request) {
  const auth = await requireAuthenticatedMutation(req, { expectJsonBody: true });
  if (!auth.ok) return auth.response;
  const parsed = input.safeParse(await readJsonBody(req, 1024).catch(() => null));
  if (!parsed.success) return apiError("Invalid notification request.", 400);
  const { action, key, page } = parsed.data;
  const { userId } = auth;
  if (action === "read" && !key) return apiError("Choose a notification.", 400);
  try {
    await admit(userId, "billing.read");
    const data = await inTransaction(async (tx) => {
      await lockCustomer(tx, userId);
      if (action === "sync") {
        const a = await entitlement(tx, userId);
        const notes = expiry(a);
        if (a.state !== "suspended") {
          const period = await periodFor(tx, a);
          const day = utcDay(a.now);
          // Aggregate on the server so background sync never fetches workspace or token lists.
          const [used] = await tx.$queryRaw<Record<string, number>[]>`
 WITH resources AS (SELECT w.id, count(s.id) AS n FROM "Workspace" w LEFT JOIN "ContractSnapshot" s ON s."workspaceId"=w.id WHERE w."userId"=${userId} GROUP BY w.id)
 SELECT
 (SELECT count(*)::int FROM resources) AS workspaces,
 (SELECT coalesce(max(n),0)::int FROM resources) AS snapshots,
 (SELECT coalesce(sum(e.bytes),0)::float8 FROM "StorageEntry" e JOIN resources r ON r.id=e."workspaceId") AS bytes,
 (SELECT count(*)::int FROM "UsageEvent" WHERE "userId"=${userId} AND resource='comparisons' AND outcome='ok' AND "createdAt">=${day.start} AND "createdAt"<${day.end}) AS daily,
 (SELECT count(*)::int FROM "AccessGrant" WHERE "userId"=${userId} AND "revokedAt" IS NULL AND "expiresAt">now() AND kind='review') AS reviews,
 (SELECT count(*)::int FROM "AccessGrant" WHERE "userId"=${userId} AND "revokedAt" IS NULL AND "expiresAt">now() AND kind='ci') AS tokens,
 coalesce(sum(used) FILTER (WHERE resource='comparisons'),0)::float8 AS comparisons,
 coalesce(sum(used) FILTER (WHERE resource='apiRequests'),0)::float8 AS "apiRequests",
 coalesce(sum(used) FILTER (WHERE resource='ci'),0)::float8 AS ci
 FROM "UsageCounter" WHERE "periodId"=${period.id}`;
          for (const resource of [
            "comparisons",
            "ci",
            "apiRequests",
            "daily",
            "workspaces",
            "bytes",
            "snapshots",
            "reviews",
            "tokens",
          ] as const) {
            notes.push(
              ...thresholds(
                resource,
                used[resource],
                a.limits[resource],
                (resource === "daily" ? day : period).start.toISOString(),
              ),
            );
          }
        }
        await notify(tx, userId, notes);
      } else {
        await tx.notification.updateMany({
          where: { userId, readAt: null, ...(action === "read" ? { key } : {}) },
          data: { readAt: new Date() },
        });
      }
      return inbox(tx, userId, page);
    });
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return problem(e);
  }
}
