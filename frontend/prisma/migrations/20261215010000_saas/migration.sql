BEGIN;
SET LOCAL lock_timeout = '5s';
-- CreateEnum
CREATE TYPE "SubscriptionState" AS ENUM ('active', 'trialing', 'past_due', 'canceled', 'expired', 'suspended');

-- CreateEnum
CREATE TYPE "BillingCycle" AS ENUM ('monthly', 'annual');

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('owner', 'billing', 'analyst');

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "durationDays" INTEGER CHECK ("durationDays" BETWEEN 1 AND 3650),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR' CHECK ("currency" ~ '^[A-Z]{3}$'),
    "monthlyPaise" INTEGER NOT NULL,
    "annualPaise" INTEGER NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "selfServe" BOOLEAN NOT NULL DEFAULT false,
    "limits" JSONB NOT NULL,
    "features" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "userId" TEXT NOT NULL,
    "planId" TEXT NOT NULL DEFAULT 'free',
    "status" "SubscriptionState" NOT NULL DEFAULT 'active',
    "cycle" "BillingCycle" NOT NULL DEFAULT 'monthly',
    "complimentary" BOOLEAN NOT NULL DEFAULT false,
    "suspended" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMPTZ(3),
    "graceUntil" TIMESTAMPTZ(3),
    "cancelAtEnd" BOOLEAN NOT NULL DEFAULT false,
    "providerRef" TEXT,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "CustomerOverride" (
    "userId" TEXT NOT NULL,
    "limits" JSONB NOT NULL,
    "features" JSONB NOT NULL,
    "expiresAt" TIMESTAMPTZ(3),

    CONSTRAINT "CustomerOverride_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "SubscriptionHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsagePeriod" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "start" TIMESTAMPTZ(3) NOT NULL,
    "end" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "UsagePeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageCounter" (
    "periodId" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "used" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "UsageCounter_pkey" PRIMARY KEY ("periodId","resource")
);

-- CreateTable
CREATE TABLE "UsageEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "resource" TEXT,
    "quantity" BIGINT NOT NULL DEFAULT 1,
    "requestHash" TEXT,
    "reference" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateBucket" (
    "key" TEXT NOT NULL,
    "hits" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RateBucket_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "AccessGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "binding" TEXT NOT NULL,
    "issuedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "AccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorageEntry" (
    "workspaceId" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "bytes" BIGINT NOT NULL,

    CONSTRAINT "StorageEntry_pkey" PRIMARY KEY ("source","ref")
);

-- CreateTable
CREATE TABLE "AdminRole" (
    "userId" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL,

    CONSTRAINT "AdminRole_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AdminAudit" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingCustomer" (
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,

    CONSTRAINT "BillingCustomer_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Checkout" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "cycle" "BillingCycle" NOT NULL,
    "paise" INTEGER NOT NULL,
    "sessionRef" TEXT,
    "subscriptionRef" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Checkout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "invoice" TEXT,
    "amountPaise" BIGINT,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_providerRef_key" ON "Subscription"("providerRef");

-- CreateIndex
CREATE INDEX "Subscription_planId_status_idx" ON "Subscription"("planId", "status");

-- CreateIndex
CREATE INDEX "SubscriptionHistory_userId_createdAt_idx" ON "SubscriptionHistory"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "UsagePeriod_userId_start_key" ON "UsagePeriod"("userId", "start");

-- CreateIndex
CREATE INDEX "UsageEvent_userId_createdAt_idx" ON "UsageEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "UsageEvent_outcome_createdAt_idx" ON "UsageEvent"("outcome", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "UsageEvent_userId_operation_requestHash_key" ON "UsageEvent"("userId", "operation", "requestHash");

-- CreateIndex
CREATE INDEX "RateBucket_expiresAt_idx" ON "RateBucket"("expiresAt");

-- CreateIndex
CREATE INDEX "AccessGrant_userId_kind_expiresAt_idx" ON "AccessGrant"("userId", "kind", "expiresAt");

-- CreateIndex
CREATE INDEX "AccessGrant_workspaceId_binding_idx" ON "AccessGrant"("workspaceId", "binding");

-- CreateIndex
CREATE INDEX "StorageEntry_workspaceId_idx" ON "StorageEntry"("workspaceId");

-- CreateIndex
CREATE INDEX "AdminAudit_actorId_createdAt_idx" ON "AdminAudit"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "AdminAudit_target_createdAt_idx" ON "AdminAudit"("target", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BillingCustomer_externalId_key" ON "BillingCustomer"("externalId");

-- CreateIndex
CREATE UNIQUE INDEX "Checkout_sessionRef_key" ON "Checkout"("sessionRef");

-- CreateIndex
CREATE UNIQUE INDEX "Checkout_subscriptionRef_key" ON "Checkout"("subscriptionRef");

-- CreateIndex
CREATE INDEX "Checkout_userId_createdAt_idx" ON "Checkout"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentEvent_userId_occurredAt_idx" ON "PaymentEvent"("userId", "occurredAt");

-- CreateIndex
CREATE INDEX "PaymentEvent_eventType_occurredAt_idx" ON "PaymentEvent"("eventType", "occurredAt");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerOverride" ADD CONSTRAINT "CustomerOverride_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionHistory" ADD CONSTRAINT "SubscriptionHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsagePeriod" ADD CONSTRAINT "UsagePeriod_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageCounter" ADD CONSTRAINT "UsageCounter_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "UsagePeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageEvent" ADD CONSTRAINT "UsageEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessGrant" ADD CONSTRAINT "AccessGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessGrant" ADD CONSTRAINT "AccessGrant_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorageEntry" ADD CONSTRAINT "StorageEntry_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminRole" ADD CONSTRAINT "AdminRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminAudit" ADD CONSTRAINT "AdminAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingCustomer" ADD CONSTRAINT "BillingCustomer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checkout" ADD CONSTRAINT "Checkout_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checkout" ADD CONSTRAINT "Checkout_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "Plan" ADD CONSTRAINT valid_prices CHECK ("monthlyPaise" >= 0 AND "annualPaise" >= 0);
ALTER TABLE "UsageCounter" ADD CONSTRAINT valid_quantity CHECK ("used" BETWEEN 0 AND 9007199254740991);
ALTER TABLE "UsagePeriod" ADD CONSTRAINT valid_period CHECK ("end" > "start");
ALTER TABLE "StorageEntry" ADD CONSTRAINT valid_bytes CHECK ("bytes" >= 0);
-- Deny access through Supabase's browser-facing Data API. Prisma runs as the table owner.
CREATE INDEX "UsageEvent_userId_resource_outcome_createdAt_idx" ON "UsageEvent"("userId","resource","outcome","createdAt");
ALTER TABLE "Plan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Subscription" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomerOverride" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SubscriptionHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UsagePeriod" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UsageCounter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UsageEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RateBucket" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccessGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StorageEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdminRole" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdminAudit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BillingCustomer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Checkout" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentEvent" ENABLE ROW LEVEL SECURITY;

INSERT INTO "Plan" (id,name,"monthlyPaise","annualPaise","selfServe",limits,features) VALUES
('free','Free',0,0,false,'{"daily":"unlimited","apiRequests":"unlimited","documentBytes":"unlimited","comparisons":100,"workspaces":3,"snapshots":10,"tokens":1,"ci":50,"reviews":3,"bytes":50000000,"rpm":30,"burst":12}','{"cloud":true,"ci":true,"reviews":true,"promotion":true}'),
('pro','Pro',49900,598800,true,'{"daily":"unlimited","apiRequests":"unlimited","documentBytes":"unlimited","comparisons":10000,"workspaces":50,"snapshots":500,"tokens":10,"ci":5000,"reviews":100,"bytes":2000000000,"rpm":120,"burst":35}','{"cloud":true,"ci":true,"reviews":true,"promotion":true}'),
('team','Team',149900,1798800,true,'{"daily":"unlimited","apiRequests":"unlimited","documentBytes":"unlimited","comparisons":50000,"workspaces":200,"snapshots":2000,"tokens":50,"ci":25000,"reviews":500,"bytes":10000000000,"rpm":600,"burst":100}','{"cloud":true,"ci":true,"reviews":true,"promotion":true}');

-- Unpriced manual offer. Start with Team's configured allocation until the
-- owner edits Enterprise. Zero on a non-Free public offer means quote only.
INSERT INTO "Plan" (id,name,"monthlyPaise","annualPaise","selfServe",limits,features)
SELECT 'enterprise','Enterprise',0,0,true,limits,features FROM "Plan" WHERE id='team';

LOCK TABLE "User","Workspace","ContractSnapshot","ContractDiff","PayloadSample","ContractChange" IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO "Subscription" ("userId") SELECT id FROM "User";
CREATE FUNCTION dm_new_customer() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  INSERT INTO "Subscription" ("userId") VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER dm_new_customer AFTER INSERT ON "User" FOR EACH ROW EXECUTE FUNCTION dm_new_customer();

-- Logical storage: persisted row JSON bytes, excluding clock-dependent timestamps.
CREATE FUNCTION dm_track_storage() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  owner_workspace uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "StorageEntry" WHERE source=TG_TABLE_NAME AND ref=OLD.id::text;
    RETURN OLD;
  END IF;
  IF TG_TABLE_NAME = 'Workspace' THEN
    owner_workspace := NEW.id;
  ELSIF TG_TABLE_NAME = 'PayloadSample' THEN
    SELECT "workspaceId" INTO STRICT owner_workspace FROM "ContractSnapshot" WHERE id=NEW."snapshotId";
  ELSIF TG_TABLE_NAME = 'ContractChange' THEN
    SELECT "workspaceId" INTO STRICT owner_workspace FROM "ContractDiff" WHERE id=NEW."diffId";
  ELSE
    owner_workspace := NEW."workspaceId";
  END IF;
  INSERT INTO "StorageEntry" ("workspaceId",source,ref,bytes)
    VALUES (owner_workspace,TG_TABLE_NAME,NEW.id::text,dm_row_bytes(to_jsonb(NEW)))
    ON CONFLICT (source,ref) DO UPDATE SET bytes=excluded.bytes,"workspaceId"=excluded."workspaceId";
  RETURN NEW;
END $$;

CREATE FUNCTION dm_row_bytes(doc jsonb) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
  SELECT octet_length((doc - ARRAY['createdAt','updatedAt','capturedAt','generatedAt'])::text)::bigint
$$;

CREATE TRIGGER dm_storage AFTER INSERT OR UPDATE OR DELETE ON "Workspace" FOR EACH ROW EXECUTE FUNCTION dm_track_storage();
INSERT INTO "StorageEntry" ("workspaceId",source,ref,bytes)
SELECT r.id,'Workspace',r.id::text,dm_row_bytes(to_jsonb(r)) FROM "Workspace" r;
CREATE TRIGGER dm_storage AFTER INSERT OR UPDATE OR DELETE ON "ContractSnapshot" FOR EACH ROW EXECUTE FUNCTION dm_track_storage();
INSERT INTO "StorageEntry" ("workspaceId",source,ref,bytes)
SELECT r."workspaceId",'ContractSnapshot',r.id::text,dm_row_bytes(to_jsonb(r)) FROM "ContractSnapshot" r;
CREATE TRIGGER dm_storage AFTER INSERT OR UPDATE OR DELETE ON "ContractDiff" FOR EACH ROW EXECUTE FUNCTION dm_track_storage();
INSERT INTO "StorageEntry" ("workspaceId",source,ref,bytes)
SELECT r."workspaceId",'ContractDiff',r.id::text,dm_row_bytes(to_jsonb(r)) FROM "ContractDiff" r;
CREATE TRIGGER dm_storage AFTER INSERT OR UPDATE OR DELETE ON "PayloadSample" FOR EACH ROW EXECUTE FUNCTION dm_track_storage();
INSERT INTO "StorageEntry" ("workspaceId",source,ref,bytes)
SELECT parent."workspaceId",'PayloadSample',r.id::text,dm_row_bytes(to_jsonb(r)) FROM "PayloadSample" r JOIN "ContractSnapshot" parent ON r."snapshotId"=parent.id;
CREATE TRIGGER dm_storage AFTER INSERT OR UPDATE OR DELETE ON "ContractChange" FOR EACH ROW EXECUTE FUNCTION dm_track_storage();
INSERT INTO "StorageEntry" ("workspaceId",source,ref,bytes)
SELECT parent."workspaceId",'ContractChange',r.id::text,dm_row_bytes(to_jsonb(r)) FROM "ContractChange" r JOIN "ContractDiff" parent ON r."diffId"=parent.id;
-- Apply ACLs in the same transaction as creation. No service key or
-- browser role participates in PrismaPg operations. Trigger functions run as invoker.
DO $private$
DECLARE
    app_schema text := current_schema();
    api_roles text := 'PUBLIC';
    obj text;
    target regclass;
    privileges text := 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER';
BEGIN
    IF current_setting('server_version_num')::int >= 170000 THEN
        privileges := privileges || ',MAINTAIN';
    END IF;
    FOR obj IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
        api_roles := api_roles || ', ' || quote_ident(obj);
    END LOOP;
    FOREACH obj IN ARRAY ARRAY[
        'Plan','Subscription','CustomerOverride','SubscriptionHistory','UsagePeriod','UsageCounter',
        'UsageEvent','RateBucket','AccessGrant','StorageEntry','AdminRole','AdminAudit',
        'BillingCustomer','Checkout','PaymentEvent'
    ] LOOP
        target := format('%I.%I',app_schema,obj)::regclass;
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE %I.%I FROM %s',app_schema,obj,api_roles);
        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=target AND relrowsecurity
                       AND relowner=current_user::regrole)
           OR EXISTS (
               SELECT 1 FROM pg_roles api JOIN pg_roles r ON pg_has_role(api.oid,r.oid,'MEMBER')
               WHERE api.rolname IN ('anon','authenticated','service_role')
                 AND (has_table_privilege(r.oid,target,privileges)
                      OR has_any_column_privilege(r.oid,target,'SELECT,INSERT,UPDATE,REFERENCES'))
           ) THEN
            RAISE EXCEPTION 'Unexpected commercial table permissions on %', obj;
        END IF;
    END LOOP;
    FOREACH obj IN ARRAY ARRAY['dm_new_customer()', 'dm_track_storage()', 'dm_row_bytes(jsonb)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %I.%s FROM %s',app_schema,obj,api_roles);
        IF EXISTS (
            SELECT 1 FROM pg_roles api JOIN pg_roles r ON pg_has_role(api.oid,r.oid,'MEMBER')
            WHERE api.rolname IN ('anon','authenticated','service_role')
              AND has_function_privilege(r.oid,format('%I.%s',app_schema,obj),'EXECUTE')
        ) THEN
            RAISE EXCEPTION 'Unexpected commercial function permissions on %', obj;
        END IF;
    END LOOP;
END
$private$;
COMMIT;
