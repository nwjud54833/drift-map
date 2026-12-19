import type { Tx } from "@/lib/saas/ledger";
import { bucket, inTransaction } from "@/lib/saas/ledger";
import { encryptSecret, decryptSecret } from "@/lib/outbound/crypto";
import { access, config, credentialId, lock, reject } from "./ledger";
import { listModels, running, keyScope } from "./providers";
import { admin, credential, adjustment } from "./schema";
import { modelKey } from "./shared";
import type { z } from "zod";

export async function owner(tx: Tx, userId: string) {
  const role = await tx.adminRole.findUnique({
    where: { userId },
    include: { user: { select: { subscription: true } } },
  });
  const s = role?.user.subscription;
  if (!s || s.suspended || s.status === "suspended" || role?.role !== "owner") reject("Owner access required.");
}
type Change = z.infer<typeof credential>;
export async function changeKey(actor: string, data: Change, reason?: string) {
  const userId = reason ? null : actor;
  const provider = data.provider,
    id = credentialId(userId, provider);
  const inspect = async (tx: Tx) => {
    if (reason) await owner(tx, actor);
    const row = await tx.aiCredential.findUnique({ where: { id } });
    if (data.operation === "delete" || data.operation === "disable") return { row, models: [] };
    const { info, p } = await access(tx, actor);
    if (!p.enabled || !running() || (!reason && (!info.limits.byok || !info.enabled)))
      return reject("External processing is disabled.");
    if (!reason && ["Compatible", "Local"].includes(provider))
      return reject("Only platform keys can use operator-managed endpoints.");
    const models = (reason ? p.models : info.models).filter((m) => m.provider === provider);
    if (!models.length) return reject("Approve a model first.");
    return { row, models };
  };
  const initial = await inTransaction(async (tx) => {
    await bucket(tx, "ai-key:" + actor, 60, 8, new Date());
    return inspect(tx);
  });
  let available: string[] = [];
  let envelope = "";
  if (data.operation === "test" || data.operation === "save") {
    const secret =
      data.secret ?? (initial.row?.enabled ? decryptSecret(initial.row.envelope, keyScope(provider, id)) : "");
    if (!secret || (data.operation === "save" && !data.secret)) reject("Enter a replacement key.");
    if (data.operation === "save") envelope = encryptSecret(secret, keyScope(provider, id));
    available = await listModels(provider, secret);
  }
  return inTransaction(async (tx) => {
    await lock(tx);
    const { row, models } = await inspect(tx);
    if (row?.updatedAt.getTime() !== initial.row?.updatedAt.getTime())
      reject("Credential changed. Retry.", 409);
    const matches = models.filter((m) => available.includes(m.model)).map(modelKey);
    if (models.length && !matches.length) reject("The provider did not list an approved model.");
    const testedAt = new Date();
    if (data.operation === "save")
      await tx.aiCredential.upsert({
        where: { id },
        create: { id, userId, provider, envelope, testedAt },
        update: { envelope, enabled: true, testedAt },
      });
    if (data.operation === "test" && row && !data.secret)
      await tx.aiCredential.update({ where: { id }, data: { testedAt } });
    if (data.operation === "delete") await tx.aiCredential.deleteMany({ where: { id, userId } });
    if (data.operation === "disable")
      await tx.aiCredential.updateMany({ where: { id, userId }, data: { enabled: false } });
    if (reason)
      await tx.adminAudit.create({
        data: { actorId: actor, target: provider, action: "ai.key." + data.operation, details: { reason } },
      });
    return { available: matches };
  });
}
export async function manage(actor: string, { edit, reason }: z.infer<typeof admin>) {
  if (edit.type === "credential") return changeKey(actor, edit.data, reason);
  return inTransaction(async (tx) => {
    await lock(tx);
    await owner(tx, actor);
    const id = edit.type === "customer" ? "customer:" + edit.userId : "global";
    const before = await tx.aiPolicy.findUnique({ where: { id } });
    let settings;
    if (edit.type === "disable") {
      settings = { ...(await config(tx)), enabled: false };
    } else if (edit.type === "customer") {
      if (!(await tx.user.findUnique({ where: { id: edit.userId } }))) reject("Customer not found.");
      const resetAt = edit.reset
        ? new Date().toISOString()
        : before
          ? adjustment.parse(before.settings).resetAt
          : undefined;
      settings = { ...edit.data, ...(resetAt ? { resetAt } : {}) };
    } else settings = edit.data;
    await tx.aiPolicy.upsert({ where: { id }, create: { id, settings }, update: { settings } });
    await tx.adminAudit.create({
      data: {
        actorId: actor,
        target: id,
        action: "ai." + edit.type,
        details: { reason, before: before?.settings ?? {}, settings },
      },
    });
    return { saved: true };
  });
}
export async function overview(tx: Tx, userId: string, customer: string) {
  await owner(tx, userId);
  const now = new Date(),
    month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
    day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const summary = await tx.$queryRaw`
 SELECT count(*)::int requests,count(*) filter(where "createdAt">=${day})::int today,count(*) filter(where "createdAt">=${month})::int AS "month",
 count(*) filter(where state='failed')::int failures,count(*) filter(where state='cancelled')::int cancelled,
 count(*) filter(where state='unknown')::int uncertain,round(avg("durationMs"))::int latency,
 sum("inputTokens")::float8 AS "input",sum("outputTokens")::float8 AS "output",sum("cachedTokens")::float8 cached,
 sum("costMicros") filter(where not byok)::float8 cost,
 sum("reservedMicros") filter(where not byok and "costMicros" is null)::float8 held
 FROM "AiRequest"`;
  const distribution = await tx.aiRequest.groupBy({
    by: ["provider", "model", "tier", "byok", "state"],
    where: { createdAt: { gte: month } },
    _count: true,
  });
  const keys = await tx.aiCredential.findMany({
    where: { userId: null },
    select: { provider: true, enabled: true, testedAt: true },
  });
  const history = customer
    ? await tx.aiRequest.findMany({
        where: { userId: customer },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          createdAt: true,
          capability: true,
          provider: true,
          model: true,
          state: true,
          inputTokens: true,
          outputTokens: true,
          byok: true,
          costMicros: true,
        },
      })
    : [];
  const override = customer ? await tx.aiPolicy.findUnique({ where: { id: "customer:" + customer } }) : null;
  return {
    settings: await config(tx),
    summary,
    distribution,
    keys,
    server: running(),
    history: history.map((h) => ({ ...h, costMicros: h.costMicros?.toString() ?? null })),
    override: override?.settings ?? null,
  };
}
