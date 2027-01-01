import { execFile } from "node:child_process";
import { readFileSync, lstatSync } from "node:fs";
import { mysqlSnapshot } from "./mysql";
import { compareMongo, mongoSnapshot } from "./mongo";
import {
  connectors,
  parseSchema,
  compareSchemas,
  validateScope,
  apiSnapshot,
  compareApi,
} from "./catalog";

// Metadata only. No SQL, database URLs or hostnames are accepted from callers.
const query = `
WITH objects AS (
 SELECT c.oid,c.relname,c.relkind,c.relrowsecurity FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
 WHERE s.nspname=:'scope' AND c.relkind IN ('r','p','v','m') AND has_schema_privilege(s.oid,'USAGE')
), relations AS (
 SELECT json_build_object(
 'name',o.relname,'kind',CASE o.relkind WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized' ELSE 'table' END,
 'rls',o.relrowsecurity,
 'definition',CASE WHEN o.relkind IN ('m','v') THEN encode(sha256(convert_to(pg_get_viewdef(o.oid),'UTF8')),'hex') END,
 'columns',ARRAY(SELECT json_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'nullable',NOT a.attnotnull,
 'defaultHash',encode(sha256(convert_to(pg_get_expr(d.adbin,d.adrelid),'UTF8')),'hex'),
 'generated',a.attgenerated<>'' OR a.attidentity<>'') FROM pg_attribute a
 LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND a.attnum=d.adnum WHERE a.attrelid=o.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum),
 'constraints',ARRAY(SELECT json_build_object('kind',co.contype,'name',co.conname,'hash',encode(sha256(convert_to(pg_get_constraintdef(co.oid),'UTF8')),'hex')) FROM pg_constraint co WHERE co.conrelid=o.oid ORDER BY co.conname),
 'indexes',ARRAY(SELECT json_build_object('name',ic.relname,'hash',encode(sha256(convert_to(pg_get_indexdef(i.indexrelid),'UTF8')),'hex')) FROM pg_index i JOIN pg_class ic ON i.indexrelid=ic.oid WHERE i.indrelid=o.oid ORDER BY ic.relname),
 'dependsOn',ARRAY(SELECT json_build_object('relation',parent.relname,'column',attr.attname)
 FROM (SELECT confrelid id,unnest(confkey) col FROM pg_constraint WHERE conrelid=o.oid AND contype='f'
 UNION SELECT d.refobjid,d.refobjsubid FROM pg_rewrite w JOIN pg_depend d ON d.objid=w.oid AND d.classid='pg_rewrite'::regclass AND d.refclassid='pg_class'::regclass
 WHERE w.ev_class=o.oid AND d.refobjid<>o.oid) deps JOIN objects parent ON deps.id=parent.oid
 LEFT JOIN pg_attribute attr ON attr.attrelid=parent.oid AND attr.attnum=deps.col ORDER BY parent.relname,attr.attname)
 ) item FROM objects o
)
SELECT json_build_object('version',1,'layer','database','connector',:'provider','schema',:'scope','exposed',:'exposed'::boolean,'relations',ARRAY(SELECT item FROM relations))
WHERE EXISTS (SELECT FROM pg_namespace WHERE nspname=:'scope' AND has_schema_privilege(oid,'USAGE'))
AND (SELECT count(*) FROM objects)<=256;
`;
export async function snapshot(
  provider: string,
  schema: string,
  exposed: boolean,
  signal?: AbortSignal,
) {
  if (provider === "mysql" && !exposed) return mysqlSnapshot(schema, signal);
  if (
    !["postgres", "supabase"].includes(provider) ||
    (exposed && provider !== "supabase")
  )
    throw Error("invalid_provider");
  validateScope(schema);
  const {
    DRIFTMAP_LOCAL_DB: database,
    DRIFTMAP_LOCAL_ROLE: role,
    DRIFTMAP_LOCAL_PORT: port,
    DRIFTMAP_LOCAL_PASSWORD: password,
  } = process.env;
  if (
    !database ||
    !role ||
    !port ||
    ![database, role].every((v) => /^[a-zA-Z_][a-zA-Z_0-9]{0,62}$/.test(v)) ||
    !/^\d{1,5}$/.test(port) ||
    Number(port) < 1 ||
    Number(port) > 65535 ||
    !password
  )
    throw Error("local_config_required");
  const result = await new Promise<string>((ok, fail) => {
    const child = execFile(
      "psql",
      [
        "-X",
        "-w",
        "-qAt",
        "-h",
        "127.0.0.1",
        "-p",
        port,
        "-d",
        database,
        "-U",
        role,
        "-v",
        "ON_ERROR_STOP=1",
        "-v",
        "scope=" + schema,
        "-v",
        "provider=" + provider,
        "-v",
        "exposed=" + exposed,
      ],
      {
        env: {
          NODE_ENV: "production",
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          PGPASSWORD: password,
          PGCLIENTENCODING: "UTF8",
          PGCONNECT_TIMEOUT: "3",
          PGOPTIONS:
            "-c default_transaction_read_only=on -c search_path=pg_catalog -c statement_timeout=4000 -c lock_timeout=1000",
        },
        windowsHide: true,
        shell: false,
        signal,
        timeout: 6500,
        maxBuffer: 524288,
      },
      (err, stdout) =>
        err ? fail(Error("catalog_unavailable")) : ok(stdout.trim()),
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(query);
  });
  if (!result) throw Error("scope_unavailable");
  return parseSchema(result);
}
function input(file: string) {
  if (
    !file ||
    !/\.(json|ya?ml)$/i.test(file) ||
    /(^|[\\/])(?:\.env|\.ssh|\.aws|credentials\.|\.git[\\/])|^[\\/]{2}|:\/\//i.test(
      file,
    ) ||
    file.replace(/^[a-z]:[\\/]/i, "").includes(":")
  )
    throw Error("invalid_file");
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 524288) throw Error("invalid_size");
  return readFileSync(file, "utf8").replace(/^\uFEFF/, "");
}
export async function integration(args: string[]) {
  const [cmd, id, x, y, ...rest] = args;
  if (cmd === "setup" && args.length === 4)
    return (await import("./setup")).setupConnector(id, x, y);
  if (
    cmd === "snapshot" &&
    args.length === 3 &&
    (id === "mongodb" || id === "postgrest")
  ) {
    const { discoverMongo, discoverRest } = await import("./discovery");
    return id === "mongodb" ? discoverMongo(x) : discoverRest(x);
  }
  if (cmd === "list" && args.length === 1) return connectors();
  if (
    cmd === "mongo" &&
    (args.length === 3 || args.length === 4 || args.length === 5)
  ) {
    const mode = id as "schema" | "samples" | "validator";
    return args.length === 3
      ? mongoSnapshot(input(x), mode)
      : compareMongo(
          input(x),
          input(y),
          mode,
          rest[0] as "warning" | "breaking" | undefined,
        );
  }
  if (
    cmd === "snapshot" &&
    (args.length === 3 || (args.length === 4 && y === "--exposed"))
  )
    return snapshot(id, x, !!y);
  if (cmd === "schema" && args.length >= 3 && args.length <= 5)
    return compareSchemas(
      input(id),
      input(x),
      rest.length ? JSON.parse(input(rest[0])) : [],
      (y ?? "breaking") as "breaking" | "warning",
    );
  if (cmd === "api" && args.length === 4)
    return compareApi(id, input(x), input(y));
  if (cmd === "infer" && args.length === 3) return apiSnapshot(id, input(x));
  throw Error("invalid_command");
}
