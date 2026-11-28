-- CreateEnum
CREATE TYPE "OrgRole" AS ENUM ('owner', 'admin', 'maintainer', 'viewer');

-- CreateEnum
CREATE TYPE "OrgPlan" AS ENUM ('free', 'pro', 'team', 'enterprise');

-- CreateEnum
CREATE TYPE "ApiTokenScope" AS ENUM ('read', 'promote', 'badge', 'review', 'ci');

-- CreateEnum
CREATE TYPE "CiProvider" AS ENUM ('github_actions', 'cli', 'api');

-- CreateEnum
CREATE TYPE "CiVerdict" AS ENUM ('pass', 'warn', 'fail', 'error');

-- CreateEnum
CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('pending', 'delivered', 'failed', 'dead');

-- CreateEnum
CREATE TYPE "SnapshotStorageProvider" AS ENUM ('postgres', 's3');

-- AlterTable Workspace
ALTER TABLE "Workspace"
ADD COLUMN "organizationId" UUID,
ADD COLUMN "defaultBranch" VARCHAR(120) NOT NULL DEFAULT 'main',
ADD COLUMN "retentionDays" INTEGER NOT NULL DEFAULT 90,
ADD COLUMN "archivedAt" TIMESTAMP(3);

-- AlterTable ContractSnapshot
ALTER TABLE "ContractSnapshot"
ADD COLUMN "contentSha256" VARCHAR(64),
ADD COLUMN "byteSize" INTEGER,
ADD COLUMN "storageProvider" "SnapshotStorageProvider" NOT NULL DEFAULT 'postgres',
ADD COLUMN "storageKey" TEXT;

-- CreateTable Organization
CREATE TABLE "Organization" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "plan" "OrgPlan" NOT NULL DEFAULT 'free',
    "isPersonal" BOOLEAN NOT NULL DEFAULT false,
    "stripeCustomerId" VARCHAR(128),
    "stripeSubscriptionId" VARCHAR(128),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable Membership
CREATE TABLE "Membership" (
    "organizationId" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "OrgRole" NOT NULL DEFAULT 'viewer',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("organizationId","userId")
);

-- CreateTable ApiToken
CREATE TABLE "ApiToken" (
    "id" UUID NOT NULL,
    "organizationId" UUID,
    "workspaceId" UUID,
    "createdByUserId" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "prefix" VARCHAR(24) NOT NULL,
    "tokenHash" VARCHAR(128) NOT NULL,
    "scopes" "ApiTokenScope"[],
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "lastUsedIp" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApiToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable RulePolicy
CREATE TABLE "RulePolicy" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "failOn" VARCHAR(16) NOT NULL DEFAULT 'breaking',
    "rules" JSONB NOT NULL,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RulePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable CiCheckRun
CREATE TABLE "CiCheckRun" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "organizationId" UUID,
    "baselineSnapshotId" UUID,
    "candidateSnapshotId" UUID,
    "diffId" UUID,
    "provider" "CiProvider" NOT NULL DEFAULT 'cli',
    "branch" VARCHAR(255),
    "prNumber" INTEGER,
    "commitSha" VARCHAR(64),
    "actor" VARCHAR(100),
    "direction" "ContractDirection" NOT NULL DEFAULT 'response',
    "verdict" "CiVerdict" NOT NULL,
    "breakingCount" INTEGER NOT NULL DEFAULT 0,
    "warningCount" INTEGER NOT NULL DEFAULT 0,
    "safeCount" INTEGER NOT NULL DEFAULT 0,
    "infoCount" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER,
    "reportUrl" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CiCheckRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable WebhookEndpoint
CREATE TABLE "WebhookEndpoint" (
    "id" UUID NOT NULL,
    "organizationId" UUID,
    "workspaceId" UUID,
    "createdByUserId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "description" VARCHAR(200) NOT NULL DEFAULT '',
    "signingSecret" VARCHAR(128) NOT NULL,
    "events" TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebhookEndpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable WebhookDelivery
CREATE TABLE "WebhookDelivery" (
    "id" UUID NOT NULL,
    "endpointId" UUID NOT NULL,
    "event" VARCHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "httpStatus" INTEGER,
    "lastError" VARCHAR(500),
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable AuditLog
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "organizationId" UUID,
    "workspaceId" UUID,
    "actorUserId" TEXT,
    "actorTokenId" UUID,
    "action" VARCHAR(80) NOT NULL,
    "targetType" VARCHAR(48) NOT NULL,
    "targetId" VARCHAR(128),
    "metadata" JSONB,
    "ipAddress" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable RateLimitBucket
CREATE TABLE "RateLimitBucket" (
    "key" VARCHAR(128) NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

-- CreateTable IdempotencyRecord
CREATE TABLE "IdempotencyRecord" (
    "id" UUID NOT NULL,
    "scope" VARCHAR(128) NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "responseBody" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");
CREATE UNIQUE INDEX "Organization_stripeCustomerId_key" ON "Organization"("stripeCustomerId");
CREATE UNIQUE INDEX "Organization_stripeSubscriptionId_key" ON "Organization"("stripeSubscriptionId");
CREATE INDEX "Organization_createdAt_idx" ON "Organization"("createdAt");

CREATE INDEX "Membership_userId_idx" ON "Membership"("userId");

CREATE INDEX "Workspace_organizationId_updatedAt_idx" ON "Workspace"("organizationId", "updatedAt");
CREATE INDEX "ContractSnapshot_workspaceId_contentSha256_idx" ON "ContractSnapshot"("workspaceId", "contentSha256");

CREATE UNIQUE INDEX "ApiToken_tokenHash_key" ON "ApiToken"("tokenHash");
CREATE INDEX "ApiToken_workspaceId_revokedAt_idx" ON "ApiToken"("workspaceId", "revokedAt");
CREATE INDEX "ApiToken_organizationId_revokedAt_idx" ON "ApiToken"("organizationId", "revokedAt");
CREATE INDEX "ApiToken_createdByUserId_idx" ON "ApiToken"("createdByUserId");
CREATE INDEX "ApiToken_expiresAt_idx" ON "ApiToken"("expiresAt");

CREATE UNIQUE INDEX "RulePolicy_workspaceId_key" ON "RulePolicy"("workspaceId");

CREATE INDEX "CiCheckRun_workspaceId_createdAt_idx" ON "CiCheckRun"("workspaceId", "createdAt");
CREATE INDEX "CiCheckRun_organizationId_createdAt_idx" ON "CiCheckRun"("organizationId", "createdAt");
CREATE INDEX "CiCheckRun_commitSha_idx" ON "CiCheckRun"("commitSha");

CREATE INDEX "WebhookEndpoint_workspaceId_enabled_idx" ON "WebhookEndpoint"("workspaceId", "enabled");
CREATE INDEX "WebhookEndpoint_organizationId_enabled_idx" ON "WebhookEndpoint"("organizationId", "enabled");

CREATE INDEX "WebhookDelivery_status_nextAttemptAt_idx" ON "WebhookDelivery"("status", "nextAttemptAt");
CREATE INDEX "WebhookDelivery_endpointId_createdAt_idx" ON "WebhookDelivery"("endpointId", "createdAt");

CREATE INDEX "AuditLog_organizationId_createdAt_idx" ON "AuditLog"("organizationId", "createdAt");
CREATE INDEX "AuditLog_workspaceId_createdAt_idx" ON "AuditLog"("workspaceId", "createdAt");
CREATE INDEX "AuditLog_actorUserId_createdAt_idx" ON "AuditLog"("actorUserId", "createdAt");

CREATE INDEX "RateLimitBucket_resetAt_idx" ON "RateLimitBucket"("resetAt");

CREATE UNIQUE INDEX "IdempotencyRecord_scope_idempotencyKey_key" ON "IdempotencyRecord"("scope", "idempotencyKey");
CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RulePolicy" ADD CONSTRAINT "RulePolicy_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CiCheckRun" ADD CONSTRAINT "CiCheckRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CiCheckRun" ADD CONSTRAINT "CiCheckRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CiCheckRun" ADD CONSTRAINT "CiCheckRun_baselineSnapshotId_fkey" FOREIGN KEY ("baselineSnapshotId") REFERENCES "ContractSnapshot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CiCheckRun" ADD CONSTRAINT "CiCheckRun_candidateSnapshotId_fkey" FOREIGN KEY ("candidateSnapshotId") REFERENCES "ContractSnapshot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CiCheckRun" ADD CONSTRAINT "CiCheckRun_diffId_fkey" FOREIGN KEY ("diffId") REFERENCES "ContractDiff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WebhookDelivery" ADD CONSTRAINT "WebhookDelivery_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "WebhookEndpoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorTokenId_fkey" FOREIGN KEY ("actorTokenId") REFERENCES "ApiToken"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Safe additive backfill: ensure every existing User gets a personal Organization + owner Membership
-- and link existing Workspaces that lack an organizationId.
INSERT INTO "Organization" ("id", "slug", "name", "plan", "isPersonal", "createdAt", "updatedAt")
SELECT
  (
    substr(md5('personal-org:' || u."id"), 1, 8) || '-' ||
    substr(md5('personal-org:' || u."id"), 9, 4) || '-' ||
    '4' || substr(md5('personal-org:' || u."id"), 14, 3) || '-' ||
    'a' || substr(md5('personal-org:' || u."id"), 18, 3) || '-' ||
    substr(md5('personal-org:' || u."id"), 21, 12)
  )::uuid,
  left('personal-' || regexp_replace(lower(u."id"), '[^a-z0-9_-]', '-', 'g'), 80),
  left(coalesce(nullif(trim(u."name"), ''), nullif(split_part(coalesce(u."email", ''), '@', 1), ''), 'Personal') || ' Workspace', 120),
  'free'::"OrgPlan",
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "User" u
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "Membership" ("organizationId", "userId", "role", "createdAt", "updatedAt")
SELECT o."id", u."id", 'owner'::"OrgRole", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "User" u
JOIN "Organization" o
  ON o."slug" = left('personal-' || regexp_replace(lower(u."id"), '[^a-z0-9_-]', '-', 'g'), 80)
ON CONFLICT ("organizationId", "userId") DO NOTHING;

UPDATE "Workspace" w
SET "organizationId" = o."id"
FROM "Organization" o
WHERE w."organizationId" IS NULL
  AND o."slug" = left('personal-' || regexp_replace(lower(w."userId"), '[^a-z0-9_-]', '-', 'g'), 80);
