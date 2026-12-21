import type { JsonValue } from "@/lib/contract/types";
const object = (s: unknown): s is Record<string, unknown> =>
  !!s && typeof s === "object" && !Array.isArray(s);
export function mediaSchema(value: JsonValue | undefined) {
  if (!object(value) || !object(value.content)) return;
  const media = value.content["application/json"];
  return object(media) ? media.schema : undefined;
}
// A deliberately small interpreter. Never evaluate patterns, references or code.
export function mock(schema: unknown, value?: unknown, depth = 0): unknown {
  if (depth > 32 || !object(schema))
    throw Error("Choose an application/json schema up to 32 levels deep.");
  for (const k of Object.keys(schema))
    if (
      ![
        "type",
        "title",
        "description",
        "nullable",
        "properties",
        "required",
        "items",
        "enum",
        "additionalProperties",
        "default",
        "example",
        "examples",
        "deprecated",
        "minimum",
        "maximum",
        "minLength",
        "maxLength",
        "minItems",
        "maxItems",
      ].includes(k)
    )
      throw Error("Unsupported mock constraint: " + k);
  const check = value !== undefined;
  const type =
    schema.type ??
    (schema.properties ? "object" : schema.items ? "array" : null);
  const invalid = () => {
    throw Error("Expected " + type + " satisfying the declared constraints.");
  };
  if (
    check &&
    value === null &&
    schema.nullable === true &&
    (!Array.isArray(schema.enum) || schema.enum.includes(null))
  )
    return null;
  if (Array.isArray(schema.enum)) {
    const v = check ? value : schema.enum[0];
    if (!schema.enum.length || !schema.enum.includes(v)) return invalid();
    return mock({ ...schema, enum: undefined }, v, depth + 1);
  }
  if (type === "object") {
    if (check && !object(value)) return invalid();
    const props = object(schema.properties) ? schema.properties : {};
    const result: Record<string, unknown> = Object.create(null);
    if (
      !check &&
      Array.isArray(schema.required) &&
      schema.required.some((k) => !Object.hasOwn(props, k))
    )
      throw Error("Cannot generate an undeclared required property.");
    if (object(value)) {
      if (
        Array.isArray(schema.required) &&
        schema.required.some((k) => !Object.hasOwn(value, k))
      )
        throw Error("Missing required property.");
      if (
        schema.additionalProperties === false &&
        Object.keys(value).some((k) => !Object.hasOwn(props, k))
      )
        throw Error("Unexpected property.");
    }
    if (object(schema.additionalProperties))
      throw Error("Typed additional properties are unsupported.");
    for (const [key, sub] of Object.entries(props)) {
      if (object(value) && !Object.hasOwn(value, key)) continue;
      try {
        result[key] = mock(
          sub,
          object(value) ? value[key] : undefined,
          depth + 1,
        );
      } catch (e) {
        throw Error(key + " · " + String(e));
      }
    }
    return result;
  }
  if (type === "array") {
    const min = Number(schema.minItems ?? 0),
      max = Number(schema.maxItems ?? 10000);
    const list = check
      ? value
      : Array.from({ length: max === 0 && min === 0 ? 0 : 1 });
    if (!Array.isArray(list) || list.length > max || list.length < min)
      throw Error(
        "Array violates its item bounds. Supply a response manually if more than one item is required.",
      );
    return list.map((x) => mock(schema.items, x, depth + 1));
  }
  if (type === "boolean")
    return !check ? true : typeof value === "boolean" ? value : invalid();
  if (type === "number" || type === "integer") {
    const min = Number(schema.minimum ?? -Infinity),
      max = Number(schema.maximum ?? Infinity);
    const number = check
      ? value
      : type === "integer"
        ? Math.min(Math.floor(max), Math.max(Math.ceil(min), 1))
        : Math.min(max, Math.max(min, 1));
    return typeof number === "number" &&
      Number.isFinite(number) &&
      number >= min &&
      number <= max &&
      (type !== "integer" || Number.isInteger(number))
      ? number
      : invalid();
  }
  if (type === "string") {
    const min = Number(schema.minLength ?? 0),
      max = Number(schema.maxLength ?? Infinity);
    const v = check
      ? value
      : "example".slice(0, max).padEnd(Math.min(128, min), "x");
    return typeof v === "string" && [...v].length >= min && [...v].length <= max
      ? v
      : invalid();
  }
  throw Error("Unsupported or missing schema type.");
}
export function snippets(method: string, path: string, raw: string) {
  if (
    !path.startsWith("/") ||
    !/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|TRACE)$/.test(method)
  )
    throw Error("Unsupported operation.");
  const url =
    "https://example.invalid" + encodeURI(path).replaceAll("'", "%27");
  const body = !["GET", "HEAD"].includes(method);
  const payload = body ? JSON.stringify(JSON.parse(raw)) : undefined;
  const options = JSON.stringify({
    method,
    ...(body
      ? { headers: { "Content-Type": "application/json" }, body: payload }
      : {}),
  });
  const js =
    "const response = await fetch(" +
    JSON.stringify(url) +
    ", " +
    options +
    ");";
  return {
    curl:
      "curl -X " +
      method +
      " '" +
      url +
      "'" +
      (payload
        ? " -H 'Content-Type: application/json' --data-raw '" +
          payload.replaceAll("'", "'\\''") +
          "'"
        : ""),
    Fetch: js,
    TypeScript: js.replace("response =", "response: Response ="),
    "Node.js": "// Node 20+ (.mjs)\n" + js,
    Python:
      "import requests\nresponse = requests.request(" +
      JSON.stringify(method) +
      ", " +
      JSON.stringify(url) +
      (payload
        ? ", headers={'Content-Type':'application/json'}, data=" +
          JSON.stringify(payload) +
          ".encode('utf-8')"
        : "") +
      ")",
  };
}
