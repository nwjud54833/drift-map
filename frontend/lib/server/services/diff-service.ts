import { Prisma, type ChangeKind as PrismaChangeKind } from "@/generated/prisma/client";
import { buildDiff, compareContracts } from "@/lib/contract/compare";
import { inferContract } from "@/lib/contract/infer";
import { OpenApiComparisonError } from "@/lib/contract/openapi";
import { parsePayloadText } from "@/lib/contract/parse";
import type { ChangeKind, ChangeSeverity, ContractChange, ContractDirection, SnapshotSource, StoredContract } from "@/lib/contract/types";
import { ruleIdFor } from "@/lib/driftmap/rules";
import { prisma } from "@/lib/db/prisma";
import { workspaceAccessWhere } from "../authz";
import { BadRequestError, NotFoundError, UnprocessableError } from "../errors";
import { nextCursorFromRows } from "../http";
import { prepareSnapshotStorage } from "../storage";

const sourceToDb: Record<SnapshotSource, "paste" | "file" | "fixture" | "workspace_import"> = {
  paste: "paste",
  file: "file",
  fixture: "fixture",
  "workspace-import": "workspace_import",
};

const kindToDb = (kind: ChangeKind): PrismaChangeKind => kind.replaceAll("-", "_") as PrismaChangeKind;

function applyRulePolicy(
  changes: ContractChange[],
  direction: ContractDirection,
  rules: Record<string, ChangeSeverity> | null | undefined,
): ContractChange[] {
  if (!rules || Object.keys(rules).length === 0) return changes;
  return changes.map((change) => {
    const rule = ruleIdFor(change.kind, direction, change.before, change.after);
    const override = rules[rule];
    return override ? { ...change, severity: override } : change;
  });
}

async function loadWorkspaceRuleOverrides(workspaceId: string): Promise<Record<string, ChangeSeverity> | null> {
  const delegate = (prisma as unknown as {
    rulePolicy?: { findUnique?: (args: unknown) => Promise<{ rules: unknown } | null> };
  }).rulePolicy;
  if (typeof delegate?.findUnique !== "function") return null;
  const policy = await delegate.findUnique({ where: { workspaceId }, select: { rules: true } });
  if (!policy || !policy.rules || typeof policy.rules !== "object" || Array.isArray(policy.rules)) return null;
  return policy.rules as Record<string, ChangeSeverity>;
}

export async function listWorkspaceDiffs(
  userId: string,
  options: { workspaceId?: string | null; cursor?: string | null; limit?: number } = {},
) {
  const limit = options.limit ?? 50;
  const rows = await prisma.contractDiff.findMany({
    where: {
      ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
      workspace: workspaceAccessWhere(userId, "viewer"),
    },
    orderBy: [{ generatedAt: "desc" }, { id: "desc" }],
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    take: limit + 1,
    select: {
      id: true,
      workspaceId: true,
      baselineSnapshotId: true,
      candidateSnapshotId: true,
      direction: true,
      summary: true,
      generatedAt: true,
    },
  });

  return nextCursorFromRows(rows, limit);
}

export async function getDiffDetail(
  userId: string,
  query: {
    workspaceId: string;
    baselineSnapshotId: string;
    candidateSnapshotId: string;
    direction?: ContractDirection | null;
  },
) {
  const diff = await prisma.contractDiff.findFirst({
    where: {
      workspaceId: query.workspaceId,
      baselineSnapshotId: query.baselineSnapshotId,
      candidateSnapshotId: query.candidateSnapshotId,
      ...(query.direction ? { direction: query.direction } : {}),
      workspace: workspaceAccessWhere(userId, "viewer"),
    },
    include: { changes: { orderBy: [{ severity: "asc" }, { pointer: "asc" }] } },
  });
  if (!diff) throw new NotFoundError("Diff not found.");
  return diff;
}

export async function createOrComputePayloadDiff(
  userId: string,
  input: {
    workspaceId?: string;
    workspaceName?: string;
    direction: ContractDirection;
    baseline: { label: string; payloads: unknown[] };
    candidate: { label: string; payloads: unknown[] };
  },
) {
  let baselineSamples;
  let candidateSamples;
  try {
    baselineSamples = parsePayloadText(JSON.stringify(input.baseline.payloads), { source: "paste" });
    candidateSamples = parsePayloadText(JSON.stringify(input.candidate.payloads), { source: "paste" });
  } catch (error) {
    throw new BadRequestError(error instanceof Error ? error.message : "Invalid payload samples.");
  }

  const direction = input.direction;
  const baselineContract = inferContract(baselineSamples);
  const candidateContract = inferContract(candidateSamples);
  const ruleOverrides = input.workspaceId ? await loadWorkspaceRuleOverrides(input.workspaceId) : null;

  let changes: ContractChange[];
  try {
    changes = applyRulePolicy(compareContracts(baselineContract, candidateContract, direction), direction, ruleOverrides);
  } catch (error) {
    if (error instanceof OpenApiComparisonError) throw new UnprocessableError(error.message);
    throw error;
  }

  const generatedAt = new Date().toISOString();
  const [baselineStorage, candidateStorage] = await Promise.all([
    prepareSnapshotStorage({ workspaceId: input.workspaceId ?? "new", contract: baselineContract, samples: baselineSamples }),
    prepareSnapshotStorage({ workspaceId: input.workspaceId ?? "new", contract: candidateContract, samples: candidateSamples }),
  ]);

  const result = await prisma.$transaction(async (tx) => {
    const workspace = input.workspaceId
      ? await tx.workspace.findFirst({ where: { id: input.workspaceId, ...workspaceAccessWhere(userId, "maintainer") } })
      : await tx.workspace.create({
          data: { userId, name: input.workspaceName ?? "Contract diff", direction },
        });
    if (!workspace) return null;

    const [baseline, candidate] = await Promise.all([
      tx.contractSnapshot.create({
        data: {
          workspaceId: workspace.id,
          versionLabel: input.baseline.label,
          contract: baselineContract as never,
          contentSha256: baselineStorage.contentSha256,
          byteSize: baselineStorage.byteSize,
          storageProvider: baselineStorage.storageProvider,
          storageKey: baselineStorage.storageKey,
          samples: {
            create: baselineSamples.map((sample) => ({
              label: sample.label,
              source: sourceToDb[sample.source],
              capturedAt: new Date(sample.capturedAt),
              value: sample.value as never,
            })),
          },
        },
      }),
      tx.contractSnapshot.create({
        data: {
          workspaceId: workspace.id,
          versionLabel: input.candidate.label,
          contract: candidateContract as never,
          contentSha256: candidateStorage.contentSha256,
          byteSize: candidateStorage.byteSize,
          storageProvider: candidateStorage.storageProvider,
          storageKey: candidateStorage.storageKey,
          samples: {
            create: candidateSamples.map((sample) => ({
              label: sample.label,
              source: sourceToDb[sample.source],
              capturedAt: new Date(sample.capturedAt),
              value: sample.value as never,
            })),
          },
        },
      }),
    ]);

    const diff = buildDiff(baseline.id, candidate.id, direction, changes, generatedAt);
    const savedDiff = await tx.contractDiff.create({
      data: {
        workspaceId: workspace.id,
        baselineSnapshotId: baseline.id,
        candidateSnapshotId: candidate.id,
        direction,
        summary: diff.summary,
        changes: {
          create: changes.map((change) => ({
            id: `${baseline.id}:${candidate.id}:${change.id}`,
            pointer: change.pointer,
            kind: kindToDb(change.kind),
            severity: change.severity,
            title: change.title,
            explanation: change.explanation,
            beforeNode: change.before === null ? Prisma.DbNull : (change.before as never),
            afterNode: change.after === null ? Prisma.DbNull : (change.after as never),
          })),
        },
      },
    });

    await tx.workspace.update({
      where: { id: workspace.id },
      data: { direction, baselineSnapshotId: baseline.id, candidateSnapshotId: candidate.id },
    });

    return {
      workspaceId: workspace.id,
      baselineSnapshotId: baseline.id,
      candidateSnapshotId: candidate.id,
      diff: { ...diff, id: savedDiff.id },
    };
  });

  if (!result) throw new NotFoundError("Workspace not found.");
  return result;
}

export async function saveSnapshotDiff(
  userId: string,
  input: { workspaceId: string; baselineSnapshotId: string; candidateSnapshotId: string },
) {
  const ruleOverrides = await loadWorkspaceRuleOverrides(input.workspaceId);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.findFirst({
        where: { id: input.workspaceId, ...workspaceAccessWhere(userId, "maintainer") },
      });
      if (!workspace) return null;

      const [baseline, candidate] = await Promise.all([
        tx.contractSnapshot.findFirst({ where: { id: input.baselineSnapshotId, workspaceId: workspace.id } }),
        tx.contractSnapshot.findFirst({ where: { id: input.candidateSnapshotId, workspaceId: workspace.id } }),
      ]);
      if (!baseline || !candidate) return null;

      const direction = workspace.direction as ContractDirection;
      const changes = applyRulePolicy(
        compareContracts(baseline.contract as unknown as StoredContract, candidate.contract as unknown as StoredContract, direction),
        direction,
        ruleOverrides,
      );
      const diff = buildDiff(baseline.id, candidate.id, direction, changes);
      const unique = { baselineSnapshotId: baseline.id, candidateSnapshotId: candidate.id, direction };

      const saved = await tx.contractDiff.upsert({
        where: { baselineSnapshotId_candidateSnapshotId_direction: unique },
        create: { workspaceId: workspace.id, ...unique, summary: diff.summary },
        update: { workspaceId: workspace.id, summary: diff.summary },
      });

      await tx.contractChange.deleteMany({ where: { diffId: saved.id } });
      if (changes.length) {
        await tx.contractChange.createMany({
          data: changes.map((change) => ({
            id: `${saved.id}:${change.id}`,
            diffId: saved.id,
            pointer: change.pointer,
            kind: kindToDb(change.kind),
            severity: change.severity,
            title: change.title,
            explanation: change.explanation,
            beforeNode: change.before === null ? Prisma.DbNull : (change.before as never),
            afterNode: change.after === null ? Prisma.DbNull : (change.after as never),
          })),
        });
      }

      return tx.contractDiff.findUnique({
        where: { id: saved.id },
        include: { changes: { orderBy: [{ severity: "asc" }, { pointer: "asc" }] } },
      });
    });

    if (!result) throw new NotFoundError("Workspace or snapshot not found.");
    return result;
  } catch (error) {
    if (error instanceof OpenApiComparisonError) throw new UnprocessableError(error.message);
    throw error;
  }
}
