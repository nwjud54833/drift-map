import { entitlement, lockCustomer, digest, type Tx } from "@/lib/saas/ledger";
import { Denied } from "@/lib/saas/policy";
import { notify } from "@/lib/saas/notifications";
import { decryptSecret } from "@/lib/outbound/crypto";
import { running, keyScope, type Usage } from "./providers";
import { defaults, blank, cost, maxInput, modelKey, prompt, type Model, type Settings } from "./shared";
import { policy, adjustment, type Generation } from "./schema";
export const reject = (message: string, status: 403 | 429 | 409 | 503 = 403): never => {
  throw new Denied(message, status, "ai");
};
export const credentialId = (userId: string | null, provider: string) =>
  digest(JSON.stringify([userId, provider]));
export async function lock(tx: Tx) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "AiPolicy" WHERE id='global' FOR UPDATE`;
  if (!rows.length) reject("AI policy unavailable", 503);
}
export async function config(tx: Tx) {
  const row = await tx.aiPolicy.findUniqueOrThrow({ where: { id: "global" } });
  return policy.parse({ ...defaults, ...(row.settings as object) });
}
export async function access(tx: Tx, userId: string, now = new Date()) {
  const a = await entitlement(tx, userId, now);
  if (a.state === "suspended") reject("Account suspended");
  const p = await config(tx);
  const row = await tx.aiPolicy.findUnique({ where: { id: "customer:" + userId } });
  const extra = adjustment.parse(row?.settings ?? { disabled: false, credits: 0, limits: {} });
  const limits = { ...(p.plans[a.plan.id as keyof typeof p.plans] ?? blank), ...extra.limits };
  limits.monthly += extra.credits;
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const since = new Date(Math.max(+month, extra.resetAt ? Date.parse(extra.resetAt) : 0));
  const used = await tx.aiRequest.count({ where: { userId, createdAt: { gte: since } } });
  const today = await tx.aiRequest.count({
    where: { userId, createdAt: { gte: new Date(Math.max(+day, +since)) } },
  });
  const enabled = p.enabled && running() && !extra.disabled;
  const models = p.models.filter((m) => m.enabled && limits.models.includes(modelKey(m)));
  const credentials = await tx.aiCredential.findMany({
    where: { OR: [{ userId }, { userId: null }] },
    select: { userId: true, enabled: true, provider: true, testedAt: true },
  });
  const info: Settings = {
    enabled,
    models,
    limits,
    defaultModel: p.defaultModel,
    fallbackModel: models.find((m) => modelKey(m) === p.fallbackModel) ? p.fallbackModel : "",
    tokenCap: p.tokenCap,
    monthly: Math.max(0, limits.monthly - used),
    daily: Math.max(0, limits.daily - today),
    keys: credentials
      .filter((c) => c.userId === userId)
      .map((c) => ({ provider: c.provider, enabled: c.enabled, testedAt: c.testedAt.toISOString() })),
    funded: credentials.filter((c) => c.userId === null && c.enabled).map((c) => c.provider),
  };
  return { p, info, month, day, tier: a.plan.id };
}
export async function reserve(tx: Tx, userId: string, data: Generation) {
  await lock(tx);
  await lockCustomer(tx, userId);
  const now = new Date();
  const { p, info, month, day, tier } = await access(tx, userId, now);
  const m = info.models.find((x) => modelKey(x) === data.model);
  const { limits } = info;
  if (
    !info.enabled ||
    !m ||
    !limits.actions.includes(data.selection.action) ||
    data.previous.length > limits.turns ||
    (data.byok && !limits.byok)
  )
    return reject("Access to this capability or model is disabled.");
  const id = digest(JSON.stringify([userId, data.id]));
  if (await tx.aiRequest.findUnique({ where: { id } }))
    reject("Duplicate request. Check usage before regenerating.", 409);
  if (!info.monthly || !info.daily) reject("AI request allowance exhausted.", 429);
  const text = prompt(data.context, data.selection, data.previous);
  const input = maxInput(text),
    output = limits.maxOutput;
  if (!data.byok && (m.input === null || m.output === null))
    return reject("Pricing unavailable. Platform spending is blocked.");
  if (data.quote.output !== output || data.quote.inputRate !== m.input || data.quote.outputRate !== m.output)
    reject("Model terms changed. Review the refreshed estimate.", 409);
  if (!output || input > limits.maxInput || input + output > p.tokenCap)
    reject("Request exceeds token cap.", 429);
  const keyId = credentialId(data.byok ? userId : null, m.provider);
  const row = await tx.aiCredential.findUnique({ where: { id: keyId } });
  if (!row?.enabled || row.provider !== m.provider || row.userId !== (data.byok ? userId : null))
    return reject("No active credential.");
  const key = decryptSecret(row.envelope, keyScope(m.provider, keyId));
  const stale = new Date(+now - 120000);
  await tx.aiRequest.updateMany({
    where: { state: "reserved", createdAt: { lt: stale } },
    data: { state: "unknown", finishedAt: now },
  });
  if ((await tx.aiRequest.count({ where: { state: "reserved" } })) >= p.concurrency)
    reject("AI is busy. Try later.", 429);
  const estimate = cost(m, input, output);
  if (!data.byok) {
    if (estimate === null) return reject("Pricing unavailable. Platform spending is blocked.");
    // Serialize decisions across tenants. Unsettled calls retain the full reservation.
    const [s] = await tx.$queryRaw<
      Array<{ daily: bigint; monthly: bigint; provider: bigint; customer: bigint }>
    >`
 SELECT coalesce(sum(v) filter (where "createdAt">=${day}),0)::bigint daily,coalesce(sum(v),0)::bigint monthly,
 coalesce(sum(v) filter(where provider=${m.provider}),0)::bigint provider,coalesce(sum(v) filter(where "userId"=${userId}),0)::bigint customer
 FROM (select "createdAt",provider,"userId",coalesce("costMicros","reservedMicros") v from "AiRequest" where not byok and "createdAt">=${month}) a`;
    const entries: [string, number, number, Date][] = [
      ["day", Number(s.daily), p.daily, day],
      ["month", Number(s.monthly), p.monthly, month],
      [m.provider, Number(s.provider), p.providerLimits[m.provider] ?? 0, month],
      ["customer", Number(s.customer), limits.budget, month],
    ];
    const alerts = [];
    for (const [scope, value, cap, date] of entries) {
      if (value + estimate > cap) reject("Platform budget unavailable.", 429);
      for (const level of [50, 80, 90, 100])
        if (value * 100 < level * cap && (value + estimate) * 100 >= level * cap)
          alerts.push({
            kind: "Usage",
            key: [
              "ai",
              date.toISOString(),
              scope,
              scope === "customer" ? digest(userId).slice(0, 12) : "",
              level,
            ].join(":"),
            message: "AI " + scope + " budget reservations reached " + level + "%.",
          });
    }
    if (alerts.length)
      for (const owner of await tx.adminRole.findMany({ where: { role: "owner" } }))
        await notify(tx, owner.userId, alerts);
  }
  await tx.aiRequest.create({
    data: {
      id,
      userId,
      tier,
      provider: m.provider,
      model: m.model,
      capability: data.selection.action,
      byok: data.byok,
      reservedMicros: estimate,
      consentHash: digest(JSON.stringify([data.model, data.byok, data.quote, text])),
      createdAt: now,
    },
  });
  return { id, key, m, text, output, estimate };
}
export async function settle(
  tx: Tx,
  id: string,
  m: Model,
  outcome: string,
  usage: Usage,
  durationMs: number,
  firstMs: number | null,
) {
  await lock(tx);
  const row = await tx.aiRequest.findUniqueOrThrow({ where: { id } });
  if (row.state !== "reserved") return;
  const count = (v?: number) => (v != null && Number.isSafeInteger(v) && v >= 0 && v <= 1e8 ? v : null);
  const inputTokens = count(usage.input),
    outputTokens = count(usage.output),
    cachedTokens = count(usage.cached);
  const known = inputTokens !== null && outputTokens !== null && inputTokens > 0 && outputTokens > 0;
  const costMicros = known ? cost(m, inputTokens, outputTokens) : null;
  const state = outcome === "complete" && !known ? "unknown" : outcome;
  await tx.aiRequest.update({
    where: { id },
    data: {
      state,
      finishedAt: new Date(),
      inputTokens,
      outputTokens,
      cachedTokens,
      costMicros,
      durationMs,
      firstMs,
    },
  });
  if (!row.byok && costMicros !== null && costMicros > Number(row.reservedMicros)) {
    const p = await config(tx);
    await tx.aiPolicy.update({ where: { id: "global" }, data: { settings: { ...p, enabled: false } } });
  }
  return { state, inputTokens, outputTokens, cachedTokens, costMicros };
}
