import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function resolvePointer(root: Record<string, unknown>, pointer: string): unknown {
  const parts = pointer.replace(/^#\//, "").split("/");
  let current: unknown = root;
  for (const part of parts) {
    const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!current || typeof current !== "object" || !(key in current)) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function collectRefs(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, out);
    return out;
  }
  const record = node as Record<string, unknown>;
  if (typeof record.$ref === "string") out.push(record.$ref);
  for (const value of Object.values(record)) collectRefs(value, out);
  return out;
}

describe("public OpenAPI spec and Postman collection", () => {
  it("documents only supported public and M2M endpoints with valid local $refs", () => {
    const raw = readFileSync(resolve(process.cwd(), "public/developer/openapi.json"), "utf8");
    const spec = JSON.parse(raw) as Record<string, unknown>;
    expect(spec.openapi).toBe("3.0.3");
    const paths = Object.keys(spec.paths as Record<string, unknown>).sort();
    expect(paths).toEqual([
      "/api/health",
      "/api/v1/workspaces/{workspaceId}/badge",
      "/api/v1/workspaces/{workspaceId}/baseline",
      "/api/v1/workspaces/{workspaceId}/review",
    ]);

    for (const ref of collectRefs(spec)) {
      expect(ref.startsWith("#/"), `unexpected external ref ${ref}`).toBe(true);
      expect(resolvePointer(spec, ref), `unresolved ref ${ref}`).toBeDefined();
    }

    const info = spec.info as { license?: { name?: string; url?: string; identifier?: string } };
    expect(info.license?.name).toBe("MIT");
    expect(info.license?.url).toBe("https://opensource.org/licenses/MIT");
    expect(info.license?.identifier).toBeUndefined();

    const badge401 = resolvePointer(spec, "#/paths/~1api~1v1~1workspaces~1{workspaceId}~1badge/get/responses/401/content") as Record<string, unknown>;
    expect(Object.keys(badge401).sort()).toEqual(["application/json", "text/plain"]);

    const errorCodeDesc = String(resolvePointer(spec, "#/components/schemas/ErrorResponse/properties/code/description") ?? "");
    for (const code of ["token", "feature", "suspended", "key", "already_completed", "limit", "unavailable"]) {
      expect(errorCodeDesc).toContain(code);
    }
  });

  it("ships a secret-free Postman v2.1.0 collection matching the documented endpoints", () => {
    const raw = readFileSync(resolve(process.cwd(), "public/developer/postman.json"), "utf8");
    const collection = JSON.parse(raw) as {
      info: { schema: string };
      variable: { key: string; value: string }[];
      item: { name: string; request: { method: string; url: string } }[];
    };
    expect(collection.info.schema).toBe("https://schema.getpostman.com/json/collection/v2.1.0/collection.json");
    for (const variable of collection.variable) {
      if (/token|id/i.test(variable.key)) expect(variable.value).toBe("");
    }
    expect(collection.item.map((entry) => entry.name)).toEqual([
      "Health check",
      "Read baseline",
      "Promote baseline",
      "Get contract badge SVG",
      "Get shared review",
    ]);
  });
});
