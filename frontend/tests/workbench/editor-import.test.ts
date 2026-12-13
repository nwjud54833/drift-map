import { describe, expect, it } from "vitest";
import type { Workspace } from "@/lib/contract/types";
import { inferContract } from "@/lib/contract/infer";
import { compareContracts } from "@/lib/contract/compare";
import { importEditors, parseEditorDrafts } from "@/lib/workbench/editor-import";

const workspace: Workspace = {
  id: "test", name: "Editor test", direction: "response",
  baselineSnapshotId: "old-a", candidateSnapshotId: "old-b",
  createdAt: "2026-01-01", updatedAt: "2026-01-01",
};

describe("Infer & Compare", () => {
  it("preserves both new snapshot IDs when the user edits both sides", async () => {
    const drafts = parseEditorDrafts('{"a":1,"removed":"abc"}', '{"a":1}');
    if (!drafts.ok) throw new Error(drafts.message);
    const {updated, snapshots} = await importEditors(workspace, drafts.imports, async ({side,artifact}) => {
      if (artifact.format !== "samples") throw new Error("Expected JSON");
      return {
        updatedAt: "2026-01-02",
        snapshot: { id: side, workspaceId: workspace.id, versionLabel: side, notes: "",
          sourceFileName: null, samples: artifact.samples, contract: inferContract(artifact.samples), createdAt: "2026-01-02" },
      };
    });
    expect(updated.baselineSnapshotId).toBe("before");
    expect(updated.candidateSnapshotId).toBe("after");
    const changes = compareContracts(inferContract(snapshots[0].samples), inferContract(snapshots[1].samples), "response");
    expect(changes.map(c => c.pointer)).toEqual(["/removed"]);
  });

  it("rejects an invalid second editor before any import can start", () => {
    expect(parseEditorDrafts('{"a":1}', '{').ok).toBe(false);
  });
});
