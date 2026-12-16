import { PrismaClient } from "../generated/prisma/client";
import { createPostgresAdapter } from "../lib/db/postgres-adapter";

// Run separately in the trusted runtime and migration contexts. Never load
// local env files, print DSNs or send identity data through a public endpoint.
async function check() {
  const mode = process.argv[2];
  if (mode !== "runtime" && mode !== "migration") throw Error();
  const direct = mode === "migration" && process.env.DATABASE_URL_UNPOOLED?.trim();
  const connection = direct || process.env.DATABASE_URL?.trim();
  if (!connection) throw Error();
  const url = new URL(connection);
  if (mode === "migration") url.hostname = url.hostname.replace("-pooler.", ".");
  const schema = url.searchParams.get("schema") || "public";
  const db = new PrismaClient({ adapter: createPostgresAdapter(url.toString()) });
  try {
    const [result] = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return tx.$queryRaw<Record<string, unknown>[]>`
        SELECT current_user::text AS effective_role, session_user::text AS login_role,
          current_setting('transaction_read_only') AS read_only,
          current_setting('server_version_num') AS pg_version,
          r.rolsuper AS superuser, r.rolbypassrls AS bypass_rls,
          has_schema_privilege(r.oid,n.oid,'USAGE') AS schema_usage,
          has_schema_privilege(r.oid,n.oid,'CREATE') AS schema_create,
          ARRAY(SELECT parent.rolname::text FROM pg_roles parent
                WHERE parent.oid <> r.oid AND pg_has_role(r.oid,parent.oid,'USAGE')
                ORDER BY parent.rolname) AS inherited,
          count(*)::int AS tables,
          count(*) FILTER (WHERE c.relowner=r.oid)::int AS owned,
          count(*) FILTER (WHERE c.relrowsecurity)::int AS rls_enabled,
          count(*) FILTER (WHERE row_security_active(c.oid))::int AS subject_to_rls,
          count(*) FILTER (WHERE has_table_privilege(r.oid,c.oid,'SELECT')
                AND has_table_privilege(r.oid,c.oid,'INSERT')
                AND has_table_privilege(r.oid,c.oid,'UPDATE')
                AND has_table_privilege(r.oid,c.oid,'DELETE'))::int AS tables_with_crud,
          count(*) FILTER (WHERE has_table_privilege(r.oid,c.oid,'TRIGGER')
                AND has_table_privilege(r.oid,c.oid,'REFERENCES'))::int AS trigger_and_references
        FROM pg_roles r JOIN pg_namespace n ON n.nspname=${schema}
        JOIN pg_class c ON c.relnamespace=n.oid AND c.relkind='r'
        WHERE r.rolname=current_user
        GROUP BY r.oid,n.oid,r.rolsuper,r.rolbypassrls`;
    });
    if (!result || result.read_only !== "on") throw Error();
    console.log(JSON.stringify({ mode, source: direct ? "DATABASE_URL_UNPOOLED" : "DATABASE_URL", ...result }));
  } finally {
    await db.$disconnect();
  }
}

check().catch(() => {
  console.error("Database identity could not be verified. Check the selected context and secure configuration.");
  process.exitCode = 1;
});
