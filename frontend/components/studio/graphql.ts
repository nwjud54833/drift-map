import {
  OperationTypeNode,
  buildClientSchema,
  buildASTSchema,
  parse,
  assertValidSchema,
  isObjectType,
  isInterfaceType,
  isInputObjectType,
  isEnumType,
  isUnionType,
  isNonNullType,
  isSpecifiedScalarType,
  isIntrospectionType,
  type GraphQLType,
  type GraphQLSchema,
} from "graphql";
import type { Analysis } from "./analysis";

function read(raw: string) {
  if (new TextEncoder().encode(raw).length > 2097152)
    throw Error("Limit each schema to 2 MiB.");
  let schema: GraphQLSchema;
  if (/^\s*\{/.test(raw)) {
    const json = JSON.parse(raw),
      input = json?.data ?? json;
    if (
      !Array.isArray(input?.__schema?.types) ||
      input.__schema.types.length > 3000
    )
      throw Error(
        "Expected introspection JSON with __schema.types (up to 3,000 types).",
      );
    schema = buildClientSchema(input);
  } else {
    const doc = parse(raw, { maxTokens: 50000, noLocation: true });
    if (
      doc.definitions.some(
        (d) =>
          d.kind === "OperationDefinition" || d.kind === "FragmentDefinition",
      )
    )
      throw Error("Import the schema, not an executable operation.");
    schema = buildASTSchema(doc);
  }
  assertValidSchema(schema);
  return schema;
}
type Item = {
  value: string;
  category: string;
  input?: boolean;
  required?: boolean;
  deprecated?: boolean;
  defaultKey?: string;
};
function inventory(schema: GraphQLSchema) {
  const map = new Map<string, Item>();
  function add(key: string, item: Item) {
    if (map.size >= 20000 || key.length > 1024)
      throw Error("Split the schema into smaller modules.");
    map.set("/graphql/" + key, item);
  }
  for (const op of Object.values(OperationTypeNode)) {
    const root = schema.getRootType(op);
    if (root) add("@" + op, { category: "operation", value: root.name });
  }
  function field(
    path: string,
    category: string,
    f: {
      type: GraphQLType;
      deprecationReason?: string | null;
      defaultValue?: unknown;
    },
    input = false,
  ) {
    const required =
      input && isNonNullType(f.type) && f.defaultValue === undefined;
    add(path, {
      value: String(f.type),
      category,
      input,
      required,
      deprecated: f.deprecationReason != null,
      defaultKey: input ? JSON.stringify(f.defaultValue) : undefined,
    });
  }
  for (const t of Object.values(schema.getTypeMap())) {
    if (isIntrospectionType(t) || isSpecifiedScalarType(t)) continue;
    const kind = isInterfaceType(t)
      ? "interface"
      : isInputObjectType(t)
        ? "input"
        : isObjectType(t)
          ? "object"
          : isUnionType(t)
            ? "union"
            : isEnumType(t)
              ? "enum"
              : "scalar";
    add(t.name, { category: "type", value: kind });
    if (isObjectType(t) || isInterfaceType(t)) {
      for (const i of t.getInterfaces())
        add(t.name + "/implements/" + i.name, {
          category: "implementation",
          value: i.name,
        });
      for (const f of Object.values(t.getFields())) {
        const path = t.name + "/" + f.name;
        field(path, "field", f);
        for (const arg of f.args)
          field(path + "/@" + arg.name, "argument", arg, true);
      }
    } else if (isInputObjectType(t)) {
      for (const f of Object.values(t.getFields()))
        field(t.name + "/" + f.name, "input field", f, true);
    } else if (isUnionType(t)) {
      for (const m of t.getTypes())
        add(t.name + "/" + m.name, { category: "union member", value: m.name });
    } else if (isEnumType(t)) {
      for (const m of t.getValues())
        add(t.name + "/" + m.name, {
          category: "enum value",
          value: m.name,
          deprecated: m.deprecationReason != null,
        });
    }
  }
  return map;
}
// Compare wrappers at each depth. Non-null inputs narrow writes, nullable outputs widen reads.
function compatible(a: string, b: string, input: boolean) {
  if (a.replaceAll("!", "") !== b.replaceAll("!", "")) return false;
  const [from, to] = input ? [b, a] : [a, b];
  const target = new Set([...to.matchAll(/!/g)].map((m, i) => m.index! - i));
  return [...from.matchAll(/!/g)].every((m, i) => target.has(m.index! - i));
}
export function compareGraphql(left: string, right: string): Analysis {
  const a = inventory(read(left)),
    b = inventory(read(right));
  const rows: Analysis["rows"] = [];
  for (const pointer of new Set([...a.keys(), ...b.keys()])) {
    const old = a.get(pointer),
      next = b.get(pointer),
      item = (next ?? old)!;
    const label = item.category;
    const emit = (
      severity: string,
      title: string,
      explanation: string,
      fix: string,
    ) =>
      rows.push({
        pointer,
        severity,
        title,
        left: old?.value ?? "—",
        right: next?.value ?? "—",
        explanation,
        fix,
      });
    if (!next)
      emit(
        "breaking",
        "Removed " + label,
        "Existing operations or generated types may still reference this " +
          label +
          ".",
        "Restore the " + label + " and deprecate it before removal.",
      );
    else if (!old) {
      if (next.required && a.has(pointer.slice(0, pointer.lastIndexOf("/"))))
        emit(
          "breaking",
          "New required " + label,
          "Existing callers omit this value.",
          "Add a default or accept null during migration.",
        );
      else if (["enum value", "union member", "implementation"].includes(label))
        emit(
          "warning",
          "Added " + label,
          "Exhaustive client branches may miss this case.",
          "Update generated types and add a fallback.",
        );
      else
        emit(
          "safe",
          "Added " + label,
          "This addition introduces no new requirement on existing operations.",
          "Refresh generated types before use.",
        );
    } else {
      if (old.value !== next.value) {
        const ok = compatible(old.value, next.value, !!item.input);
        emit(
          ok ? "safe" : "breaking",
          "Changed " + label,
          ok
            ? "Existing values remain compatible with the new nullability."
            : item.input
              ? "Existing input values may no longer validate."
              : "The result type or non-null guarantee has changed.",
          "Retain the previous signature until clients migrate.",
        );
      }
      if (old.defaultKey !== next.defaultKey)
        emit(
          next.required ? "breaking" : "warning",
          "Changed default",
          "Omitted values can now produce a different result.",
          "Pass the expected value explicitly.",
        );
      if (old.deprecated !== next.deprecated)
        emit(
          "info",
          next.deprecated ? "Deprecated " + label : "Deprecation removed",
          "The deprecation status changed.",
          "Check the schema's migration guidance.",
        );
    }
  }
  const penalty = rows.reduce(
    (n, r) =>
      n + (r.severity === "breaking" ? 20 : r.severity === "warning" ? 5 : 0),
    0,
  );
  return {
    rows,
    score: Math.max(0, 100 - penalty),
    formula:
      "100 minus 20 per breaking and 5 per warning, minimum 0. Advisory only.",
    suggestions: [],
    truncated: false,
  };
}
