import { execFile } from "node:child_process";
import { validateScope, apiSnapshot } from "./catalog";
import { mongoSnapshot } from "./mongo";

function port() {
  const raw = process.env.DRIFTMAP_LOCAL_PORT ?? "";
  if (!/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > 65535)
    throw Error("local_config_required");
  return raw;
}

// Fixed program, no interpolated user input. DB role only needs listCollections.
const inspectValidator = `
const env=process.env;
const client = new Mongo("mongodb://127.0.0.1:"+env.PORT+"/?directConnection=true&serverSelectionTimeoutMS=3000&connectTimeoutMS=3000");
const database=client.getDB(env.DATABASE);
database.auth(env.ROLE,env.PASSWORD);
const response=database.runCommand({listCollections:1,filter:{name:env.COLLECTION,type:"collection"},nameOnly:false,maxTimeMS:3000});
const rows=response.cursor.firstBatch;
if(rows.length!==1 || rows[0].name!==env.COLLECTION)throw Error("missing");
const opts=rows[0].options;
if((opts.validationLevel??"strict")!=="strict" || (opts.validationAction??"error")!=="error" || !opts.validator)throw Error("unsupported");
print(JSON.stringify(opts.validator));`;

export async function discoverMongo(collection: string, signal?: AbortSignal) {
  const {
    DRIFTMAP_LOCAL_DB: db,
    DRIFTMAP_LOCAL_ROLE: role,
    DRIFTMAP_LOCAL_PASSWORD: password,
  } = process.env;
  validateScope(collection);
  if (
    !db ||
    !role ||
    !password ||
    !/^[a-zA-Z_][a-zA-Z_0-9]{0,62}$/.test(role) ||
    /^(admin|config|local)$/i.test(db)
  )
    throw Error("local_config_required");
  validateScope(db);
  const env = {
    NODE_ENV: "production" as const,
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    MONGOSH_DISABLE_TELEMETRY: "1",
    DO_NOT_TRACK: "1",
    PORT: port(),
    DATABASE: db,
    ROLE: role,
    PASSWORD: password,
    COLLECTION: collection,
  };
  const data = await new Promise<string>((ok, fail) =>
    execFile(
      "mongosh",
      ["--quiet", "--norc", "--nodb", "--eval", inspectValidator],
      { env, signal, windowsHide: true, timeout: 12000, maxBuffer: 262144 },
      (e, s) => (e ? fail(Error("catalog_unavailable")) : ok(s.trim())),
    ),
  );
  const validator = JSON.parse(data);
  mongoSnapshot(data, "validator");
  // Only export the structural subset. Omit free-form annotations.
  function strip(v: Record<string, unknown>): Record<string, unknown> {
    const { properties, items, required, type, bsonType } = v;
    return {
      type,
      bsonType,
      required,
      items: items ? strip(items as Record<string, unknown>) : undefined,
      properties: properties
        ? Object.fromEntries(
            Object.entries(properties).map(([k, s]) => [k, strip(s)]),
          )
        : undefined,
    };
  }
  return { $jsonSchema: strip(validator.$jsonSchema) };
}

export async function discoverRest(schema: string, signal?: AbortSignal) {
  validateScope(schema);
  const response = await fetch("http://127.0.0.1:" + port() + "/", {
    headers: { Accept: "application/openapi+json", "Accept-Profile": schema },
    redirect: "error",
    signal: AbortSignal.any([
      AbortSignal.timeout(5000),
      ...(signal ? [signal] : []),
    ]),
  });
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get("content-type")?.includes("application/openapi+json")
  ) {
    await response.body?.cancel();
    throw Error("catalog_unavailable");
  }
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 262144) throw Error("invalid_size");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const spec = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (spec.swagger !== "2.0" || !spec.paths || !spec.definitions)
    throw Error("invalid_api");
  // PostgREST uses a shared parameter dictionary. Resolve only exact local references.
  const params = spec.parameters;
  for (const path of Object.values(spec.paths) as Record<
    string,
    { parameters?: Record<string, unknown>[] }
  >[]) {
    for (const op of Object.values(path)) {
      if (!op.parameters) continue;
      op.parameters = op.parameters.map((p) => {
        if (typeof p.$ref !== "string") return p;
        const key = p.$ref.slice(13);
        if (
          !p.$ref.startsWith("#/parameters/") ||
          !params ||
          !Object.hasOwn(params, key)
        )
          throw Error("invalid_api");
        return params[key];
      });
    }
  }
  // Preserve actual columns named "default", "description" or "example".
  const maps = new WeakSet<object>();
  const clean = JSON.stringify(
    {
      swagger: "2.0",
      info: { title: "PostgREST", version: "1" },
      paths: spec.paths,
      definitions: spec.definitions,
    },
    function (k, v) {
      if (maps.has(this)) return v;
      if (
        ["properties", "definitions", "paths"].includes(k) &&
        v &&
        typeof v === "object"
      )
        maps.add(v);
      return [
        "example",
        "examples",
        "default",
        "externalDocs",
        "summary",
      ].includes(k)
        ? undefined
        : k === "description" && typeof v === "string"
          ? "Response"
          : v;
    },
  );
  apiSnapshot("supabase", clean);
  return JSON.parse(clean);
}
