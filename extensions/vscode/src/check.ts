import { compare } from "@/lib/developer/engine";
import { parseImportArtifact } from "@/lib/workbench/import-artifact";
import { gzipSync } from "node:zlib";
export const limit = 2 * 1024 * 1024;
export function inspect(a: string, b: string) {
  if ([a, b].some((x) => Buffer.byteLength(x) > limit))
    throw Error("2 MiB per file");
  const r = compare(a, b, { insights: true });
  return {
    summary: r.summary,
    items: r.changes.map((c, i) => ({ ...c, fix: r.insights!.fixes[i] })),
  };
}
export function review(a: string, b: string) {
  function packet(id: string, raw: string) {
    const parsed = parseImportArtifact(raw);
    if (!parsed.ok) throw Error("Invalid contract");
    const s = parsed.artifact;
    return {
      id,
      versionLabel: id,
      document:
        s.format === "openapi"
          ? s.contract.document
          : s.samples.length === 1
            ? s.samples[0].value
            : s.samples.map((x) => x.value),
    };
  }
  const json = JSON.stringify({
    version: 1,
    workspace: { id: "editor", name: "VS Code", direction: "response" },
    baseline: packet("baseline", a),
    candidate: packet("candidate", b),
  });
  if (Buffer.byteLength(json) > 4 * 1024 * 1024) return;
  const state = "z." + gzipSync(json).toString("base64url");
  if (state.length <= 7000)
    return "https://driftmap.in/workbench#review=" + state;
}
// Locations are hints. Never report an arbitrary unrelated key as the removed field.
export function indexKeys(text: string) {
  const keys = new Map<string, number>();
  for (const m of text.matchAll(
    /"((?:[^"\\]|\\.)*)"\s*:|^\s*([\w.$/-]+)\s*:/gm,
  )) {
    const key = m[1] === undefined ? m[2] : JSON.parse('"' + m[1] + '"');
    if (!keys.has(key))
      keys.set(key, m.index! + m[0].indexOf(m[1] === undefined ? key : '"'));
  }
  return (pointer: string) =>
    keys.get(
      (pointer.split("/").pop() ?? "").replace(/~1/g, "/").replace(/~0/g, "~"),
    ) ?? 0;
}
