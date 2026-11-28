import type { Prisma, SnapshotSource } from "@/generated/prisma/client";
import { inferContract } from "@/lib/contract/infer";
import { parseOpenApiText } from "@/lib/contract/openapi";
import { parsePayloadText } from "@/lib/contract/parse";
import type { PayloadSample, StoredContract } from "@/lib/contract/types";
import { prisma } from "@/lib/db/prisma";
import { workspaceAccessWhere } from "../authz";
import { BadRequestError, NotFoundError } from "../errors";
import { nextCursorFromRows } from "../http";
import { deleteOffloadedSnapshotBlob, prepareSnapshotStorage, readOffloadedSnapshotBlob } from "../storage";
import { recordAuditLog } from "./audit-service";
import { enqueueWorkspaceWebhooks } from "./webhook-service";

export async function listWorkspaceSnapshots(
  userId: string,
  workspaceId: string,
  options: { cursor?: string | null; limit?: number; includeSamples?: boolean } = {},
) {
  const workspace = await prisma.workspace.findFirst({
    where: { id: workspaceId, ...workspaceAccessWhere(userId, "viewer") },
    select: { id: true },
  });
  if (!workspace) throw new NotFoundError("Workspace not found.");

  const limit = options.limit ?? 50;
  const rows = await prisma.contractSnapshot.findMany({
    where: { workspaceId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    take: limit + 1,
    include: { samples: options.includeSamples ?? true },
  });

  return nextCursorFromRows(rows, limit);
}

export async function createWorkspaceSnapshot(
  userId: string,
  workspaceId: string,
  input: {
    versionLabel: string;
    notes: string;
    sourceFileName?: string | null;
    side: "baseline" | "candidate";
    source: SnapshotSource;
    payloads?: unknown[];
    documentText?: string;
  },
  ipAddress?: string,
) {
  let samples: PayloadSample[];
  let contract: StoredContract;
  try {
    if (typeof input.documentText === "string") {
      contract = parseOpenApiText(input.documentText);
      samples = [];
    } else {
      samples = parsePayloadText(JSON.stringify(input.payloads ?? []), {
        source: input.source === "workspace_import" ? "workspace-import" : input.source,
      });
      contract = inferContract(samples);
    }
  } catch (error) {
    throw new BadRequestError(error instanceof Error ? error.message : "Invalid payload samples.");
  }

  const storage = await prepareSnapshotStorage({ workspaceId, contract, samples });

  const result = await prisma.$transaction(async (tx) => {
    const workspace = await tx.workspace.findFirst({
      where: { id: workspaceId, ...workspaceAccessWhere(userId, "maintainer") },
      select: { id: true, organizationId: true },
    });
    if (!workspace) return null;

    const snapshot = await tx.contractSnapshot.create({
      data: {
        workspaceId,
        versionLabel: input.versionLabel,
        notes: input.notes,
        sourceFileName: input.sourceFileName ?? null,
        contract: contract as unknown as Prisma.InputJsonValue,
        contentSha256: storage.contentSha256,
        byteSize: storage.byteSize,
        storageProvider: storage.storageProvider,
        storageKey: storage.storageKey,
        samples: {
          create: samples.map((sample) => ({
            label: sample.label,
            source: input.source,
            capturedAt: new Date(sample.capturedAt),
            value: sample.value as unknown as Prisma.InputJsonValue,
          })),
        },
      },
      include: { samples: true },
    });

    await tx.workspace.update({
      where: { id: workspace.id },
      data: { [input.side === "baseline" ? "baselineSnapshotId" : "candidateSnapshotId"]: snapshot.id },
    });

    const updatedWorkspace = await tx.workspace.findFirst({
      where: { id: workspace.id, ...workspaceAccessWhere(userId, "viewer") },
      select: { id: true, organizationId: true, baselineSnapshotId: true, candidateSnapshotId: true, updatedAt: true },
    });

    return { snapshot, workspace: updatedWorkspace };
  });

  if (!result) throw new NotFoundError("Workspace not found.");

  await recordAuditLog({
    organizationId: result.workspace?.organizationId,
    workspaceId,
    actorUserId: userId,
    action: "snapshot.created",
    targetType: "contract_snapshot",
    targetId: result.snapshot.id,
    metadata: { side: input.side, versionLabel: input.versionLabel, byteSize: storage.byteSize },
    ipAddress,
  });

  await enqueueWorkspaceWebhooks({
    workspaceId,
    event: "snapshot-created",
    payload: {
      snapshotId: result.snapshot.id,
      versionLabel: result.snapshot.versionLabel,
      side: input.side,
    },
  });

  return result;
}

export async function getSnapshotDetail(userId: string, snapshotId: string) {
  const snapshot = await prisma.contractSnapshot.findFirst({
    where: { id: snapshotId, workspace: workspaceAccessWhere(userId, "viewer") },
    include: { samples: true },
  });
  if (!snapshot) throw new NotFoundError("Snapshot not found.");

  if (snapshot.storageProvider === "s3" && snapshot.storageKey) {
    const blob = await readOffloadedSnapshotBlob(snapshot.storageKey);
    if (blob?.contract) {
      return {
        ...snapshot,
        contract: blob.contract,
        ...(Array.isArray(blob.samples) ? { samples: blob.samples } : {}),
      };
    }
  }
  return snapshot;
}

export async function updateSnapshot(
  userId: string,
  snapshotId: string,
  input: { versionLabel?: string; notes?: string },
) {
  const result = await prisma.contractSnapshot.updateMany({
    where: { id: snapshotId, workspace: workspaceAccessWhere(userId, "maintainer") },
    data: input,
  });
  if (result.count !== 1) throw new NotFoundError("Snapshot not found.");
  const snapshot = await prisma.contractSnapshot.findFirst({
    where: { id: snapshotId, workspace: workspaceAccessWhere(userId, "viewer") },
    include: { samples: true },
  });
  if (!snapshot) throw new NotFoundError("Snapshot not found.");
  return snapshot;
}

export async function deleteSnapshot(userId: string, snapshotId: string, ipAddress?: string) {
  let deletedStorageKey: string | null = null;
  let workspaceId: string | null = null;
  let organizationId: string | null = null;

  const deleted = await prisma.$transaction(async (tx) => {
    const snapshot = await tx.contractSnapshot.findFirst({
      where: { id: snapshotId, workspace: workspaceAccessWhere(userId, "maintainer") },
      select: { id: true, workspaceId: true, storageKey: true },
    });
    if (!snapshot) return null;

    const workspace = await tx.workspace.findFirst({
      where: { id: snapshot.workspaceId, ...workspaceAccessWhere(userId, "maintainer") },
      select: { id: true, organizationId: true, baselineSnapshotId: true, candidateSnapshotId: true },
    });
    if (!workspace) return null;

    workspaceId = workspace.id;
    organizationId = workspace.organizationId;
    deletedStorageKey = snapshot.storageKey ?? null;

    await tx.workspace.update({
      where: { id: workspace.id },
      data: {
        ...(workspace.baselineSnapshotId === snapshot.id ? { baselineSnapshot: { disconnect: true } } : {}),
        ...(workspace.candidateSnapshotId === snapshot.id ? { candidateSnapshot: { disconnect: true } } : {}),
      },
    });
    await tx.contractSnapshot.delete({ where: { id: snapshot.id } });
    return { id: snapshot.id };
  });

  if (!deleted) throw new NotFoundError("Snapshot not found.");
  await deleteOffloadedSnapshotBlob(deletedStorageKey);

  await recordAuditLog({
    organizationId,
    workspaceId,
    actorUserId: userId,
    action: "snapshot.deleted",
    targetType: "contract_snapshot",
    targetId: snapshotId,
    ipAddress,
  });
}
