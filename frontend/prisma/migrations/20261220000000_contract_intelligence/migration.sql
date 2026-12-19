BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "AiPolicy" (
  id text PRIMARY KEY, settings jsonb NOT NULL DEFAULT '{}', "updatedAt" timestamptz NOT NULL DEFAULT now()
);
INSERT INTO "AiPolicy"(id) VALUES ('global');
CREATE TABLE "AiCredential" (
  id text PRIMARY KEY, "userId" text REFERENCES "User"(id) ON DELETE CASCADE,
  provider text NOT NULL, envelope text NOT NULL, enabled boolean NOT NULL DEFAULT true,
  "testedAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "AiCredential_userId_idx" ON "AiCredential"("userId");
CREATE TABLE "AiRequest" (
  id text PRIMARY KEY, "userId" text REFERENCES "User"(id) ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "finishedAt" timestamptz,
  provider text NOT NULL, model text NOT NULL, tier text NOT NULL, capability text NOT NULL,
  byok boolean NOT NULL, state text NOT NULL DEFAULT 'reserved',
  "reservedMicros" bigint, "costMicros" bigint, "inputTokens" integer, "outputTokens" integer, "cachedTokens" integer,
  "durationMs" integer, "firstMs" integer, "consentHash" text NOT NULL,
  CHECK ("reservedMicros" >= 0 AND "costMicros" >= 0)
);
CREATE INDEX "AiRequest_createdAt_idx" ON "AiRequest" ("createdAt");
CREATE INDEX "AiRequest_userId_createdAt_idx" ON "AiRequest" ("userId","createdAt");
CREATE INDEX "AiRequest_state_createdAt_idx" ON "AiRequest" (state,"createdAt");
DO $$
DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['AiPolicy','AiCredential','AiRequest'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC',t);
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
 IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON TABLE %I FROM %I',t,r); END IF;
 END LOOP;
 END LOOP;
END $$;
COMMIT;
