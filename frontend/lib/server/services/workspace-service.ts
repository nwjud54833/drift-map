import type { ContractDirection, Prisma, SnapshotSource } from "@/generated/prisma/client";
import { inferContract } from "@/lib/contract/infer";
import { parseOpenApiText } from "@/lib/contract/openapi";
import { parsePayloadText } from "@/lib/contract/parse";
import type { PayloadSample, StoredContract } from "@/lib/contract/types";
import { prisma } from "@/lib/db/prisma";
import { requireOrgMembership, requireWorkspaceAccess, workspaceAccessWhere } from "../authz";
import { getPlanEntitlements } from "../config";
import { BadRequestError, ForbiddenError, NotFoundError } from "../errors";
import { nextCursorFromRows } from "../http";
import { deleteOffloadedSnapshotBlob, prepareSnapshotStorage } from "../storage";
import { recordAuditLog } from "./audit-service";
import { ensurePersonalOrganization } from "./organization-service";

const WORKSPACE_PUBLIC_SELECT = {
  id: true,
  organizationId: true,
  name: true,
  direction: true,
  defaultBranch: true,
  retentionDays: true,
  archivedAt: true,
  baselineSnapshotId: true,
  candidateSnapshotId: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function listWorkspaces(
  userId: string,
  options: { cursor?: string | null; limit?: number; organizationId?: string | null; includeArchived?: boolean } = {},
) {
  const limit = options.limit ?? 50;
  const where = {
    ...workspaceAccessWhere(userId, "viewer"),
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.includeArchived ? {} : { archivedAt: null }),
  };

  // When running under lightweight route mocks where `findMany` ignores `take` or returns plain rows,
  // requesting `take: limit + 1` still preserves full compatibility while enabling cursor pagination.
  const rows = await prisma.workspace.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    take: limit + 1,
    select: WORKSPACE_PUBLIC_SELECT,
  });

  return nextCursorFromRows(rows, limit);
}

export async function getWorkspaceDetail(userId: string, workspaceId: string) {
  const workspace = await prisma.workspace.findFirst({
    where: { id: workspaceId, ...workspaceAccessWhere(userId, "viewer") },
    include: { snapshots: { orderBy: { createdAt: "asc" }, include: { samples: true } } },
  });
  if (!workspace) throw new NotFoundError("Workspace not found.");
  return workspace;
}

export async function createWorkspace(
  userId: string,
  input: {
    name: string;
    direction: ContractDirection;
    organizationId?: string;
    defaultBranch?: string;
    retentionDays?: number;
  },
  ipAddress?: string,
) {
  let organizationId: string | undefined = input.organizationId;
  let planLimit = getPlanEntitlements("free").maxWorkspaces;

  if (organizationId) {
    await requireOrgMembership(organizationId, userId, "maintainer");
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { plan: true, _count: { select: { workspaces: true } } },
    });
    if (!org) throw new NotFoundError("Organization not found.");
    planLimit = getPlanEntitlements(org.plan).maxWorkspaces;
    if (org._count.workspaces >= planLimit) {
      throw new ForbiddenError(`Your ${org.plan} plan allows up to ${planLimit} workspaces in an organization.`);
    }
  } else {
    const orgDelegate = (prisma as unknown as { organization?: { findUnique?: unknown } }).organization;
    if (typeof orgDelegate?.findUnique === "function") {
      const personal = await ensurePersonalOrganization(userId);
      organizationId = personal.id;
    }
  }

  const workspace = await prisma.workspace.create({
    data: {
      name: input.name,
      direction: input.direction,
      userId,
      ...(organizationId ? { organizationId } : {}),
      ...(input.defaultBranch ? { defaultBranch: input.defaultBranch } : {}),
      ...(input.retentionDays !== undefined ? { retentionDays: input.retentionDays } : {}),
    },
    select: WORKSPACE_PUBLIC_SELECT,
  });

  await recordAuditLog({
    organizationId: workspace.organizationId,
    workspaceId: workspace.id,
    actorUserId: userId,
    action: "workspace.created",
    targetType: "workspace",
    targetId: workspace.id,
    metadata: { name: workspace.name, direction: workspace.direction },
    ipAddress,
  });

  return workspace;
}

export async function updateWorkspace(
  userId: string,
  workspaceId: string,
  input: {
    name?: string;
    direction?: ContractDirection;
    baselineSnapshotId?: string | null;
    candidateSnapshotId?: string | null;
    defaultBranch?: string;
    retentionDays?: number;
    archived?: boolean;
  },
  ipAddress?: string,
) {
  const hasBaseline = Object.prototype.hasOwnProperty.call(input, "baselineSnapshotId");
  const hasCandidate = Object.prototype.hasOwnProperty.call(input, "candidateSnapshotId");

  const updated = await prisma.$transaction(async (tx) => {
    const workspace = await tx.workspace.findFirst({
      where: { id: workspaceId, ...workspaceAccessWhere(userId, "maintainer") },
      select: { id: true, organizationId: true },
    });
    if (!workspace) return null;

    const pointerIds = [input.baselineSnapshotId, input.candidateSnapshotId].filter((id): id is string => Boolean(id));
    if (pointerIds.length) {
      const ownedSnapshots = await tx.contractSnapshot.count({ where: { id: { in: pointerIds }, workspaceId } });
      if (ownedSnapshots !== pointerIds.length) return "invalid-snapshot" as const;
    }

    const commonData = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.direction !== undefined ? { direction: input.direction } : {}),
      ...(input.defaultBranch !== undefined ? { defaultBranch: input.defaultBranch } : {}),
      ...(input.retentionDays !== undefined ? { retentionDays: input.retentionDays } : {}),
      ...(input.archived !== undefined ? { archivedAt: input.archived ? new Date() : null } : {}),
    };

    if (hasBaseline || hasCandidate) {
      return tx.workspace.update({
        where: { id: workspace.id },
        data: {
          ...commonData,
          ...(hasBaseline ? { baselineSnapshot: input.baselineSnapshotId ? { connect: { id: input.baselineSnapshotId } } : { disconnect: true } } : {}),
          ...(hasCandidate ? { candidateSnapshot: input.candidateSnapshotId ? { connect: { id: input.candidateSnapshotId } } : { disconnect: true } } : {}),
        },
        select: WORKSPACE_PUBLIC_SELECT,
      });
    }

    return tx.workspace.update({
      where: { id: workspace.id },
      data: commonData,
      select: WORKSPACE_PUBLIC_SELECT,
    });
  });

  if (!updated) throw new NotFoundError("Workspace not found.");
  if (updated === "invalid-snapshot") throw new NotFoundError("Referenced snapshot not found.");

  await recordAuditLog({
    organizationId: updated.organizationId,
    workspaceId: updated.id,
    actorUserId: userId,
    action: "workspace.updated",
    targetType: "workspace",
    targetId: updated.id,
    ipAddress,
  });

  return updated;
}

export async function deleteWorkspace(userId: string, workspaceId: string, ipAddress?: string) {
  const snapshotDelegate = (prisma as unknown as { contractSnapshot?: { findMany?: (args: unknown) => Promise<Array<{ storageKey: string | null }>> } }).contractSnapshot;
  let storageKeys: string[] = [];
  if (typeof snapshotDelegate?.findMany === "function") {
    const snapshots = await snapshotDelegate.findMany({
      where: { workspaceId, workspace: workspaceAccessWhere(userId, "admin"), storageKey: { not: null } },
      select: { storageKey: true },
    });
    storageKeys = snapshots.map((s) => s.storageKey).filter((k): k is string => Boolean(k));
  }

  const result = await prisma.workspace.deleteMany({
    where: { id: workspaceId, ...workspaceAccessWhere(userId, "admin") },
  });
  if (result.count !== 1) throw new NotFoundError("Workspace not found.");

  await Promise.all(storageKeys.map((key) => deleteOffloadedSnapshotBlob(key)));
  await recordAuditLog({
    workspaceId,
    actorUserId: userId,
    action: "workspace.deleted",
    targetType: "workspace",
    targetId: workspaceId,
    ipAddress,
  });
}

export async function getWorkspaceRulePolicy(userId: string, workspaceId: string) {
  await requireWorkspaceAccess(workspaceId, userId, "viewer");
  const policy = await prisma.rulePolicy.findUnique({
    where: { workspaceId },
    select: { id: true, workspaceId: true, failOn: true, rules: true, updatedByUserId: true, updatedAt: true },
  });
  return policy ?? { workspaceId, failOn: "breaking", rules: {}, updatedByUserId: null, updatedAt: null };
}

export async function upsertWorkspaceRulePolicy(
  userId: string,
  workspaceId: string,
  input: { failOn: "breaking" | "warning" | "off"; rules: Record<string, string> },
  ipAddress?: string,
) {
  const workspace = await requireWorkspaceAccess(workspaceId, userId, "maintainer");
  const policy = await prisma.rulePolicy.upsert({
    where: { workspaceId },
    create: {
      workspaceId,
      failOn: input.failOn,
      rules: input.rules as Prisma.InputJsonValue,
      updatedByUserId: userId,
    },
    update: {
      failOn: input.failOn,
      rules: input.rules as Prisma.InputJsonValue,
      updatedByUserId: userId,
    },
    select: { id: true, workspaceId: true, failOn: true, rules: true, updatedByUserId: true, updatedAt: true },
  });

  await recordAuditLog({
    organizationId: workspace.organizationId,
    workspaceId,
    actorUserId: userId,
    action: "policy.updated",
    targetType: "rule_policy",
    targetId: policy.id,
    metadata: { failOn: policy.failOn, overrideCount: Object.keys(input.rules).length },
    ipAddress,
  });

  return policy;
}

export async function importLocalWorkspacesBatch(
  userId: string,
  input: {
    organizationId?: string;
    workspaces: Array<{
      name: string;
      direction: ContractDirection;
      snapshots: Array<{
        versionLabel: string;
        notes: string;
        sourceFileName?: string | null;
        role: "baseline" | "candidate" | "history";
        source: SnapshotSource;
        payloads?: unknown[];
        documentText?: string;
      }>;
    }>;
  },
  ipAddress?: string,
) {
  let organizationId = input.organizationId;
  if (organizationId) {
    await requireOrgMembership(organizationId, userId, "maintainer");
  } else {
    const personal = await ensurePersonalOrganization(userId);
    organizationId = personal.id;
  }

  const parsedWorkspaces = input.workspaces.map((ws) => ({
    ...ws,
    snapshots: ws.snapshots.map((snap) => {
      try {
        if (snap.documentText) {
          return {
            ...snap,
            contract: parseOpenApiText(snap.documentText) as StoredContract,
            samples: [] as PayloadSample[],
          };
        }
        const samples = parsePayloadText(JSON.stringify(snap.payloads ?? []), { source: "workspace-import" });
        return {
          ...snap,
          contract: inferContract(samples) as StoredContract,
          samples,
        };
      } catch (error) {
        throw new BadRequestError(error instanceof Error ? error.message : "Invalid imported snapshot document.");
      }
    }),
  }));

  const prepared = await Promise.all(
    parsedWorkspaces.map(async (ws) => ({
      name: ws.name,
      direction: ws.direction,
      snapshots: await Promise.all(
        ws.snapshots.map(async (snap) => ({
          ...snap,
          storage: await prepareSnapshotStorage({
            workspaceId: "batch-import",
            contract: snap.contract,
            samples: snap.samples,
          }),
        })),
      ),
    })),
  );

  const imported = await prisma.$transaction(async (tx) => {
    const results = [];
    for (const ws of prepared) {
      const createdWs = await tx.workspace.create({
        data: {
          name: ws.name,
          direction: ws.direction,
          userId,
          organizationId: organizationId!,
        },
        select: { id: true, name: true, direction: true, createdAt: true },
      });

      let baselineSnapshotId: string | null = null;
      let candidateSnapshotId: string | null = null;

      for (const snap of ws.snapshots) {
        const createdSnap = await tx.contractSnapshot.create({
          data: {
            workspaceId: createdWs.id,
            versionLabel: snap.versionLabel,
            notes: snap.notes,
            sourceFileName: snap.sourceFileName ?? null,
            contract: snap.contract as unknown as Prisma.InputJsonValue,
            contentSha256: snap.storage.contentSha256,
            byteSize: snap.storage.byteSize,
            storageProvider: snap.storage.storageProvider,
            storageKey: snap.storage.storageKey,
            samples: snap.samples.length
              ? {
                  create: snap.samples.map((sample) => ({
                    label: sample.label,
                    source: snap.source,
                    capturedAt: new Date(sample.capturedAt),
                    value: sample.value as unknown as Prisma.InputJsonValue,
                  })),
                }
              : undefined,
          },
          select: { id: true },
        });
        if (snap.role === "baseline") baselineSnapshotId = createdSnap.id;
        if (snap.role === "candidate") candidateSnapshotId = createdSnap.id;
      }

      if (baselineSnapshotId || candidateSnapshotId) {
        await tx.workspace.update({
          where: { id: createdWs.id },
          data: {
            ...(baselineSnapshotId ? { baselineSnapshotId } : {}),
            ...(candidateSnapshotId ? { candidateSnapshotId } : {}),
          },
        });
      }

      results.push({
        id: createdWs.id,
        name: createdWs.name,
        direction: createdWs.direction,
        baselineSnapshotId,
        candidateSnapshotId,
        snapshotCount: ws.snapshots.length,
      });
    }
    return results;
  });

  await recordAuditLog({
    organizationId,
    actorUserId: userId,
    action: "workspace.batch_imported",
    targetType: "organization",
    targetId: organizationId,
    metadata: { count: imported.length },
    ipAddress,
  });

  return imported;
}
