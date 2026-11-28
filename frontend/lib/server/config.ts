import type { OrgPlan } from "@/generated/prisma/client";

export interface PlanEntitlements {
  maxWorkspaces: number;
  maxSnapshotsPerWorkspace: number;
  maxMembers: number;
  maxTokensPerWorkspace: number;
  maxWebhooksPerWorkspace: number;
  maxRetentionDays: number;
}

const PLAN_ENTITLEMENTS: Record<OrgPlan, PlanEntitlements> = {
  free: {
    maxWorkspaces: 10,
    maxSnapshotsPerWorkspace: 100,
    maxMembers: 2,
    maxTokensPerWorkspace: 10,
    maxWebhooksPerWorkspace: 2,
    maxRetentionDays: 90,
  },
  pro: {
    maxWorkspaces: 50,
    maxSnapshotsPerWorkspace: 500,
    maxMembers: 10,
    maxTokensPerWorkspace: 25,
    maxWebhooksPerWorkspace: 10,
    maxRetentionDays: 180,
  },
  team: {
    maxWorkspaces: 250,
    maxSnapshotsPerWorkspace: 2_500,
    maxMembers: 50,
    maxTokensPerWorkspace: 100,
    maxWebhooksPerWorkspace: 25,
    maxRetentionDays: 365,
  },
  enterprise: {
    maxWorkspaces: 10_000,
    maxSnapshotsPerWorkspace: 50_000,
    maxMembers: 1_000,
    maxTokensPerWorkspace: 500,
    maxWebhooksPerWorkspace: 100,
    maxRetentionDays: 3650,
  },
};

export function getPlanEntitlements(plan: OrgPlan = "free"): PlanEntitlements {
  return PLAN_ENTITLEMENTS[plan] ?? PLAN_ENTITLEMENTS.free;
}

export function getAppOrigin(fallback = "https://driftmap.in"): string {
  const candidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    try {
      const url = new URL(trimmed);
      if (url.protocol === "https:" || (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1"))) {
        return url.origin;
      }
    } catch {
      /* Ignore malformed environment URL and fall back safely. */
    }
  }
  return fallback;
}

export function getAllowedBaselineHosts(): Set<string> {
  const hosts = new Set<string>(["driftmap.in"]);
  const extra = process.env.DRIFTMAP_ALLOWED_HOSTS ?? "";
  for (const item of extra.split(",")) {
    const normalized = item.trim().toLowerCase();
    if (normalized) hosts.add(normalized);
  }
  return hosts;
}

export function getTokenPepper(): string {
  return process.env.DRIFTMAP_TOKEN_PEPPER?.trim() || process.env.AUTH_SECRET?.trim() || "";
}

export function getAdminEmails(): string[] {
  return (process.env.DRIFTMAP_ADMIN_EMAILS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isUpstashConfigured(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL?.trim() && process.env.UPSTASH_REDIS_REST_TOKEN?.trim());
}

export function getS3Config() {
  const endpoint = process.env.DRIFTMAP_S3_ENDPOINT?.trim();
  const bucket = process.env.DRIFTMAP_S3_BUCKET?.trim();
  const accessKeyId = process.env.DRIFTMAP_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.DRIFTMAP_S3_SECRET_ACCESS_KEY?.trim();
  const region = process.env.DRIFTMAP_S3_REGION?.trim() || "auto";
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return { endpoint: endpoint.replace(/\/$/, ""), bucket, accessKeyId, secretAccessKey, region };
}

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
}
