import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { logger } from "../logger";

export interface RecordAuditInput {
  organizationId?: string | null;
  workspaceId?: string | null;
  actorUserId?: string | null;
  actorTokenId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

export async function recordAuditLog(input: RecordAuditInput): Promise<void> {
  const delegate = (prisma as unknown as { auditLog?: { create?: (args: unknown) => Promise<unknown> } }).auditLog;
  if (typeof delegate?.create !== "function") return;
  try {
    await delegate.create({
      data: {
        organizationId: input.organizationId ?? null,
        workspaceId: input.workspaceId ?? null,
        actorUserId: input.actorUserId ?? null,
        actorTokenId: input.actorTokenId ?? null,
        action: input.action.slice(0, 80),
        targetType: input.targetType.slice(0, 48),
        targetId: input.targetId?.slice(0, 128) ?? null,
        metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        ipAddress: input.ipAddress?.slice(0, 64) ?? null,
      },
    });
  } catch (error) {
    logger.warn("audit_log.write_failed", { action: input.action, error });
  }
}
