-- DriftMap Phase 6: Automated API Monitoring & Alerts (additive migration).
-- Leaves Plan.limits / Plan.features JSON completely untouched for rollback safety.

CREATE TYPE "MonitorStatus" AS ENUM ('healthy', 'degraded', 'failing', 'paused');
CREATE TYPE "MonitorRunOutcome" AS ENUM ('ok', 'not_modified', 'unchanged', 'drift', 'http_error', 'latency_alert', 'timeout', 'ssrf_blocked', 'parse_error', 'stale', 'error');
CREATE TYPE "IncidentKind" AS ENUM ('breaking_drift', 'downtime', 'latency', 'unexpected_status');
CREATE TYPE "IncidentState" AS ENUM ('open', 'acknowledged', 'resolved');
CREATE TYPE "AlertChannelKind" AS ENUM ('slack', 'discord', 'webhook');
CREATE TYPE "DeliveryState" AS ENUM ('pending', 'sent', 'failed', 'suppressed');

CREATE TABLE "Monitor" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "targetUrl" VARCHAR(2048) NOT NULL,
    "healthUrl" VARCHAR(2048),
    "direction" "ContractDirection" NOT NULL DEFAULT 'response',
    "intervalMinutes" INTEGER NOT NULL DEFAULT 60,
    "timeoutMs" INTEGER NOT NULL DEFAULT 8000,
    "expectedStatus" INTEGER[] DEFAULT ARRAY[200]::INTEGER[],
    "latencyThresholdMs" INTEGER NOT NULL DEFAULT 3000,
    "cooldownMinutes" INTEGER NOT NULL DEFAULT 30,
    "failureThreshold" INTEGER NOT NULL DEFAULT 2,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "status" "MonitorStatus" NOT NULL DEFAULT 'healthy',
    "encryptedAuthHeader" TEXT,
    "authHeaderHint" VARCHAR(48),
    "etag" VARCHAR(256),
    "lastModified" VARCHAR(128),
    "lastContractHash" VARCHAR(64),
    "lastBaselineSnapshotId" UUID,
    "lastBreakingCount" INTEGER NOT NULL DEFAULT 0,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "lastStatusCode" INTEGER,
    "lastLatencyMs" INTEGER,
    "lastErrorCode" VARCHAR(48),
    "lastRunAt" TIMESTAMPTZ(3),
    "nextRunAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseOwner" VARCHAR(64),
    "leaseUntil" TIMESTAMPTZ(3),
    "leaseVersion" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Monitor_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Monitor_intervalMinutes_check" CHECK ("intervalMinutes" >= 15 AND "intervalMinutes" <= 1440),
    CONSTRAINT "Monitor_timeoutMs_check" CHECK ("timeoutMs" >= 1000 AND "timeoutMs" <= 10000),
    CONSTRAINT "Monitor_latencyThresholdMs_check" CHECK ("latencyThresholdMs" >= 100 AND "latencyThresholdMs" <= 30000),
    CONSTRAINT "Monitor_failureThreshold_check" CHECK ("failureThreshold" >= 1 AND "failureThreshold" <= 10),
    CONSTRAINT "Monitor_cooldownMinutes_check" CHECK ("cooldownMinutes" >= 5 AND "cooldownMinutes" <= 1440)
);

CREATE TABLE "MonitorRun" (
    "id" UUID NOT NULL,
    "monitorId" UUID NOT NULL,
    "slotAt" TIMESTAMPTZ(3) NOT NULL,
    "leaseVersion" BIGINT NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "outcome" "MonitorRunOutcome" NOT NULL,
    "httpStatus" INTEGER,
    "latencyMs" INTEGER,
    "responseBytes" INTEGER,
    "contractHash" VARCHAR(64),
    "breaking" INTEGER NOT NULL DEFAULT 0,
    "warning" INTEGER NOT NULL DEFAULT 0,
    "safe" INTEGER NOT NULL DEFAULT 0,
    "info" INTEGER NOT NULL DEFAULT 0,
    "diffId" UUID,
    "errorCode" VARCHAR(48),
    "manual" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "MonitorRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Incident" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "monitorId" UUID NOT NULL,
    "kind" "IncidentKind" NOT NULL,
    "severity" "ChangeSeverity" NOT NULL,
    "state" "IncidentState" NOT NULL DEFAULT 'open',
    "fingerprint" VARCHAR(128) NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAlertedAt" TIMESTAMPTZ(3),
    "acknowledgedAt" TIMESTAMPTZ(3),
    "acknowledgedBy" TEXT,
    "resolvedAt" TIMESTAMPTZ(3),
    CONSTRAINT "Incident_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AlertChannel" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "AlertChannelKind" NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "encryptedUrl" TEXT NOT NULL,
    "urlHint" VARCHAR(64) NOT NULL,
    "encryptedSecret" TEXT,
    "events" TEXT[] DEFAULT ARRAY['breaking_drift', 'downtime', 'recovery']::TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AlertChannel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AlertDelivery" (
    "id" UUID NOT NULL,
    "idempotencyKey" VARCHAR(200) NOT NULL,
    "incidentId" UUID,
    "channelId" UUID NOT NULL,
    "event" VARCHAR(48) NOT NULL,
    "state" "DeliveryState" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "httpStatus" INTEGER,
    "latencyMs" INTEGER,
    "errorCode" VARCHAR(48),
    "payload" JSONB,
    "nextRetryAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AlertDelivery_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MonitorOverride" (
    "userId" TEXT NOT NULL,
    "maxMonitors" INTEGER,
    "minIntervalMinutes" INTEGER,
    "monthlyChecks" INTEGER,
    "maxChannels" INTEGER,
    "retentionDays" INTEGER,
    "expiresAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MonitorOverride_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "MonitorOverride_maxMonitors_check" CHECK ("maxMonitors" IS NULL OR ("maxMonitors" >= 0 AND "maxMonitors" <= 10000)),
    CONSTRAINT "MonitorOverride_minIntervalMinutes_check" CHECK ("minIntervalMinutes" IS NULL OR ("minIntervalMinutes" >= 15 AND "minIntervalMinutes" <= 1440)),
    CONSTRAINT "MonitorOverride_monthlyChecks_check" CHECK ("monthlyChecks" IS NULL OR ("monthlyChecks" >= 0 AND "monthlyChecks" <= 10000000)),
    CONSTRAINT "MonitorOverride_maxChannels_check" CHECK ("maxChannels" IS NULL OR ("maxChannels" >= 0 AND "maxChannels" <= 1000)),
    CONSTRAINT "MonitorOverride_retentionDays_check" CHECK ("retentionDays" IS NULL OR ("retentionDays" >= 1 AND "retentionDays" <= 365))
);

CREATE TABLE "MonitorSystemState" (
    "id" VARCHAR(32) NOT NULL DEFAULT 'default',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "reason" VARCHAR(240),
    "updatedBy" TEXT,
    "lastTickAt" TIMESTAMPTZ(3),
    "lastTickClaimed" INTEGER NOT NULL DEFAULT 0,
    "lastTickProcessed" INTEGER NOT NULL DEFAULT 0,
    "lastTickDurationMs" INTEGER NOT NULL DEFAULT 0,
    "lastDueCount" INTEGER NOT NULL DEFAULT 0,
    "lastOldestDueSec" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MonitorSystemState_pkey" PRIMARY KEY ("id")
);

INSERT INTO "MonitorSystemState" ("id", "paused", "reason")
VALUES ('default', false, NULL)
ON CONFLICT ("id") DO NOTHING;

CREATE INDEX "Monitor_enabled_nextRunAt_idx" ON "Monitor"("enabled", "nextRunAt");
CREATE INDEX "Monitor_userId_createdAt_idx" ON "Monitor"("userId", "createdAt");
CREATE INDEX "Monitor_workspaceId_idx" ON "Monitor"("workspaceId");

CREATE UNIQUE INDEX "MonitorRun_monitorId_slotAt_key" ON "MonitorRun"("monitorId", "slotAt");
CREATE INDEX "MonitorRun_monitorId_startedAt_idx" ON "MonitorRun"("monitorId", "startedAt" DESC);
CREATE INDEX "MonitorRun_startedAt_idx" ON "MonitorRun" USING BRIN ("startedAt");

CREATE INDEX "Incident_monitorId_state_fingerprint_idx" ON "Incident"("monitorId", "state", "fingerprint");
CREATE INDEX "Incident_userId_state_openedAt_idx" ON "Incident"("userId", "state", "openedAt" DESC);
CREATE INDEX "Incident_state_resolvedAt_idx" ON "Incident"("state", "resolvedAt");

CREATE INDEX "AlertChannel_userId_enabled_idx" ON "AlertChannel"("userId", "enabled");

CREATE UNIQUE INDEX "AlertDelivery_idempotencyKey_key" ON "AlertDelivery"("idempotencyKey");
CREATE INDEX "AlertDelivery_state_nextRetryAt_idx" ON "AlertDelivery"("state", "nextRetryAt");
CREATE INDEX "AlertDelivery_channelId_createdAt_idx" ON "AlertDelivery"("channelId", "createdAt" DESC);
CREATE INDEX "AlertDelivery_createdAt_idx" ON "AlertDelivery" USING BRIN ("createdAt");

ALTER TABLE "Monitor" ADD CONSTRAINT "Monitor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Monitor" ADD CONSTRAINT "Monitor_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MonitorRun" ADD CONSTRAINT "MonitorRun_monitorId_fkey" FOREIGN KEY ("monitorId") REFERENCES "Monitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_monitorId_fkey" FOREIGN KEY ("monitorId") REFERENCES "Monitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AlertChannel" ADD CONSTRAINT "AlertChannel_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AlertDelivery" ADD CONSTRAINT "AlertDelivery_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AlertDelivery" ADD CONSTRAINT "AlertDelivery_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "AlertChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MonitorOverride" ADD CONSTRAINT "MonitorOverride_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Keep all Phase 6 tables private to Prisma's server role (matching 20261215003000_private_application_tables).
DO $$
DECLARE
  tbl text;
  r text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'Monitor',
    'MonitorRun',
    'Incident',
    'AlertChannel',
    'AlertDelivery',
    'MonitorOverride',
    'MonitorSystemState'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC', tbl);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', tbl, r);
      END IF;
    END LOOP;
  END LOOP;
END $$;
