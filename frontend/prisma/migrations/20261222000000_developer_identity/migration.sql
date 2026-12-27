BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE "DeveloperSession" (
  "id" uuid PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "workspaceId" uuid REFERENCES "Workspace"("id") ON DELETE SET NULL,
  "clientKind" varchar(16) NOT NULL CHECK ("clientKind" IN ('cli', 'vscode')),
  "clientName" varchar(80) NOT NULL,
  "deviceLabel" varchar(80) NOT NULL,
  "platform" varchar(40),
  "scopes" text[] NOT NULL DEFAULT '{}',
  "familyId" uuid NOT NULL,
  "accessDigest" text NOT NULL UNIQUE,
  "accessExpiresAt" timestamptz(3) NOT NULL,
  "expiresAt" timestamptz(3) NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "lastUsedAt" timestamptz(3) NOT NULL DEFAULT now(),
  "revokedAt" timestamptz(3),
  "revocationReason" varchar(64),
  CHECK ("expiresAt" > "createdAt")
);
CREATE INDEX "DeveloperSession_userId_revokedAt_idx" ON "DeveloperSession"("userId", "revokedAt");
CREATE INDEX "DeveloperSession_familyId_idx" ON "DeveloperSession"("familyId");
CREATE INDEX "DeveloperSession_expiresAt_idx" ON "DeveloperSession"("expiresAt");

CREATE TABLE "DeveloperRefreshToken" (
  "digest" text PRIMARY KEY,
  "sessionId" uuid NOT NULL REFERENCES "DeveloperSession"("id") ON DELETE CASCADE,
  "familyId" uuid NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "usedAt" timestamptz(3),
  "expiresAt" timestamptz(3) NOT NULL,
  CHECK ("expiresAt" > "createdAt")
);
CREATE INDEX "DeveloperRefreshToken_sessionId_idx" ON "DeveloperRefreshToken"("sessionId");
CREATE INDEX "DeveloperRefreshToken_familyId_idx" ON "DeveloperRefreshToken"("familyId");

CREATE TABLE "DeveloperAuthorization" (
  "codeDigest" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "workspaceId" uuid REFERENCES "Workspace"("id") ON DELETE SET NULL,
  "clientKind" varchar(16) NOT NULL CHECK ("clientKind" IN ('cli', 'vscode')),
  "clientName" varchar(80) NOT NULL,
  "redirectUri" text NOT NULL,
  "codeChallenge" text NOT NULL,
  "codeChallengeMethod" varchar(8) NOT NULL CHECK ("codeChallengeMethod" = 'S256'),
  "state" varchar(256) NOT NULL,
  "scopes" text[] NOT NULL DEFAULT '{}',
  "deviceLabel" varchar(80),
  "platform" varchar(40),
  "expiresAt" timestamptz(3) NOT NULL,
  "consumedAt" timestamptz(3),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  CHECK ("expiresAt" > "createdAt")
);
CREATE INDEX "DeveloperAuthorization_userId_idx" ON "DeveloperAuthorization"("userId");
CREATE INDEX "DeveloperAuthorization_expiresAt_idx" ON "DeveloperAuthorization"("expiresAt");

CREATE TABLE "DeveloperDeviceCode" (
  "deviceCodeDigest" text PRIMARY KEY,
  "userCodeHash" text NOT NULL UNIQUE,
  "clientKind" varchar(16) NOT NULL CHECK ("clientKind" IN ('cli', 'vscode')),
  "clientName" varchar(80) NOT NULL,
  "scopes" text[] NOT NULL DEFAULT '{}',
  "deviceLabel" varchar(80),
  "platform" varchar(40),
  "status" varchar(16) NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'approved', 'denied', 'consumed')),
  "userId" text REFERENCES "User"("id") ON DELETE CASCADE,
  "workspaceId" uuid REFERENCES "Workspace"("id") ON DELETE SET NULL,
  "intervalSeconds" integer NOT NULL DEFAULT 5 CHECK ("intervalSeconds" >= 1),
  "lastPolledAt" timestamptz(3),
  "expiresAt" timestamptz(3) NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  CHECK ("expiresAt" > "createdAt")
);
CREATE INDEX "DeveloperDeviceCode_expiresAt_idx" ON "DeveloperDeviceCode"("expiresAt");

CREATE TABLE "PersonalAccessToken" (
  "id" uuid PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "workspaceId" uuid REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "name" varchar(80) NOT NULL,
  "tokenDigest" text NOT NULL UNIQUE,
  "tokenPrefix" varchar(20) NOT NULL,
  "scopes" text[] NOT NULL DEFAULT '{}',
  "expiresAt" timestamptz(3) NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "lastUsedAt" timestamptz(3),
  "revokedAt" timestamptz(3),
  "revocationReason" varchar(64),
  CHECK ("expiresAt" > "createdAt")
);
CREATE INDEX "PersonalAccessToken_userId_revokedAt_idx" ON "PersonalAccessToken"("userId", "revokedAt");
CREATE INDEX "PersonalAccessToken_workspaceId_idx" ON "PersonalAccessToken"("workspaceId");

CREATE TABLE "DeveloperSecurityEvent" (
  "id" uuid PRIMARY KEY,
  "userId" text REFERENCES "User"("id") ON DELETE SET NULL,
  "event" varchar(64) NOT NULL,
  "clientKind" varchar(24),
  "targetId" varchar(100),
  "scopes" text[] NOT NULL DEFAULT '{}',
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "DeveloperSecurityEvent_userId_createdAt_idx" ON "DeveloperSecurityEvent"("userId", "createdAt" DESC);
CREATE INDEX "DeveloperSecurityEvent_createdAt_idx" ON "DeveloperSecurityEvent"("createdAt");

DO $$
DECLARE t text; r text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'DeveloperSession',
    'DeveloperRefreshToken',
    'DeveloperAuthorization',
    'DeveloperDeviceCode',
    'PersonalAccessToken',
    'DeveloperSecurityEvent'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', t, r);
      END IF;
    END LOOP;
  END LOOP;
END $$;

COMMIT;
