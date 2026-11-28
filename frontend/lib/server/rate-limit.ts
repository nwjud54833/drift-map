import { createHash } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { isUpstashConfigured } from "./config";
import { RateLimitError } from "./errors";

const DEFAULT_WINDOW_SECONDS = 3600;
const MAX_LOCAL_BUCKETS = 10_000;
const localBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimitKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function consumeLocalRateLimit(key: string, limit: number, windowSeconds: number, now: number): { allowed: boolean; retryAfter: number } {
  const windowMs = windowSeconds * 1000;
  if (localBuckets.size >= MAX_LOCAL_BUCKETS) {
    for (const [bucketKey, bucket] of localBuckets) {
      if (bucket.resetAt <= now) localBuckets.delete(bucketKey);
    }
    while (localBuckets.size >= MAX_LOCAL_BUCKETS) {
      const oldest = localBuckets.keys().next().value as string | undefined;
      if (!oldest) break;
      localBuckets.delete(oldest);
    }
  }
  const current = localBuckets.get(key);
  if (!current || current.resetAt <= now) {
    localBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: windowSeconds };
  }
  if (current.count >= limit) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }
  current.count += 1;
  return { allowed: true, retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
}

async function consumeUpstashRateLimit(key: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean; retryAfter: number } | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  try {
    const namespaced = `driftmap:rl:${key}`;
    const response = await fetch(`${url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify([
        ["INCR", namespaced],
        ["EXPIRE", namespaced, windowSeconds, "NX"],
        ["TTL", namespaced],
      ]),
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as Array<{ result?: number }>;
    const count = Number(payload?.[0]?.result ?? 1);
    const ttl = Math.max(1, Number(payload?.[2]?.result ?? windowSeconds));
    return { allowed: count <= limit, retryAfter: ttl };
  } catch {
    return null;
  }
}

async function consumePostgresRateLimit(key: string, limit: number, windowSeconds: number, now: number): Promise<{ allowed: boolean; retryAfter: number } | null> {
  const db = prisma as unknown as {
    $queryRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Array<{ count: number; resetAt: Date }>>;
    rateLimitBucket?: unknown;
  };
  if (typeof db.$queryRaw !== "function" || !db.rateLimitBucket) return null;
  try {
    const nowDate = new Date(now);
    const resetDate = new Date(now + windowSeconds * 1000);
    const rows = await db.$queryRaw`
      INSERT INTO "RateLimitBucket" ("key", "count", "resetAt")
      VALUES (${key}, 1, ${resetDate})
      ON CONFLICT ("key") DO UPDATE
      SET
        "count" = CASE
          WHEN "RateLimitBucket"."resetAt" <= ${nowDate} THEN 1
          ELSE "RateLimitBucket"."count" + 1
        END,
        "resetAt" = CASE
          WHEN "RateLimitBucket"."resetAt" <= ${nowDate} THEN ${resetDate}
          ELSE "RateLimitBucket"."resetAt"
        END
      RETURNING "count", "resetAt"
    `;
    const row = rows[0];
    if (!row) return null;
    const retryAfter = Math.max(1, Math.ceil((new Date(row.resetAt).getTime() - now) / 1000));
    return { allowed: row.count <= limit, retryAfter };
  } catch {
    return null;
  }
}

export async function consumeRateLimit(options: {
  key: string;
  limit: number;
  windowSeconds?: number;
  now?: number;
}): Promise<{ allowed: boolean; retryAfter: number }> {
  const windowSeconds = options.windowSeconds ?? DEFAULT_WINDOW_SECONDS;
  const now = options.now ?? Date.now();
  const hashedKey = options.key.slice(0, 128);

  if (isUpstashConfigured()) {
    const redisResult = await consumeUpstashRateLimit(hashedKey, options.limit, windowSeconds);
    if (redisResult) return redisResult;
  }

  const pgResult = await consumePostgresRateLimit(hashedKey, options.limit, windowSeconds, now);
  if (pgResult) return pgResult;

  return consumeLocalRateLimit(hashedKey, options.limit, windowSeconds, now);
}

export async function enforceRateLimit(options: {
  key: string;
  limit: number;
  windowSeconds?: number;
  message?: string;
}): Promise<void> {
  const result = await consumeRateLimit(options);
  if (!result.allowed) {
    throw new RateLimitError(result.retryAfter, options.message);
  }
}

/** Synchronous compatibility helper preserved for existing callers and tests. */
export function consumeEarlyAccessLimit(key: string, limit: number, now = Date.now()): { allowed: boolean; retryAfter: number } {
  return consumeLocalRateLimit(key, limit, DEFAULT_WINDOW_SECONDS, now);
}
