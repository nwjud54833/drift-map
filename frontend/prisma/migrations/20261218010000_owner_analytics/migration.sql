BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep historic registration times unknown. Only new rows receive a timestamp.
ALTER TABLE "User" ADD COLUMN "registeredAt" TIMESTAMPTZ(3);
ALTER TABLE "User" ALTER COLUMN "registeredAt" SET DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "User_registeredAt_idx" ON "User" ("registeredAt");
CREATE INDEX "SubscriptionHistory_createdAt_idx" ON "SubscriptionHistory" ("createdAt");
CREATE INDEX "UsageEvent_createdAt_idx" ON "UsageEvent" USING BRIN ("createdAt");

CREATE TABLE "Notification" (
  "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  key TEXT NOT NULL,
  kind TEXT NOT NULL,
  message VARCHAR(600) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMPTZ(3),
  PRIMARY KEY ("userId", key)
);
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification" ("userId","readAt","createdAt");
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification" ("userId","createdAt");
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "Notification" FROM PUBLIC;
DO $private$
DECLARE
  client name;
  target regclass := format('%I.%I', current_schema(), 'Notification')::regclass;
  privileges text := 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER';
BEGIN
  IF current_setting('server_version_num')::int >= 170000 THEN
    privileges := privileges || ',MAINTAIN';
  END IF;
  FOR client IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON TABLE %s FROM %I', target, client);
  END LOOP;
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid=target AND relrowsecurity
                 AND relowner=current_user::regrole AND NOT relforcerowsecurity)
     OR EXISTS (SELECT FROM pg_roles api JOIN pg_roles r ON pg_has_role(api.oid,r.oid,'MEMBER')
                WHERE api.rolname IN ('anon','authenticated','service_role')
                  AND (has_table_privilege(r.oid,target,privileges)
                       OR has_any_column_privilege(r.oid,target,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN
    RAISE EXCEPTION 'Unexpected notification access';
  END IF;
END
$private$;
COMMIT;
