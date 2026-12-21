import type { JsonValue } from "./types";
type Obj = Record<string, unknown>;
const record = (v: unknown): v is Obj =>
  !!v && typeof v === "object" && !Array.isArray(v);
function array(v: unknown): unknown[] {
  if (v === undefined) return [];
  if (!Array.isArray(v))
    throw Error("Expected an array in the imported specification.");
  return v;
}
function shape(v: unknown, d = 0): Obj {
  if (d > 48) throw Error("JSON example exceeds 48 levels.");
  if (Array.isArray(v))
    return { type: "array", items: v.length ? shape(v[0], d + 1) : {} };
  if (record(v))
    return {
      type: "object",
      properties: Object.fromEntries(
        Object.entries(v).map(([k, x]) => [k, shape(x, d + 1)]),
      ),
      required: Object.keys(v),
    };
  return v === null ? { nullable: true } : { type: typeof v };
}
function content(raw: unknown) {
  if (typeof raw !== "string" || !raw.trim()) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw Error(
      "Only valid raw JSON examples are supported in Postman. Remove template expressions or non-JSON bodies.",
    );
  }
  return { content: { "application/json": { schema: shape(value) } } };
}
function postman(doc: Obj) {
  if (!record(doc.info) || !String(doc.info.schema).includes("/v2.1.0/"))
    throw Error("Use a Postman Collection v2.1 export.");
  const paths: Record<string, Obj> = Object.create(null);
  function walk(items: unknown[], inherited: unknown) {
    for (const item of items) {
      if (!record(item)) throw Error("Invalid Postman item.");
      if (item.item) {
        walk(array(item.item), item.auth ?? inherited);
        continue;
      }
      const r = item.request;
      if (!record(r) || typeof r.method !== "string")
        throw Error("Postman requests must declare a method and URL.");
      const method = r.method.toLowerCase();
      if (!/^(get|post|put|patch|delete|options|head|trace)$/.test(method))
        throw Error("Unsupported HTTP method.");
      const url = record(r.url) ? r.url : { raw: r.url };
      const path = (
        Array.isArray(url.path)
          ? "/" + url.path.join("/")
          : String(url.raw ?? "")
              .replace(/^(?:https?:\/\/[^/]+|\{\{[^}]+\}\})/, "")
              .split(/[?#]/)[0]
      ).replace(/\/:([\w-]+)/g, "/{$1}");
      if (!path.startsWith("/") || path.length > 1024)
        throw Error("Use a relative or absolute HTTP path.");
      const ops = (paths[path] ??= {});
      if (ops[method])
        throw Error(
          "Duplicate Postman operation. Keep one request per method and path.",
        );
      const responses: Obj = Object.create(null);
      for (const res of array(item.response)) {
        if (!record(res) || !Number.isInteger(res.code))
          throw Error("Postman examples require numeric response codes.");
        if (responses[String(res.code)])
          throw Error("Keep one Postman response per HTTP status.");
        responses[String(res.code)] = {
          description: "Saved example",
          ...content(res.body),
        };
      }
      if (!Object.keys(responses).length)
        responses.default = { description: "No response example" };
      if (r.body && (!record(r.body) || r.body.mode !== "raw"))
        throw Error("Only raw JSON request bodies are supported.");
      const auth = r.auth ?? inherited;
      const parameters = array(url.query)
        .filter((x) => record(x) && !x.disabled)
        .map((x) => ({
          name: (x as Obj).key,
          in: "query",
          schema: { type: "string" },
        }));
      ops[method] = {
        responses,
        parameters,
        ...(record(r.body) ? { requestBody: content(r.body.raw) } : {}),
        security:
          record(auth) && auth.type !== "noauth"
            ? [{ [String(auth.type)]: [] }]
            : [],
      };
    }
  }
  walk(array(doc.item), doc.auth);
  return {
    openapi: "3.0.3",
    info: { title: String(doc.info.name ?? "Collection"), version: "2.1" },
    paths,
  };
}
function swagger(doc: Obj) {
  if (doc.swagger !== "2.0" || !record(doc.paths) || !record(doc.info))
    throw Error("Swagger 2.0 requires info and paths.");
  const paths: Record<string, Obj> = Object.create(null);
  function media(v: unknown, schema: unknown) {
    return Object.fromEntries(
      array(v ?? ["application/json"]).map((k) => [String(k), { schema }]),
    );
  }
  for (const [path, item] of Object.entries(doc.paths)) {
    if (!record(item)) throw Error("Invalid Swagger path.");
    const target: Obj = (paths[path] = {});
    for (const [method, op] of Object.entries(item)) {
      if (method === "parameters" || method.startsWith("x-")) continue;
      if (!record(op) || !record(op.responses))
        throw Error("Expected inline Swagger operations and responses.");
      const parameters: Obj[] = [];
      const out: Obj = { ...op, parameters };
      for (const p of [...array(item.parameters), ...array(op.parameters)]) {
        if (!record(p) || p.$ref || p.in === "formData")
          throw Error(
            "Inline Swagger parameters and convert formData before import.",
          );
        if (p.in === "body")
          out.requestBody = {
            required: p.required === true,
            content: media(op.consumes ?? doc.consumes, p.schema),
          };
        else {
          const { name, required, ...schema } = p;
          delete schema.in;
          parameters.push({
            name,
            in: p.in,
            required: required === true,
            schema,
          });
        }
      }
      out.responses = Object.fromEntries(
        Object.entries(op.responses).map(([k, v]) => {
          if (!record(v) || v.$ref)
            throw Error("Inline Swagger response objects before import.");
          return [
            k,
            {
              description: v.description,
              ...(v.schema
                ? { content: media(op.produces ?? doc.produces, v.schema) }
                : {}),
            },
          ];
        }),
      );
      target[method] = out;
    }
  }
  return {
    openapi: "3.0.3",
    info: doc.info,
    paths,
    definitions: doc.definitions ?? {},
    security: doc.security ?? [],
  };
}
export function convertImport(doc: unknown): unknown {
  if (!record(doc)) return doc;
  if (doc.swagger !== undefined) return swagger(doc);
  if (
    record(doc.info) &&
    String(doc.info.schema).includes("schema.getpostman.com")
  )
    return postman(doc);
  return doc;
}
export function securityRequirements(raw: unknown): JsonValue[] {
  const options = array(raw);
  if (options.length > 128) throw Error("Limit security alternatives to 128 per operation.");
  return options.map((s) => {
    if (!record(s)) throw Error("Invalid security requirement.");
    return Object.fromEntries(
      Object.entries(s).map(([name, scopes]) => {
        if (
          !Array.isArray(scopes) || scopes.length > 256 ||
          !scopes.every((x) => typeof x === "string")
        )
          throw Error("Use up to 256 string scopes per security scheme.");
        return [name, [...scopes].sort()];
      }),
    );
  });
}
export function schema31(value: unknown, depth = 0) {
  if (depth > 100) throw Error("Schema nesting exceeds the supported limit.");
  if (!record(value)) return;
  for (const name of [
    "$dynamicRef",
    "$dynamicAnchor",
    "unevaluatedProperties",
    "prefixItems",
    "if",
    "then",
    "else",
    "dependentSchemas",
    "patternProperties",
    "contains",
    "dependentRequired",
    "$id",
  ])
    if (name in value)
      throw Error(
        "Unsupported JSON Schema keyword " +
          name +
          ". Inline a simpler equivalent.",
      );
  if (Object.hasOwn(value, "const")) {
    if (value.enum !== undefined) throw Error("Use const or enum, not both.");
    value.enum = [value.const];
    delete value.const;
  }
  if (Array.isArray(value.type)) {
    if (
      !value.type.length ||
      !value.type.every((t) =>
        [
          "object",
          "array",
          "string",
          "integer",
          "number",
          "null",
          "boolean",
        ].includes(t),
      ) ||
      new Set(value.type).size !== value.type.length
    )
      throw Error("Invalid OpenAPI 3.1 type union.");
    const types = value.type.filter((x) => x !== "null");
    if (types.length !== value.type.length) value.nullable = true;
    value.type = types.length === 1 ? types[0] : types.length ? types : "null";
  }
  if (record(value.properties))
    Object.values(value.properties).forEach((x) => schema31(x, depth + 1));
  for (const key of ["items", "additionalProperties", "not"])
    if (record(value[key])) schema31(value[key], depth + 1);
  for (const k of ["allOf", "oneOf", "anyOf"])
    array(value[k]).forEach((x) => schema31(x, depth + 1));
}
