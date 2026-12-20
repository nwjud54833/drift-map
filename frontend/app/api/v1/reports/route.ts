import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import {
  requireAuthenticatedMutation,
  apiError,
  readJsonBody,
} from "@/lib/server/api";
import { prisma } from "@/lib/db/prisma";
import { issueGrant, metered } from "@/lib/saas/meter";
import { analyze } from "@/components/studio/analysis";
import { summary } from "@/components/studio/report";
import type { StoredContract } from "@/lib/contract/types";
const input = z
  .object({
    workspaceId: z.uuid(),
    first: z.uuid(),
    second: z.uuid(),
    days: z.number().int().min(1).max(30),
  })
  .strict();
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};
export async function POST(request: Request) {
  const auth = await requireAuthenticatedMutation(request, {
    expectJsonBody: true,
  });
  if (!auth.ok) return auth.response;
  const parsed = input.safeParse(
    await readJsonBody(request, 2048).catch(() => null),
  );
  if (!parsed.success || parsed.data.first === parsed.data.second)
    return apiError("Select two saved snapshots and 1–30 days.", 400);
  const { workspaceId, first, second, days } = parsed.data;
  return metered(
    auth.userId,
    "report.issue",
    { workspaceId, feature: "reviews" },
    async (tx, a) => {
      if (
        (await tx.contractSnapshot.count({
          where: {
            id: { in: [first, second] },
            workspaceId,
            workspace: { userId: a.userId },
          },
        })) !== 2
      )
        return apiError("Snapshots unavailable.", 404);
      const key = randomBytes(32).toString("hex");
      const g = await issueGrant(
        tx,
        a,
        workspaceId,
        "review",
        "report:" + first + ":" + second + ":" + hash(key),
        new Date(+a.now + days * 86400000),
      );
      return Response.json(
        { token: g.id + "." + key, expiresAt: g.expiresAt },
        { headers },
      );
    },
  );
}
export async function GET(req: Request) {
  const match = /^Bearer ([a-f0-9-]{36})\.([a-f0-9]{64})$/.exec(
    req.headers.get("authorization") ?? "",
  );
  const denied = () => apiError("Report unavailable or expired.", 404);
  if (!match || !z.uuid().safeParse(match[1]).success) return denied();
  try {
    const grant = await prisma.accessGrant.findUnique({
      where: { id: match[1] },
      select: { userId: true, workspaceId: true, binding: true },
    });
    if (!grant) return denied();
    const [kind, first, second, key] = grant.binding.split(":");
    if (kind !== "report" || key !== hash(match[2])) return denied();
    return await metered(
      grant.userId,
      "report.read",
      { feature: "reviews", workspaceId: grant.workspaceId },
      async (tx, a) => {
        const valid = await tx.accessGrant.findFirst({
          where: {
            id: match[1],
            kind: "review",
            binding: grant.binding,
            revokedAt: null,
            expiresAt: { gt: a.now },
            workspace: { userId: a.userId },
          },
        });
        if (!valid) return denied();
        const w = await tx.workspace.findFirst({
          where: { id: grant.workspaceId, userId: a.userId },
          select: {
            direction: true,
            snapshots: {
              where: { id: { in: [first, second] } },
              select: { contract: true, id: true },
            },
          },
        });
        const l = w?.snapshots.find((x) => x.id === first),
          r = w?.snapshots.find((x) => x.id === second);
        if (!l || !r || !w) return denied();
        return Response.json(
          summary(
            analyze(
              l.contract as unknown as StoredContract,
              r.contract as unknown as StoredContract,
              w.direction,
            ),
            "Baseline",
            "Candidate",
            [],
          ),
          { headers },
        );
      },
    );
  } catch {
    return apiError("Unable to load report.", 503);
  }
}
