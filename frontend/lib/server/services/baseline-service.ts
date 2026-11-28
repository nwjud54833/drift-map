import { Prisma } from "@/generated/prisma/client";
import { inferContract } from "@/lib/contract/infer";
import type { StoredContract } from "@/lib/contract/types";
import { prisma } from "@/lib/db/prisma";
import { parseImportArtifact } from "@/lib/workbench/import-artifact";
import { workspaceAccessWhere } from "../authz";
import { contractPathCount, encodeBaselinePromotionNotes } from "../baseline-audit";
import { BadRequestError, NotFoundError, PayloadTooLargeError, UnauthorizedError } from "../errors";
import { prepareSnapshotStorage, sha256Hex } from "../storage";
import { authenticatedUserId } from "../api";
import { recordAuditLog } from "./audit-service";
import { extractBearerToken, verifyWorkspaceApiToken } from "./token-service";
import { enqueueWorkspaceWebhooks } from "./webhook-service";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REVIEW_BYTES = 4 * 1024 * 1024;

export async function authorizeBaselineRead(request: Request, workspaceId: string, ipAddress?: string) {
  const bearer = extractBearerToken(request);
  if (bearer !== null) {
    const claims = await verifyWorkspaceApiToken(bearer, workspaceId, ["read", "ci"], ipAddress);
    if (!claims) throw new UnauthorizedError("A valid workspace baseline token is required.");
    return { userId: claims.userId, organizationId: claims.organizationId, tokenId: claims.tokenId, isTokenAuth: true };
  }

  const queryToken = new URL(request.url).searchParams.get("token");
  if (queryToken) {
    const claims = await verifyWorkspaceApiToken(queryToken, workspaceId, ["read", "ci"], ipAddress);
    if (!claims) throw new UnauthorizedError("A valid workspace baseline token is required.");
    return { userId: claims.userId, organizationId: claims.organizationId, tokenId: claims.tokenId, isTokenAuth: true };
  }

  const sessionUserId = await authenticatedUserId();
  if (!sessionUserId) throw new UnauthorizedError("Sign in is required.");
  return { userId: sessionUserId, organizationId: null as string | null, tokenId: null, isTokenAuth: false };
}

export async function getHostedBaselinePayload(request: Request, workspaceId: string, ipAddress?: string) {
  const actor = await authorizeBaselineRead(request, workspaceId, ipAddress);

  const workspace = await prisma.workspace.findFirst({
    where: {
      id: workspaceId,
      ...(actor.isTokenAuth
        ? (actor.organizationId ? { organizationId: actor.organizationId } : { userId: actor.userId })
        : workspaceAccessWhere(actor.userId, "viewer")),
    },
    select: {
      id: true,
      name: true,
      direction: true,
      baselineSnapshot: {
        select: {
          id: true,
          versionLabel: true,
          contract: true,
          contentSha256: true,
          samples: { select: { value: true }, orderBy: { capturedAt: "asc" } },
        },
      },
    },
  });

  if (!workspace?.baselineSnapshot) throw new NotFoundError("Workspace baseline not found.");

  const etag = `"${workspace.baselineSnapshot.id}:${workspace.baselineSnapshot.contentSha256 ?? sha256Hex(JSON.stringify(workspace.baselineSnapshot.contract)).slice(0, 16)}"`;
  const ifNoneMatch = request.headers.get("if-none-match")?.trim();
  if (ifNoneMatch && ifNoneMatch === etag) {
    return { notModified: true as const, etag };
  }

  const payload = {
    baseline: {
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      direction: workspace.direction,
      snapshotId: workspace.baselineSnapshot.id,
      versionLabel: workspace.baselineSnapshot.versionLabel,
      contract: workspace.baselineSnapshot.contract,
      samples: workspace.baselineSnapshot.samples.map((sample) => sample.value),
    },
  };

  if (Buffer.byteLength(JSON.stringify(payload), "utf8") > MAX_RESPONSE_BYTES) {
    throw new PayloadTooLargeError("Workspace baseline exceeds the 2 MiB fetch limit.");
  }

  return { notModified: false as const, etag, payload };
}

export async function promoteWorkspaceBaseline(options: {
  request: Request;
  workspaceId: string;
  input: { document: string; versionLabel?: string; commitSha?: string; actor?: string };
  ipAddress?: string;
}) {
  const bearer = extractBearerToken(options.request);
  if (!bearer) throw new UnauthorizedError("A workspace promotion token is required.");
  const claims = await verifyWorkspaceApiToken(bearer, options.workspaceId, ["promote"], options.ipAddress);
  if (!claims) throw new UnauthorizedError("A valid workspace promotion token is required.");

  const parsed = parseImportArtifact(options.input.document, { source: "workspace-import" });
  if (!parsed.ok) {
    throw new BadRequestError("Candidate document is not valid JSON payload data or an OpenAPI document.");
  }

  const contract: StoredContract = parsed.artifact.format === "openapi"
    ? parsed.artifact.contract
    : inferContract(parsed.artifact.samples);
  const payloadSamples = parsed.artifact.format === "samples" ? parsed.artifact.samples : [];
  const pathCount = contractPathCount(contract);
  const promotedAt = new Date();
  const promotionNotes = encodeBaselinePromotionNotes({
    promotedAt: promotedAt.toISOString(),
    pathCount,
    ...(options.input.commitSha ? { commitSha: options.input.commitSha } : {}),
    ...(options.input.actor ? { actor: options.input.actor } : {}),
  });

  const storage = await prepareSnapshotStorage({
    workspaceId: options.workspaceId,
    contract,
    samples: payloadSamples,
  });

  const snapshot = await prisma.$transaction(async (tx) => {
    const workspace = await tx.workspace.findFirst({
      where: {
        id: options.workspaceId,
        ...(claims.organizationId
          ? { organizationId: claims.organizationId }
          : { userId: claims.userId }),
      },
      select: {
        id: true,
        organizationId: true,
        baselineSnapshotId: true,
        baselineSnapshot: { select: { id: true, versionLabel: true, createdAt: true, contentSha256: true } },
      },
    });
    if (!workspace) return null;

    if (workspace.baselineSnapshot?.contentSha256 && workspace.baselineSnapshot.contentSha256 === storage.contentSha256) {
      return {
        deduplicated: true,
        organizationId: workspace.organizationId,
        snapshot: {
          id: workspace.baselineSnapshot.id,
          versionLabel: workspace.baselineSnapshot.versionLabel,
          createdAt: workspace.baselineSnapshot.createdAt,
        },
      };
    }

    const created = await tx.contractSnapshot.create({
      data: {
        workspaceId: options.workspaceId,
        versionLabel: options.input.versionLabel ?? `main ${new Date().toISOString().slice(0, 10)}`,
        notes: promotionNotes,
        sourceFileName: null,
        contract: contract as unknown as Prisma.InputJsonValue,
        contentSha256: storage.contentSha256,
        byteSize: storage.byteSize,
        storageProvider: storage.storageProvider,
        storageKey: storage.storageKey,
        samples: payloadSamples.length
          ? {
              create: payloadSamples.map((sample) => ({
                label: sample.label,
                source: "workspace_import" as const,
                capturedAt: new Date(sample.capturedAt),
                value: sample.value as unknown as Prisma.InputJsonValue,
              })),
            }
          : undefined,
      },
      select: { id: true, versionLabel: true, createdAt: true },
    });

    await tx.workspace.update({
      where: { id: options.workspaceId },
      data: { baselineSnapshotId: created.id },
    });

    const ciRunDelegate = (tx as unknown as { ciCheckRun?: { create?: (args: unknown) => Promise<unknown> } }).ciCheckRun;
    if (typeof ciRunDelegate?.create === "function") {
      await ciRunDelegate.create({
        data: {
          workspaceId: options.workspaceId,
          organizationId: workspace.organizationId ?? null,
          baselineSnapshotId: created.id,
          provider: "github_actions",
          commitSha: options.input.commitSha ?? null,
          actor: options.input.actor ?? null,
          verdict: "pass",
        },
      });
    }

    return { deduplicated: false, organizationId: workspace.organizationId, snapshot: created };
  });

  if (!snapshot) throw new NotFoundError("Workspace not found.");

  await recordAuditLog({
    organizationId: snapshot.organizationId,
    workspaceId: options.workspaceId,
    actorUserId: claims.userId,
    actorTokenId: claims.tokenId,
    action: "baseline.promoted",
    targetType: "contract_snapshot",
    targetId: snapshot.snapshot.id,
    metadata: {
      deduplicated: snapshot.deduplicated,
      commitSha: options.input.commitSha ?? null,
      actor: options.input.actor ?? null,
      pathCount,
    },
    ipAddress: options.ipAddress,
  });

  await enqueueWorkspaceWebhooks({
    workspaceId: options.workspaceId,
    event: "baseline-promoted",
    payload: {
      snapshotId: snapshot.snapshot.id,
      versionLabel: snapshot.snapshot.versionLabel,
      pathCount,
      commitSha: options.input.commitSha ?? null,
      actor: options.input.actor ?? null,
    },
  });

  return {
    status: "promoted" as const,
    deduplicated: snapshot.deduplicated,
    snapshot: snapshot.snapshot,
  };
}

export async function getWorkspaceBadgeData(request: Request, workspaceId: string, ipAddress?: string) {
  const bearer = extractBearerToken(request);
  const rawToken = bearer ?? new URL(request.url).searchParams.get("token");
  if (!rawToken) return { authorized: false as const };

  const claims = await verifyWorkspaceApiToken(rawToken, workspaceId, ["badge", "read"], ipAddress);
  if (!claims) return { authorized: false as const };

  const workspace = await prisma.workspace.findFirst({
    where: {
      id: workspaceId,
      ...(claims.organizationId ? { organizationId: claims.organizationId } : { userId: claims.userId }),
    },
    select: { id: true, baselineSnapshot: { select: { id: true, contract: true } } },
  });
  if (!workspace?.baselineSnapshot) throw new NotFoundError("Workspace baseline not found.");

  const pathCount = contractPathCount(workspace.baselineSnapshot.contract);
  const etag = `"badge:${workspace.baselineSnapshot.id}:${pathCount}"`;
  const ifNoneMatch = request.headers.get("if-none-match")?.trim();
  if (ifNoneMatch && ifNoneMatch === etag) {
    return { authorized: true as const, notModified: true as const, etag, pathCount };
  }

  return { authorized: true as const, notModified: false as const, etag, pathCount };
}

export async function getWorkspaceReviewPayload(request: Request, workspaceId: string, ipAddress?: string) {
  const bearer = extractBearerToken(request);
  const claims = bearer ? await verifyWorkspaceApiToken(bearer, workspaceId, ["review"], ipAddress) : null;
  if (!claims?.baselineSnapshotId || !claims.candidateSnapshotId) {
    throw new UnauthorizedError("A valid read-only review token is required.");
  }

  const workspace = await prisma.workspace.findFirst({
    where: { id: workspaceId, ...workspaceAccessWhere(claims.userId, "viewer") },
    select: {
      id: true,
      name: true,
      direction: true,
      snapshots: {
        where: { id: { in: [claims.baselineSnapshotId, claims.candidateSnapshotId] } },
        select: { id: true, versionLabel: true, contract: true, samples: { select: { value: true }, orderBy: { capturedAt: "asc" } } },
      },
    },
  });

  const baselineSnapshot = workspace?.snapshots.find((snapshot) => snapshot.id === claims.baselineSnapshotId);
  const candidateSnapshot = workspace?.snapshots.find((snapshot) => snapshot.id === claims.candidateSnapshotId);
  if (!workspace || !baselineSnapshot || !candidateSnapshot) {
    throw new NotFoundError("Workspace review snapshots were not found.");
  }

  const asDocument = (snapshot: typeof baselineSnapshot) => {
    if (snapshot.contract && typeof snapshot.contract === "object" && "kind" in snapshot.contract && snapshot.contract.kind === "openapi") {
      return snapshot.contract.document;
    }
    const samples = snapshot.samples.map((sample) => sample.value);
    return samples.length === 1 ? samples[0] : samples;
  };

  const review = {
    version: 1,
    workspace: { id: workspace.id, name: workspace.name, direction: workspace.direction },
    baseline: { id: baselineSnapshot.id, versionLabel: baselineSnapshot.versionLabel, document: asDocument(baselineSnapshot) },
    candidate: { id: candidateSnapshot.id, versionLabel: candidateSnapshot.versionLabel, document: asDocument(candidateSnapshot) },
  };
  if (Buffer.byteLength(JSON.stringify(review), "utf8") > MAX_REVIEW_BYTES) {
    throw new PayloadTooLargeError("Workspace review exceeds the 4 MiB preview limit.");
  }
  return review;
}
