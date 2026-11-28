import type { CiProvider, CiVerdict, ContractDirection } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { authenticatedUserId } from "../api";
import { requireWorkspaceAccess } from "../authz";
import { NotFoundError, UnauthorizedError } from "../errors";
import { nextCursorFromRows } from "../http";
import { recordAuditLog } from "./audit-service";
import { extractBearerToken, verifyWorkspaceApiToken } from "./token-service";
import { enqueueWorkspaceWebhooks } from "./webhook-service";

export async function listCiRuns(
  userId: string,
  workspaceId: string,
  options: { cursor?: string | null; limit?: number; branch?: string | null; verdict?: CiVerdict | null } = {},
) {
  await requireWorkspaceAccess(workspaceId, userId, "viewer");
  const limit = options.limit ?? 50;
  const rows = await prisma.ciCheckRun.findMany({
    where: {
      workspaceId,
      ...(options.branch ? { branch: options.branch } : {}),
      ...(options.verdict ? { verdict: options.verdict } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    take: limit + 1,
    select: {
      id: true,
      workspaceId: true,
      baselineSnapshotId: true,
      candidateSnapshotId: true,
      diffId: true,
      provider: true,
      branch: true,
      prNumber: true,
      commitSha: true,
      actor: true,
      direction: true,
      verdict: true,
      breakingCount: true,
      warningCount: true,
      safeCount: true,
      infoCount: true,
      durationMs: true,
      reportUrl: true,
      createdAt: true,
    },
  });

  return nextCursorFromRows(rows, limit);
}

export async function recordCiRun(options: {
  request: Request;
  workspaceId: string;
  input: {
    provider: CiProvider;
    branch?: string;
    prNumber?: number;
    commitSha?: string;
    actor?: string;
    direction: ContractDirection;
    verdict: CiVerdict;
    breakingCount: number;
    warningCount: number;
    safeCount: number;
    infoCount: number;
    durationMs?: number;
    reportUrl?: string;
    baselineSnapshotId?: string;
    candidateSnapshotId?: string;
    diffId?: string;
  };
  ipAddress?: string;
}) {
  const bearer = extractBearerToken(options.request);
  let actorUserId: string;
  let actorTokenId: string | null = null;
  let organizationId: string | null = null;

  if (bearer !== null) {
    const claims = await verifyWorkspaceApiToken(bearer, options.workspaceId, ["ci", "promote", "read"], options.ipAddress);
    if (!claims) throw new UnauthorizedError("A valid workspace CI token is required.");
    actorUserId = claims.userId;
    actorTokenId = claims.tokenId;
    organizationId = claims.organizationId;
    const workspace = await prisma.workspace.findFirst({
      where: {
        id: options.workspaceId,
        ...(organizationId ? { organizationId } : { userId: actorUserId }),
      },
      select: { id: true, organizationId: true },
    });
    if (!workspace) throw new NotFoundError("Workspace not found.");
    organizationId = workspace.organizationId;
  } else {
    const sessionUserId = await authenticatedUserId();
    if (!sessionUserId) throw new UnauthorizedError("Sign in or provide a workspace CI token.");
    const workspace = await requireWorkspaceAccess(options.workspaceId, sessionUserId, "maintainer");
    actorUserId = sessionUserId;
    organizationId = workspace.organizationId;
  }

  const run = await prisma.ciCheckRun.create({
    data: {
      workspaceId: options.workspaceId,
      organizationId,
      provider: options.input.provider,
      branch: options.input.branch ?? null,
      prNumber: options.input.prNumber ?? null,
      commitSha: options.input.commitSha ?? null,
      actor: options.input.actor ?? null,
      direction: options.input.direction,
      verdict: options.input.verdict,
      breakingCount: options.input.breakingCount,
      warningCount: options.input.warningCount,
      safeCount: options.input.safeCount,
      infoCount: options.input.infoCount,
      durationMs: options.input.durationMs ?? null,
      reportUrl: options.input.reportUrl ?? null,
      baselineSnapshotId: options.input.baselineSnapshotId ?? null,
      candidateSnapshotId: options.input.candidateSnapshotId ?? null,
      diffId: options.input.diffId ?? null,
    },
    select: {
      id: true,
      workspaceId: true,
      provider: true,
      branch: true,
      prNumber: true,
      commitSha: true,
      actor: true,
      direction: true,
      verdict: true,
      breakingCount: true,
      warningCount: true,
      safeCount: true,
      infoCount: true,
      durationMs: true,
      reportUrl: true,
      createdAt: true,
    },
  });

  await recordAuditLog({
    organizationId,
    workspaceId: options.workspaceId,
    actorUserId,
    actorTokenId,
    action: "ci_run.recorded",
    targetType: "ci_check_run",
    targetId: run.id,
    metadata: { verdict: run.verdict, breakingCount: run.breakingCount, prNumber: run.prNumber },
    ipAddress: options.ipAddress,
  });

  if (run.verdict === "fail" || run.breakingCount > 0) {
    await enqueueWorkspaceWebhooks({
      workspaceId: options.workspaceId,
      event: run.breakingCount > 0 ? "breaking-drift" : "ci-run-failed",
      payload: {
        ciRunId: run.id,
        verdict: run.verdict,
        branch: run.branch,
        prNumber: run.prNumber,
        commitSha: run.commitSha,
        breaking: run.breakingCount,
        warning: run.warningCount,
        safe: run.safeCount,
        info: run.infoCount,
        reportUrl: run.reportUrl,
      },
    });
  }

  return run;
}
