import { z } from "zod";
import { loadOwnerMonitorAnalytics } from "@/lib/monitoring/queries";
import { admit, inTransaction } from "@/lib/saas/ledger";
import { staff } from "@/lib/saas/staff";
import { Denied, problem } from "@/lib/saas/policy";
import { apiError, readJsonBody, requireAuthenticatedMutation, requireAuthenticatedUser } from "@/lib/server/api";

export const dynamic = "force-dynamic";

const commandSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("scheduler"),
    paused: z.boolean(),
    reason: z.string().trim().max(240).optional(),
  }).strict(),
  z.object({
    action: z.literal("override"),
    userId: z.string().min(1).max(128),
    maxMonitors: z.number().int().min(0).max(10000).nullable().optional(),
    minIntervalMinutes: z.number().int().min(15).max(1440).nullable().optional(),
    monthlyChecks: z.number().int().min(0).max(10000000).nullable().optional(),
    maxChannels: z.number().int().min(0).max(1000).nullable().optional(),
    retentionDays: z.number().int().min(1).max(365).nullable().optional(),
  }).strict(),
]);

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;
  try {
    await admit(auth.userId, "admin.read");
    const data = await inTransaction(async (tx) => {
      if ((await staff(tx, auth.userId)) !== "owner") {
        throw new Denied("Not found.", 403, "role");
      }
      return loadOwnerMonitorAnalytics(tx);
    });
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof Denied && e.code === "role") return apiError("Not found.", 404);
    return problem(e);
  }
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedMutation(request, { expectJsonBody: true });
  if (!auth.ok) return auth.response;
  const parsed = commandSchema.safeParse(await readJsonBody(request, 2048).catch(() => null));
  if (!parsed.success) return apiError("Invalid admin monitor command.", 400);

  try {
    await admit(auth.userId, "admin.write");
    const result = await inTransaction(async (tx) => {
      if ((await staff(tx, auth.userId)) !== "owner") {
        throw new Denied("Not found.", 403, "role");
      }
      const cmd = parsed.data;
      if (cmd.action === "scheduler") {
        const state = await tx.monitorSystemState.upsert({
          where: { id: "default" },
          create: { id: "default", paused: cmd.paused, reason: cmd.reason ?? null, updatedBy: auth.userId },
          update: { paused: cmd.paused, reason: cmd.reason ?? null, updatedBy: auth.userId },
        });
        await tx.adminAudit.create({
          data: {
            actorId: auth.userId,
            action: cmd.paused ? "monitor.scheduler.pause" : "monitor.scheduler.resume",
            target: "default",
            details: { reason: cmd.reason ?? null },
          },
        });
        return { state };
      }

      const targetUser = await tx.user.findUnique({ where: { id: cmd.userId }, select: { id: true } });
      if (!targetUser) throw new Denied("Customer not found.", 409, "user_missing");
      const override = await tx.monitorOverride.upsert({
        where: { userId: cmd.userId },
        create: {
          userId: cmd.userId,
          maxMonitors: cmd.maxMonitors ?? null,
          minIntervalMinutes: cmd.minIntervalMinutes ?? null,
          monthlyChecks: cmd.monthlyChecks ?? null,
          maxChannels: cmd.maxChannels ?? null,
          retentionDays: cmd.retentionDays ?? null,
        },
        update: {
          ...(cmd.maxMonitors !== undefined ? { maxMonitors: cmd.maxMonitors } : {}),
          ...(cmd.minIntervalMinutes !== undefined ? { minIntervalMinutes: cmd.minIntervalMinutes } : {}),
          ...(cmd.monthlyChecks !== undefined ? { monthlyChecks: cmd.monthlyChecks } : {}),
          ...(cmd.maxChannels !== undefined ? { maxChannels: cmd.maxChannels } : {}),
          ...(cmd.retentionDays !== undefined ? { retentionDays: cmd.retentionDays } : {}),
        },
      });
      await tx.adminAudit.create({
        data: {
          actorId: auth.userId,
          action: "monitor.override.update",
          target: cmd.userId,
          details: {
            maxMonitors: override.maxMonitors,
            minIntervalMinutes: override.minIntervalMinutes,
            monthlyChecks: override.monthlyChecks,
            maxChannels: override.maxChannels,
            retentionDays: override.retentionDays,
          },
        },
      });
      return { override };
    });
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof Denied && e.code === "role") return apiError("Not found.", 404);
    return problem(e);
  }
}
