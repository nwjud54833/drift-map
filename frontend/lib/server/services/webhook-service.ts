import { createHmac, randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { dispatchPinnedWebhookJson, validateWebhookUrlSyntax } from "@/lib/webhook";
import { requireWorkspaceAccess } from "../authz";
import { getPlanEntitlements } from "../config";
import { BadRequestError, ForbiddenError, NotFoundError } from "../errors";
import { recordAuditLog } from "./audit-service";

const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000];

function signWebhookBody(secret: string, timestampSeconds: number, body: string): string {
  const digest = createHmac("sha256", secret).update(`${timestampSeconds}.${body}`).digest("hex");
  return `t=${timestampSeconds},v1=${digest}`;
}

export async function listWorkspaceWebhooks(userId: string, workspaceId: string) {
  await requireWorkspaceAccess(workspaceId, userId, "viewer");
  return prisma.webhookEndpoint.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      url: true,
      description: true,
      events: true,
      enabled: true,
      createdAt: true,
      updatedAt: true,
      deliveries: {
        take: 10,
        orderBy: { createdAt: "desc" },
        select: { id: true, event: true, status: true, attempts: true, httpStatus: true, lastError: true, deliveredAt: true, createdAt: true },
      },
    },
  });
}

export async function createWorkspaceWebhook(
  userId: string,
  workspaceId: string,
  input: { url: string; description: string; events: string[]; enabled: boolean },
  ipAddress?: string,
) {
  const workspace = await requireWorkspaceAccess(workspaceId, userId, "admin");
  const validated = validateWebhookUrlSyntax(input.url);
  if (!validated) {
    throw new BadRequestError("Webhook URL must be a public HTTPS endpoint (private/local hosts are blocked).");
  }

  if (workspace.organizationId) {
    const org = await prisma.organization.findUnique({ where: { id: workspace.organizationId }, select: { plan: true } });
    const limits = getPlanEntitlements(org?.plan ?? "free");
    const count = await prisma.webhookEndpoint.count({ where: { workspaceId } });
    if (count >= limits.maxWebhooksPerWorkspace) {
      throw new ForbiddenError(`Your plan allows up to ${limits.maxWebhooksPerWorkspace} webhook endpoints per workspace.`);
    }
  }

  const signingSecret = `whsec_${randomBytes(24).toString("base64url")}`;
  const created = await prisma.webhookEndpoint.create({
    data: {
      organizationId: workspace.organizationId ?? null,
      workspaceId,
      createdByUserId: userId,
      url: validated.toString(),
      description: input.description,
      signingSecret,
      events: input.events,
      enabled: input.enabled,
    },
    select: {
      id: true,
      url: true,
      description: true,
      events: true,
      enabled: true,
      createdAt: true,
    },
  });

  await recordAuditLog({
    organizationId: workspace.organizationId,
    workspaceId,
    actorUserId: userId,
    action: "webhook.created",
    targetType: "webhook_endpoint",
    targetId: created.id,
    metadata: { events: created.events },
    ipAddress,
  });

  return { ...created, signingSecret };
}

export async function deleteWorkspaceWebhook(userId: string, workspaceId: string, webhookId: string, ipAddress?: string) {
  const workspace = await requireWorkspaceAccess(workspaceId, userId, "admin");
  const deleted = await prisma.webhookEndpoint.deleteMany({
    where: { id: webhookId, workspaceId },
  });
  if (deleted.count !== 1) throw new NotFoundError("Webhook endpoint not found.");

  await recordAuditLog({
    organizationId: workspace.organizationId,
    workspaceId,
    actorUserId: userId,
    action: "webhook.deleted",
    targetType: "webhook_endpoint",
    targetId: webhookId,
    ipAddress,
  });
}

async function attemptDelivery(delivery: {
  id: string;
  event: string;
  payload: unknown;
  attempts: number;
  endpoint: { url: string; signingSecret: string };
}) {
  const timestamp = Math.floor(Date.now() / 1000);
  const body = JSON.stringify(delivery.payload);
  const signature = signWebhookBody(delivery.endpoint.signingSecret, timestamp, body);
  const result = await dispatchPinnedWebhookJson(delivery.endpoint.url, body, {
    "x-driftmap-event": delivery.event,
    "x-driftmap-delivery": delivery.id,
    "x-driftmap-signature": signature,
  });

  const nextAttempts = delivery.attempts + 1;
  if (result.ok) {
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "delivered",
        attempts: nextAttempts,
        httpStatus: result.statusCode,
        lastError: null,
        deliveredAt: new Date(),
      },
    });
    return "delivered" as const;
  }

  const exhausted = nextAttempts >= RETRY_DELAYS_MS.length;
  const delayMs = RETRY_DELAYS_MS[Math.min(nextAttempts - 1, RETRY_DELAYS_MS.length - 1)];
  await prisma.webhookDelivery.update({
    where: { id: delivery.id },
    data: {
      status: exhausted ? "dead" : "failed",
      attempts: nextAttempts,
      httpStatus: result.statusCode ?? null,
      lastError: result.error.slice(0, 500),
      nextAttemptAt: new Date(Date.now() + delayMs),
    },
  });
  return exhausted ? ("dead" as const) : ("failed" as const);
}

export async function enqueueWorkspaceWebhooks(options: {
  workspaceId: string;
  event: string;
  payload: Record<string, unknown>;
}) {
  const endpointDelegate = (prisma as unknown as {
    webhookEndpoint?: { findMany?: (args: unknown) => Promise<Array<{ id: string; url: string; signingSecret: string }>> };
    webhookDelivery?: { create?: (args: unknown) => Promise<{ id: string }> };
  });
  if (typeof endpointDelegate?.webhookEndpoint?.findMany !== "function" || typeof endpointDelegate?.webhookDelivery?.create !== "function") {
    return;
  }

  try {
    const endpoints = await endpointDelegate.webhookEndpoint.findMany({
      where: {
        workspaceId: options.workspaceId,
        enabled: true,
        events: { has: options.event },
      },
      select: { id: true, url: true, signingSecret: true },
    });
    if (!endpoints.length) return;

    const fullPayload = {
      event: options.event,
      workspaceId: options.workspaceId,
      emittedAt: new Date().toISOString(),
      data: options.payload,
    };

    for (const endpoint of endpoints) {
      const created = await endpointDelegate.webhookDelivery.create({
        data: {
          endpointId: endpoint.id,
          event: options.event,
          payload: fullPayload as Prisma.InputJsonValue,
          status: "pending",
        },
        select: { id: true },
      });
      await attemptDelivery({
        id: created.id,
        event: options.event,
        payload: fullPayload,
        attempts: 0,
        endpoint,
      }).catch(() => undefined);
    }
  } catch {
    /* Best-effort enqueue; never fail the primary API transaction. */
  }
}

export async function processPendingWebhookDeliveries(limit = 50) {
  const due = await prisma.webhookDelivery.findMany({
    where: {
      status: { in: ["pending", "failed"] },
      nextAttemptAt: { lte: new Date() },
      endpoint: { enabled: true },
    },
    take: Math.min(limit, 100),
    orderBy: { nextAttemptAt: "asc" },
    select: {
      id: true,
      event: true,
      payload: true,
      attempts: true,
      endpoint: { select: { url: true, signingSecret: true } },
    },
  });

  let delivered = 0;
  let failed = 0;
  let dead = 0;
  for (const delivery of due) {
    const outcome = await attemptDelivery(delivery);
    if (outcome === "delivered") delivered += 1;
    else if (outcome === "dead") dead += 1;
    else failed += 1;
  }

  return { processed: due.length, delivered, failed, dead };
}
