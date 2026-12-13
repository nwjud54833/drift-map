import type { ContractSnapshot, ImportArtifact, Workspace } from "@/lib/contract/types";
import { parseImportArtifact } from "./import-artifact";

export type EditorImport = { side: "before" | "after"; artifact: ImportArtifact };

export function parseEditorDrafts(before: string, after: string) {
  const imports: EditorImport[] = [];
  for (const side of ["before", "after"] as const) {
    const text = side === "before" ? before : after;
    if (!text.trim()) continue;
    const result = parseImportArtifact(text);
    if (!result.ok) return { ok: false as const, message: result.message };
    imports.push({ side, artifact: result.artifact });
  }
  return { ok: true as const, imports };
}

// Both sides belong to one workspace. Publish the pair to the UI only after
// both snapshots exist, otherwise the first update can replace the other draft.
export async function importEditors(
  workspace: Workspace,
  drafts: EditorImport[],
  save: (draft: EditorImport) => Promise<{ snapshot: ContractSnapshot; updatedAt: string }>,
) {
  const updated = { ...workspace };
  const snapshots = [];
  for (const draft of drafts) {
    const { snapshot, updatedAt } = await save(draft);
    updated[draft.side === "before" ? "baselineSnapshotId" : "candidateSnapshotId"] = snapshot.id;
    updated.updatedAt = updatedAt;
    snapshots.push(snapshot);
  }
  return { updated, snapshots };
}
