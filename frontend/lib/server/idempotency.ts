import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, ConflictError } from "./errors";

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;
const DEFAULT_TTL_SECONDS = 24 * 60 * 60;

export function hashRequestPayload(value: unknown): string {
  const serialized = typeof value === "string" ? value : JSON.stringify(value ?? null);
  return createHash("sha256").update(serialized).digest("hex");
}

export function extractIdempotencyKey(request: Request): string | null {
  const raw = request.headers.get("idempotency-key")?.trim();
  if (!raw) return null;
  if (!IDEMPOTENCY_KEY_PATTERN.test(raw)) {
    throw new BadRequestError("Idempotency-Key must be 8-128 alphanumeric, '.', '_', ':', or '-' characters.");
  }
  return raw;
}

interface IdempotencyDelegate {
  findUnique?: (args: unknown) => Promise<{ requestHash: string; statusCode: number; responseBody: unknown; expiresAt: Date } | null>;
  upsert?: (args: unknown) => Promise<unknown>;
}

export async function executeWithIdempotency<TBody>(options: {
  request: Request;
  scope: string;
  payload: unknown;
  ttlSeconds?: number;
  execute: () => Promise<{ status: number; body: TBody }>;
}): Promise<NextResponse> {
  const idempotencyKey = extractIdempotencyKey(options.request);
  const delegate = (prisma as unknown as { idempotencyRecord?: IdempotencyDelegate }).idempotencyRecord;
  if (!idempotencyKey || !delegate?.findUnique || !delegate?.upsert) {
    const result = await options.execute();
    return NextResponse.json(result.body, { status: result.status });
  }

  const requestHash = hashRequestPayload(options.payload);
  const now = new Date();
  const existing = await delegate.findUnique({
    where: { scope_idempotencyKey: { scope: options.scope, idempotencyKey } },
  });
  if (existing && existing.expiresAt > now) {
    if (existing.requestHash !== requestHash) {
      throw new ConflictError("Idempotency-Key was reused with a different request payload.", "idempotency_mismatch");
    }
    return NextResponse.json(existing.responseBody, {
      status: existing.statusCode,
      headers: { "Idempotency-Replayed": "true" },
    });
  }

  const result = await options.execute();
  const expiresAt = new Date(now.getTime() + (options.ttlSeconds ?? DEFAULT_TTL_SECONDS) * 1000);
  try {
    await delegate.upsert({
      where: { scope_idempotencyKey: { scope: options.scope, idempotencyKey } },
      create: {
        scope: options.scope,
        idempotencyKey,
        requestHash,
        statusCode: result.status,
        responseBody: result.body as never,
        expiresAt,
      },
      update: {
        requestHash,
        statusCode: result.status,
        responseBody: result.body as never,
        expiresAt,
      },
    });
  } catch {
    /* Best-effort cache write; never fail a completed mutation if replay recording collides. */
  }

  return NextResponse.json(result.body, { status: result.status });
}
