import { execFile } from "node:child_process";
import { parseSchema, validateScope } from "./catalog";

// MySQL 8 catalog only. No user-supplied SQL or identifier interpolation.
const query = `
START TRANSACTION READ ONLY;
SELECT JSON_OBJECT('version',1,'layer','database','connector','mysql','schema',DATABASE(),
'exposed',CAST('false' AS JSON),'relations',COALESCE(JSON_ARRAYAGG(JSON_OBJECT(
'name',t.TABLE_NAME,'kind',IF(t.TABLE_TYPE='VIEW','view','table'),'rls',CAST('false' AS JSON),
'definition',(SELECT SHA2(NULLIF(v.VIEW_DEFINITION,''),256) FROM information_schema.VIEWS v WHERE v.TABLE_SCHEMA=DATABASE() AND v.TABLE_NAME=t.TABLE_NAME),
'columns',COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('name',c.COLUMN_NAME,'type',c.COLUMN_TYPE,
'nullable',CAST(IF(c.IS_NULLABLE='YES','true','false') AS JSON),'generated',CAST(IF(c.EXTRA LIKE '%auto_increment%' OR c.GENERATION_EXPRESSION<>'','true','false') AS JSON),
'defaultHash',SHA2(COALESCE(NULLIF(c.GENERATION_EXPRESSION,''),c.COLUMN_DEFAULT),256))) FROM information_schema.COLUMNS c WHERE c.TABLE_SCHEMA=DATABASE() AND c.TABLE_NAME=t.TABLE_NAME),JSON_ARRAY()),
'constraints',COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('name',k.CONSTRAINT_NAME,'kind',CASE k.CONSTRAINT_TYPE WHEN 'PRIMARY KEY' THEN 'p' WHEN 'FOREIGN KEY' THEN 'f' WHEN 'UNIQUE' THEN 'u' ELSE 'c' END,
'hash',SHA2(CONCAT_WS('|',k.CONSTRAINT_TYPE,k.ENFORCED,
(SELECT GROUP_CONCAT(CONCAT_WS(':',u.COLUMN_NAME,u.REFERENCED_TABLE_SCHEMA,u.REFERENCED_TABLE_NAME,u.REFERENCED_COLUMN_NAME) ORDER BY u.ORDINAL_POSITION) FROM information_schema.KEY_COLUMN_USAGE u WHERE u.CONSTRAINT_SCHEMA=DATABASE() AND u.TABLE_NAME=t.TABLE_NAME AND u.CONSTRAINT_NAME=k.CONSTRAINT_NAME),
(SELECT CONCAT_WS(':',r.DELETE_RULE,r.UPDATE_RULE) FROM information_schema.REFERENTIAL_CONSTRAINTS r WHERE r.CONSTRAINT_SCHEMA=DATABASE() AND r.TABLE_NAME=t.TABLE_NAME AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME),
(SELECT h.CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS h WHERE h.CONSTRAINT_SCHEMA=DATABASE() AND h.CONSTRAINT_NAME=k.CONSTRAINT_NAME)),256))) FROM information_schema.TABLE_CONSTRAINTS k WHERE k.TABLE_SCHEMA=DATABASE() AND k.TABLE_NAME=t.TABLE_NAME),JSON_ARRAY()),
'indexes',COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('name',i.INDEX_NAME,'hash',i.digest)) FROM
(SELECT TABLE_NAME,INDEX_NAME,SHA2(GROUP_CONCAT(CONCAT_WS(':',COLUMN_NAME,EXPRESSION,NON_UNIQUE,INDEX_TYPE,SUB_PART,COLLATION) ORDER BY SEQ_IN_INDEX),256) digest FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() GROUP BY TABLE_NAME,INDEX_NAME) i WHERE i.TABLE_NAME=t.TABLE_NAME),JSON_ARRAY()),
'dependsOn',COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('relation',d.REFERENCED_TABLE_NAME,'column',d.REFERENCED_COLUMN_NAME)) FROM information_schema.KEY_COLUMN_USAGE d WHERE d.TABLE_SCHEMA=DATABASE() AND d.TABLE_NAME=t.TABLE_NAME AND d.REFERENCED_TABLE_SCHEMA=DATABASE()),JSON_ARRAY())
)),JSON_ARRAY())) FROM information_schema.TABLES t WHERE t.TABLE_SCHEMA=DATABASE();
ROLLBACK;`;
export async function mysqlSnapshot(schema: string, signal?: AbortSignal) {
  const {
    DRIFTMAP_LOCAL_DB: db,
    DRIFTMAP_LOCAL_ROLE: user,
    DRIFTMAP_LOCAL_PORT: port,
    DRIFTMAP_LOCAL_PASSWORD: password,
  } = process.env;
  if (
    validateScope(schema) !== db ||
    /^(mysql|sys|performance_schema)$/i.test(schema) ||
    !user ||
    !port ||
    !password ||
    !/^[a-zA-Z_][a-zA-Z_0-9]{0,62}$/.test(user) ||
    !/^\d{1,5}$/.test(port) ||
    +port < 1 ||
    +port > 65535
  )
    throw Error("local_config_required");
  const data = await new Promise<string>((resolve, reject) => {
    const p = execFile(
      "mysql",
      [
        "--no-defaults",
        "--no-login-paths",
        "--protocol=TCP",
        "--host=127.0.0.1",
        "--port=" + port,
        "--user=" + user,
        "--database=" + schema,
        "--connect-timeout=3",
        "--local-infile=0",
        "--batch",
        "--raw",
        "--skip-column-names",
        "--init-command=SET SESSION group_concat_max_len=524288",
      ],
      {
        signal,
        timeout: 6500,
        maxBuffer: 524288,
        windowsHide: true,
        env: {
          NODE_ENV: "production",
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          MYSQL_PWD: password,
        },
      },
      (err, s) => (err ? reject(Error("catalog_unavailable")) : resolve(s)),
    );
    p.stdin?.on("error", () => {});
    p.stdin?.end(query);
  });
  return parseSchema(data);
}
