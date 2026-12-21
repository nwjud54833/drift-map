import { readFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveTestDatabaseUrl } from "./safe-test-target.mjs";

// Run only in the disposable PostgreSQL 17 role rehearsal. Never accept a host
// override, remote database or schema name from the connection string.
const security = process.env.DRIFTMAP_TEST_SUPABASE_ACL === "1";
const roles = ["anon", "authenticated", "service_role", "dm_public_probe"] as const;
const tables = [
  "User",
  "Account",
  "Session",
  "VerificationToken",
  "UserProfile",
  "EarlyAccessRequest",
  "Workspace",
  "ContractSnapshot",
  "PayloadSample",
  "ContractDiff",
  "ContractChange",
  "_prisma_migrations",
  "Plan",
  "Subscription",
  "CustomerOverride",
  "SubscriptionHistory",
  "UsagePeriod",
  "UsageCounter",
  "UsageEvent",
  "RateBucket",
  "AccessGrant",
  "StorageEntry",
  "AdminRole",
  "AdminAudit",
  "BillingCustomer",
  "Checkout",
  "PaymentEvent",
  "Notification",
  "Monitor",
  "MonitorRun",
  "Incident",
  "AlertChannel",
  "AlertDelivery",
  "MonitorOverride",
  "ReviewMember", "ReviewInvite", "ReviewActivity",
  "MonitorSystemState", "AiPolicy", "AiRequest", "AiCredential",
  "DeveloperSession", "DeveloperRefreshToken", "DeveloperAuthorization",
  "DeveloperDeviceCode", "PersonalAccessToken", "DeveloperSecurityEvent",
];

describe.runIf(security)("private DriftMap schema", () => {
  let db: Client;
  beforeAll(async () => {
    const url = new URL(resolveTestDatabaseUrl());
    if (
      url.hostname !== "127.0.0.1" || url.pathname !== "/driftmap_test" ||
      url.username !== "dm_app_owner" || !url.port || url.search !== "?schema=driftmap_test"
    ) throw Error("Use only the disposable local ACL fixture.");
    db = new Client({
      host: "127.0.0.1", port: Number(url.port), user: "dm_app_owner",
      database: "driftmap_test", password: decodeURIComponent(url.password),
    });
    await db.connect();
    await db.query("SET search_path = driftmap_test");
    expect((await db.query("SELECT current_schema() s, current_user u, session_user a")).rows[0])
      .toEqual({ s: "driftmap_test", u: "dm_app_owner", a: "dm_app_owner" });
  });
  afterAll(async () => { await db?.end(); });

  async function rollback(fn: () => Promise<void>) {
    await db.query("BEGIN");
    try { await fn(); } finally { await db.query("ROLLBACK"); }
  }

  it("requires owner-only RLS and no residual ACLs on all private tables", async () => {
    const { rows } = await db.query(`
      SELECT c.relname, c.relrowsecurity, c.relowner=current_user::regrole AS owned,
        EXISTS (SELECT FROM aclexplode(c.relacl) a WHERE a.grantee=0) AS public_acl,
        EXISTS (SELECT FROM pg_policy p WHERE p.polrelid=c.oid) AS policy
      FROM pg_class c WHERE c.relnamespace='driftmap_test'::regnamespace AND c.relkind='r'`);
    expect(rows.map(r => r.relname).sort()).toEqual([...tables].sort());
    for (const row of rows) expect(row).toMatchObject({
      relrowsecurity: true, owned: true, public_acl: false, policy: false,
    });
  });

  it.each(roles)("denies %s table and column rights including inherited and maintenance privileges", async role => {
    const { rows } = await db.query(`
      SELECT c.relname FROM pg_class c WHERE c.relnamespace='driftmap_test'::regnamespace AND c.relkind='r'
      AND (has_table_privilege($1::name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege($1::name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))`, [role]);
    expect(rows).toEqual([]);
  });

  it.each(roles)("denies %s customer, session, quota, role and function access", async role => {
    await rollback(async () => {
      await db.query("SET LOCAL ROLE " + role);
      for (const statement of [
        ...tables.map(name => 'SELECT 1 FROM "' + name + '" LIMIT 1'),
        'UPDATE "Subscription" SET "planId"=\'team\'',
        'UPDATE "Plan" SET limits=\'{}\'',
        'INSERT INTO "AdminRole" ("userId",role) VALUES (\'fixture\',\'owner\')',
        'UPDATE "UsageCounter" SET used=0',
        'DELETE FROM "UsageEvent"',
        'TRUNCATE "AdminAudit"',
        "SELECT dm_row_bytes('{}'::jsonb)",
      ]) {
        await db.query("SAVEPOINT denied");
        await expect(db.query(statement)).rejects.toMatchObject({ code: "42501" });
        await db.query("ROLLBACK TO denied");
      }
      const { rows } = await db.query(`
        SELECT p.prosecdef, has_function_privilege(p.oid,'EXECUTE') allowed
        FROM pg_proc p WHERE p.pronamespace='driftmap_test'::regnamespace AND p.proname LIKE 'dm_%'`);
      expect(rows).toHaveLength(3);
      for (const row of rows) expect(row).toEqual({ prosecdef: false, allowed: false });
    });
  });

  it("does not publish views, alternate relations or executable routines to API roles", async () => {
    // Include future Prisma changes, even when a routine has a different name.
    const { rows } = await db.query(`
      SELECT c.relname FROM pg_class c CROSS JOIN pg_roles r
      WHERE r.rolname=ANY($1) AND c.relnamespace='driftmap_test'::regnamespace
        AND c.relkind IN ('v','m','f','p')
        AND (has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE')
          OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE'))
      UNION ALL
      SELECT p.proname FROM pg_proc p CROSS JOIN pg_roles r
      WHERE r.rolname=ANY($1) AND p.pronamespace='driftmap_test'::regnamespace
        AND has_function_privilege(r.oid,p.oid,'EXECUTE')`, [roles]);
    expect(rows).toEqual([]);
  });

  it("keeps future table and sequence defaults private for the migration identity", async () => {
    await rollback(async () => {
      await db.query("CREATE TABLE dm_acl_future (id bigserial)");
      for (const role of roles) {
        const { rows } = await db.query(`
          SELECT has_table_privilege($1::name,'dm_acl_future','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') t,
                 has_sequence_privilege($1::name,'dm_acl_future_id_seq','SELECT,UPDATE,USAGE') s`, [role]);
        expect(rows[0]).toEqual({ t: false, s: false });
      }
    });
  });

  it("refuses inherited MAINTAIN rights on the notification table", async () => {
    const script = readFileSync("prisma/migrations/20261218010000_owner_analytics/migration.sql", "utf8");
    const block = script.slice(script.indexOf("DO $private$"), script.lastIndexOf("COMMIT;"));
    await rollback(async () => {
      await db.query('GRANT MAINTAIN ON "Notification" TO dm_inherited');
      await expect(db.query(block)).rejects.toThrow("Unexpected notification access");
    });
  });

  it.each([
    ["GRANT SELECT ON \"User\" TO dm_inherited", "Unexpected inherited"],
    ["ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO PUBLIC", "Unsafe global"],
  ])("refuses an unsafe remaining grant (%s)", async (grant, reason) => {
    const script = readFileSync("prisma/migrations/20261215003000_private_application_tables/migration.sql", "utf8");
    const block = script.slice(script.indexOf("DO $private$"), script.lastIndexOf("COMMIT;"));
    await rollback(async () => {
      await db.query(grant);
      await expect(db.query(block)).rejects.toThrow(reason);
    });
  });
});
