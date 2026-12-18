import { customerSeries } from "@/lib/saas/analytics";
import { z } from "zod";
import { readJsonBody, requireAuthenticatedMutation, requireAuthenticatedUser, apiError } from "@/lib/server/api";
import { metered } from "@/lib/saas/meter";
import { beginCheckout, cancel } from "@/lib/saas/billing";
import { dashboardEnabled, manualEnabled } from "@/lib/saas/rollout";
import { catalog, publicOffers } from "@/lib/saas/catalog";
import { usage } from "@/lib/saas/ledger";
import { recording, quotaMode } from "@/lib/saas/rollout";
import { report } from "@/lib/saas/report";

type Context = { params: Promise<{ section: string }> };
const choice = z.object({ plan: z.string().min(1).max(48), cycle: z.enum(["annual", "monthly"]) }).strict();
const actions = {
  request: choice,
  checkout: choice,
  cancel: z.object({ confirm: z.literal(true) }).strict(),
  revoke: z.object({ grantId: z.string().uuid() }).strict(),
};
export async function GET(_req: Request, context: Context) {
  if (!dashboardEnabled()) return apiError("Not found.", 404);
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;
  const { section } = await context.params;
  return metered(auth.userId, "billing.read", {}, async (tx, a) => {
    if (section === "activity") return Response.json(await customerSeries(tx, a.userId, a.now));
    if (section === "plans") return Response.json({ plans: await catalog(tx, a.plan.id) });
    if (section === "meter") {
      const { used, remaining, day, period } = await usage(tx, a);
      return Response.json({
        plan: a.plan.name, status: a.state, limits: a.limits, used, remaining,
        dailyReset: day.end, monthlyReset: period.end, recording: recording(), quotas: quotaMode(),
      });
    }
    const data = await report(tx, a);
    if (section === "summary") return Response.json({ ...data, plans: await catalog(tx, a.plan.id) });
    if (section === "usage" || section === "history" || section === "subscription" || section === "entitlements")
      return Response.json({ [section]: data[section] });
    return apiError("Unknown billing resource.", 404);
  });
}
export async function POST(request: Request, context: Context) {
  const auth = await requireAuthenticatedMutation(request, { expectJsonBody: true });
  if (!auth.ok) return auth.response;
  const { section } = await context.params;
  if (!dashboardEnabled() && section !== "revoke" && section !== "cancel") return apiError("Not found.", 404);
  if (section === "request" && !manualEnabled()) return apiError("Manual changes are paused.", 403);
  if (!Object.hasOwn(actions, section)) return apiError("Unknown billing action.", 404);
  const input = actions[section as keyof typeof actions].safeParse(
    await readJsonBody(request, 4096).catch(() => null),
  );
  if (!input.success) return apiError("Invalid billing request.", 400);
  const data = input.data;
  return metered(auth.userId, section, { request }, async (tx, a) => {
    if ("plan" in data && section === "request") {
      const plan = await tx.plan.findFirst({
        where: { ...publicOffers, id: data.plan },
      });
      if (!plan) return apiError("Plan unavailable.", 403);
      if (data.plan === a.plan.id && (data.plan === "free" || data.cycle === a.subscription.cycle))
        return apiError("Already on this plan.", 409);
      await tx.subscriptionHistory.create({ data: { userId: a.userId, action: "request_plan", details: data } });
      return Response.json({ ok: true }, { status: 202 });
    }
    if ("plan" in data) return Response.json(await beginCheckout(tx, a.subscription, data.plan, data.cycle));
    if ("grantId" in data) {
      const result = await tx.accessGrant.updateMany({
        where: { userId: a.userId, id: data.grantId, revokedAt: null },
        data: { revokedAt: a.now },
      });
      if (!result.count) return apiError("Credential not found.", 404);
    } else await cancel(tx, a.subscription);
    return Response.json({ ok: true });
  });
}
