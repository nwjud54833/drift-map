BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "ReviewMember" (
 "workspaceId" uuid NOT NULL REFERENCES "Workspace"(id) ON DELETE CASCADE,
 "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
 role text NOT NULL CHECK (role IN ('viewer','editor','admin')),
 PRIMARY KEY ("workspaceId","userId")
);
CREATE INDEX "ReviewMember_userId_idx" ON "ReviewMember" ("userId");
CREATE TABLE "ReviewInvite" (
 digest text PRIMARY KEY,
 "workspaceId" uuid NOT NULL REFERENCES "Workspace"(id) ON DELETE CASCADE,
 "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
 "issuerId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
 role text NOT NULL CHECK (role IN ('viewer','editor','admin','owner')),
 "expiresAt" timestamptz(3) NOT NULL
);
CREATE INDEX "ReviewInvite_workspaceId_idx" ON "ReviewInvite" ("workspaceId");
CREATE TABLE "ReviewActivity" (
 id uuid PRIMARY KEY,
 "workspaceId" uuid NOT NULL REFERENCES "Workspace"(id) ON DELETE CASCADE,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
 "actorId" text NOT NULL,
 action text NOT NULL,
 subject text, pointer text, body text,
 baseline uuid, candidate uuid
);
CREATE INDEX "ReviewActivity_workspaceId_createdAt_idx" ON "ReviewActivity" ("workspaceId","createdAt");
DO $$
DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['ReviewMember','ReviewInvite','ReviewActivity'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC',t);
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
 IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON TABLE %I FROM %I',t,r); END IF;
 END LOOP;
 END LOOP;
END $$;
COMMIT;
