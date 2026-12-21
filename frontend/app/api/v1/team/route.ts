import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  requireAuthenticatedUser,
  requireAuthenticatedMutation,
  readJsonBody,
  apiError,
} from "@/lib/server/api";
import { metered } from "@/lib/saas/meter";
import {
  digest,
  entitlement,
  storage,
  checkLimit,
  type Tx,
} from "@/lib/saas/ledger";
import { analyze } from "@/components/studio/analysis";
import type { StoredContract } from "@/lib/contract/types";

const role = z.enum(["admin", "editor", "viewer"]);
const account = z.string().min(1).max(128);
const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("invite"), target: account, role }),
  z.object({
    action: z.literal("transfer"),
    target: account,
    confirm: z.literal(true),
  }),
  z.object({
    action: z.literal("accept"),
    token: z.string().regex(/^[a-f0-9]{64}$/),
    confirm: z.literal(true),
  }),
  z.object({ action: z.literal("remove"), target: account }),
  z.object({ action: z.literal("role"), target: account, role }),
  z.object({
    action: z.literal("comment"),
    body: z.string().trim().min(1).max(2000),
    pointer: z.string().max(1024),
    baseline: z.uuid(),
    candidate: z.uuid(),
  }),
  z.object({
    action: z.literal("approve"),
    baseline: z.uuid(),
    candidate: z.uuid(),
  }),
  z.object({
    action: z.literal("read"),
    page: z.number().int().min(0).max(10000),
  }),
]);
const denied = () => apiError("Workspace or invitation unavailable.", 404);
const conflict = () =>
  apiError("The review changed. Reload before continuing.", 409);
export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;
  const userId = auth.userId;
  return metered(userId, "team.list", { feature: "cloud" }, async (tx) => {
    const workspaces = await tx.workspace.findMany({
      where: { OR: [{ userId }, { members: { some: { userId } } }] },
      select: { id: true, name: true },
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
    return Response.json({ userId, workspaces });
  });
}
async function locked(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id=${id}::uuid FOR UPDATE`;
  return tx.workspace.findUnique({
    where: { id },
    select: {
      userId: true,
      baselineSnapshotId: true,
      candidateSnapshotId: true,
      direction: true,
    },
  });
}
export async function POST(req: Request) {
  const auth = await requireAuthenticatedMutation(req, {
    expectJsonBody: true,
  });
  if (!auth.ok) return auth.response;
  const data = z
    .object({ id: z.uuid(), command: action })
    .safeParse(await readJsonBody(req, 8192).catch(() => null));
  if (!data.success) return apiError("Invalid team action.", 400);
  const { id, command: c } = data.data,
    actor = auth.userId;
  return metered(
    actor,
    "team." + c.action,
    { feature: "cloud", workspaceId: id },
    async (tx, a) => {
      const w = await locked(tx, id);
      if (!w) return denied();
      const member = (userId: string) =>
        tx.reviewMember.findUnique({
          where: { workspaceId_userId: { workspaceId: id, userId } },
        });
      const owner = w.userId === actor;
      const mine = owner ? "owner" : (await member(actor))?.role;
      if (!mine && c.action !== "accept") return denied();
      if (!owner) {
        const host = await entitlement(tx, w.userId);
        if (host.state === "suspended" || !host.features.cloud) return denied();
      }
      const baseline = w.baselineSnapshotId,
        candidate = w.candidateSnapshotId;
      const log = async (subject?: string) =>
        tx.reviewActivity.create({
          data: {
            workspaceId: id,
            actorId: actor,
            action: c.action + ("role" in c ? "." + c.role : ""),
            subject,
            baseline,
            candidate,
            ...(c.action === "comment"
              ? { body: c.body, pointer: c.pointer }
              : {}),
          },
        });
      if (c.action === "read") {
        const members = await tx.reviewMember.findMany({
          where: { workspaceId: id },
          select: { userId: true, role: true },
        });
        const activity = await tx.reviewActivity.findMany({
          where: { workspaceId: id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 50,
          skip: c.page * 50,
        });
        const docs = await tx.contractSnapshot.findMany({
          where: {
            workspaceId: id,
            id: { in: [baseline, candidate].filter((x): x is string => !!x) },
          },
          select: { id: true, contract: true },
        });
        const old = docs.find((d) => d.id === baseline),
          next = docs.find((d) => d.id === candidate);
        const changes =
          old && next
            ? analyze(
                old.contract as unknown as StoredContract,
                next.contract as unknown as StoredContract,
                w.direction,
              )
                .rows.filter((x) => x.severity !== "unchanged")
                .map(({ pointer, title, severity }) => ({
                  pointer,
                  title,
                  severity,
                }))
            : [];
        return Response.json({
          mine,
          members,
          activity,
          changes,
          baseline,
          candidate,
          owner: w.userId,
        });
      }
      if (c.action === "accept") {
        const invite = await tx.reviewInvite.findFirst({
          where: {
            digest: digest(c.token),
            userId: actor,
            workspaceId: id,
            expiresAt: { gt: new Date() },
          },
        });
        if (!invite || owner) return denied();
        const issuer =
          invite.issuerId === w.userId
            ? "owner"
            : (await member(invite.issuerId))?.role;
        if (
          issuer !== "owner" &&
          (issuer !== "admin" || ["owner", "admin"].includes(invite.role))
        )
          return denied();
        if (invite.role === "owner") {
          if (!mine || issuer !== "owner") return denied();
          // Other workspace mutations hold their owner's subscription lock.
          // A transfer must serialize with them without waiting in reverse lock order.
          const previous = await tx.$queryRaw<
            { userId: string }[]
          >`SELECT "userId" FROM "Subscription" WHERE "userId"=${w.userId} FOR UPDATE SKIP LOCKED`;
          if (!previous.length) return conflict();
          if (await tx.monitor.count({ where: { workspaceId: id } }))
            return apiError(
              "Transfer is blocked while monitoring is attached.",
              409,
            );
          await checkLimit(
            tx,
            a,
            "workspaces",
            1 + (await tx.workspace.count({ where: { userId: actor } })),
          );
          await checkLimit(
            tx,
            a,
            "snapshots",
            await tx.contractSnapshot.count({ where: { workspaceId: id } }),
          );
          await tx.accessGrant.updateMany({
            where: { workspaceId: id, revokedAt: null },
            data: { revokedAt: a.now },
          });
          await tx.reviewInvite.deleteMany({ where: { workspaceId: id } });
          await tx.reviewMember.delete({
            where: { workspaceId_userId: { workspaceId: id, userId: actor } },
          });
          await tx.workspace.update({ where: { id }, data: { userId: actor } });
          await checkLimit(tx, a, "bytes", await storage(tx, actor));
        } else {
          if (mine) return conflict();
          await tx.reviewMember.create({
            data: { workspaceId: id, userId: actor, role: invite.role },
          });
          await tx.reviewInvite.delete({ where: { digest: invite.digest } });
        }
        await log(invite.role);
        return Response.json({ ok: true });
      }
      if (c.action === "comment" || c.action === "approve") {
        if (mine === "viewer") return denied();
        if (baseline !== c.baseline || candidate !== c.candidate)
          return conflict();
        await log();
        return Response.json({ ok: true });
      }
      if (!owner && mine !== "admin") return denied();
      if (c.target === actor || c.target === w.userId) return denied();
      const current = await member(c.target);
      if (
        !owner &&
        (current?.role === "admin" ||
          ("role" in c && c.role === "admin") ||
          c.action === "transfer")
      )
        return denied();
      if (c.action === "transfer" || c.action === "invite") {
        if (c.action === "transfer" ? !current : !!current) return conflict();
        if (
          !(await tx.user.findUnique({
            where: { id: c.target },
            select: { id: true },
          }))
        )
          return denied();
        const token = randomBytes(32).toString("hex");
        await tx.reviewInvite.deleteMany({
          where: { workspaceId: id, userId: c.target },
        });
        await tx.reviewInvite.create({
          data: {
            digest: digest(token),
            workspaceId: id,
            issuerId: actor,
            userId: c.target,
            role: c.action === "transfer" ? "owner" : c.role,
            expiresAt: new Date(+a.now + 86400000),
          },
        });
        await log(c.target);
        return Response.json({ token });
      }
      if (!current) return denied();
      const where = {
        workspaceId_userId: { workspaceId: id, userId: c.target },
      };
      await tx.reviewInvite.deleteMany({
        where: {
          workspaceId: id,
          OR: [{ userId: c.target }, { issuerId: c.target }],
        },
      });
      if (c.action === "remove") await tx.reviewMember.delete({ where });
      else await tx.reviewMember.update({ where, data: { role: c.role } });
      await log(c.target);
      return Response.json({ ok: true });
    },
  );
}
