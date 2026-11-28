import { prisma } from "@/lib/db/prisma";
import { deleteOffloadedSnapshotBlob } from "../storage";

export async function runRetentionCleanup() {
  const now = new Date();
  const oldDeliveriesCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [rateLimits, idempotency, deliveries] = await Promise.all([
    prisma.rateLimitBucket.deleteMany({ where: { resetAt: { lte: now } } }),
    prisma.idempotencyRecord.deleteMany({ where: { expiresAt: { lte: now } } }),
    prisma.webhookDelivery.deleteMany({
      where: { status: { in: ["delivered", "dead"] }, createdAt: { lt: oldDeliveriesCutoff } },
    }),
  ]);

  const workspaces = await prisma.workspace.findMany({
    select: {
      id: true,
      retentionDays: true,
      baselineSnapshotId: true,
      candidateSnapshotId: true,
    },
  });

  let prunedSnapshots = 0;
  const blobKeys: string[] = [];

  for (const ws of workspaces) {
    const cutoff = new Date(now.getTime() - Math.max(1, ws.retentionDays) * 24 * 60 * 60 * 1000);
    const protectedIds = [ws.baselineSnapshotId, ws.candidateSnapshotId].filter((id): id is string => Boolean(id));
    const expired = await prisma.contractSnapshot.findMany({
      where: {
        workspaceId: ws.id,
        createdAt: { lt: cutoff },
        ...(protectedIds.length ? { id: { notIn: protectedIds } } : {}),
      },
      select: { id: true, storageKey: true },
      take: 200,
    });
    if (!expired.length) continue;

    for (const snap of expired) {
      if (snap.storageKey) blobKeys.push(snap.storageKey);
    }
    const deleted = await prisma.contractSnapshot.deleteMany({
      where: { id: { in: expired.map((snap) => snap.id) } },
    });
    prunedSnapshots += deleted.count;
  }

  await Promise.all(blobKeys.map((key) => deleteOffloadedSnapshotBlob(key)));

  return {
    prunedRateLimitBuckets: rateLimits.count,
    prunedIdempotencyRecords: idempotency.count,
    prunedWebhookDeliveries: deliveries.count,
    prunedSnapshots,
  };
}
