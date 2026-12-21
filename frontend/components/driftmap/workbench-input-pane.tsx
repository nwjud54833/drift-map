"use client";

import dynamic from "next/dynamic";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { ContractSnapshot } from "@/lib/contract/types";
import { parseImportArtifact } from "@/lib/workbench/import-artifact";
import { JsonInputEditorSkeleton } from "@/components/workbench/json-input-editor";

/**
 * Workbench input pane (left column).
 *
 * Rebuilt from the reference build's `#editor-baseline` / `#editor-candidate`
 * pair: two stacked editors, each with a live validity indicator and a helper
 * line, wired to the existing `parseImportArtifact` validation and the existing
 * snapshot persistence path.
 *
 * The editors are per-side rather than one shared editor with a side switch,
 * which is what the reference layout shows — a reviewer can see both documents
 * at once. Validation is derived from the draft value, so it stays in step with
 * typing without a debounce of its own.
 */

const JsonInputEditor = dynamic(() => import("@/components/workbench/json-input-editor"), {
  ssr: false,
  loading: () => <JsonInputEditorSkeleton />,
});

export interface WorkbenchInputHandle {
  /** Pretty-prints one side in place; returns a message, or null when unparseable. */
  format: (side: "before" | "after") => string | null;
  read: (side: "before" | "after") => string;
}

type Side = "before" | "after";
type ValidationState = { state: "empty" | "valid" | "invalid"; message: string };

const EMPTY: ValidationState = { state: "empty", message: "No document yet" };

function validate(text: string): ValidationState {
  if (!text.trim()) return EMPTY;
  const result = parseImportArtifact(text);
  if (!result.ok) return { state: "invalid", message: result.message };
  if (result.format === "openapi") {
    const operations = result.artifact.format === "openapi" ? result.artifact.contract.operations.length : 0;
    return { state: "valid", message: `✓ OpenAPI ${result.artifact.format === "openapi" ? result.artifact.contract.version : ""} · ${operations} operation${operations === 1 ? "" : "s"}` };
  }
  const samples = result.artifact.format === "samples" ? result.artifact.samples.length : 0;
  return { state: "valid", message: `✓ Valid JSON · ${samples} sample${samples === 1 ? "" : "s"}` };
}

export interface WorkbenchInputPaneProps {
  baseline: ContractSnapshot | null;
  candidate: ContractSnapshot | null;
  activeSide: Side;
  onActiveSideChange: (side: Side) => void;
  onApply: (side: Side, text: string) => void;
  onFile: (side: Side, file: File) => void;
  /** Live traffic snippet written straight into the candidate editor. */
  streamedCandidate: string | null;
  /** Reports the combined byte size of both editors so the toolbar can show the 2 MB cap. */
  onDraftSizeChange: (bytes: number) => void;
  readOnly?: boolean;
}

export const WorkbenchInputPane = forwardRef<WorkbenchInputHandle, WorkbenchInputPaneProps>(
  function WorkbenchInputPane(
    { baseline, candidate, activeSide, onActiveSideChange, onApply, onFile, streamedCandidate, onDraftSizeChange, readOnly = false },
    ref,
  ) {
    const [drafts, setDrafts] = useState<{ before: string; after: string }>({ before: "", after: "" });
    const draftsRef = useRef(drafts);
    draftsRef.current = drafts;

    // Load the stored snapshots into the editors whenever they change identity,
    // mirroring the reference build's `scrubSchemaTimeline` editor sync.
    useEffect(() => {
      setDrafts({
        before: baseline ? snapshotToText(baseline) : "",
        after: candidate ? snapshotToText(candidate) : "",
      });
    }, [baseline, candidate]);

    // Live traffic writes straight into the candidate editor.
    useEffect(() => {
      if (!streamedCandidate) return;
      setDrafts((current) => ({ ...current, after: streamedCandidate }));
    }, [streamedCandidate]);

    // The toolbar's "2.0 MB cap" badge reads this instead of reaching into the
    // editors, which keeps the ref internal to this component.
    useEffect(() => {
      onDraftSizeChange(new TextEncoder().encode(drafts.before + drafts.after).byteLength);
    }, [drafts, onDraftSizeChange]);

    useImperativeHandle(ref, () => ({
      read: (side) => draftsRef.current[side],
      format: (side) => {
        const draft = draftsRef.current[side];
        if (!draft.trim()) return null;
        try {
          const formatted = JSON.stringify(JSON.parse(draft), null, 2);
          setDrafts((current) => ({ ...current, [side]: formatted }));
          return side === "before" ? "Formatted baseline JSON" : "Formatted candidate JSON";
        } catch {
          return null;
        }
      },
    }), []);

    return (
      <div id="inputs" className="bg-obsidian-900 flex flex-col divide-y divide-white/[0.08] min-w-0">
        <EditorBlock
          side="before"
          label="Baseline"
          hint={<>Paste a single JSON object, an array of payloads <code className="text-[#9496A1]">[sample1, sample2]</code>, or a supported OpenAPI, Swagger 2.0 or Postman v2.1 document.</>}
          value={drafts.before}
          snapshot={baseline}
          active={activeSide === "before"}
          onFocus={() => onActiveSideChange("before")}
          onChange={(value) => setDrafts((current) => ({ ...current, before: value }))}
          onApply={() => onApply("before", draftsRef.current.before)}
          onFile={(file) => onFile("before", file)}
          readOnly={readOnly}
        />

        <EditorBlock
          side="after"
          label="Candidate"
          hint={<>DriftMap normalizes array paths to <code className="text-[#9496A1]">{"/"}{"*"}</code> and compares inferred types and requiredness.</>}
          value={drafts.after}
          snapshot={candidate}
          active={activeSide === "after"}
          onFocus={() => onActiveSideChange("after")}
          onChange={(value) => setDrafts((current) => ({ ...current, after: value }))}
          onApply={() => onApply("after", draftsRef.current.after)}
          onFile={(file) => onFile("after", file)}
          readOnly={readOnly}
        />
      </div>
    );
  },
);

function EditorBlock({
  side,
  label,
  hint,
  value,
  snapshot,
  active,
  onFocus,
  onChange,
  onApply,
  onFile,
  readOnly,
}: {
  side: Side;
  label: string;
  hint: React.ReactNode;
  value: string;
  snapshot: ContractSnapshot | null;
  active: boolean;
  onFocus: () => void;
  onChange: (value: string) => void;
  onApply: () => void;
  onFile: (file: File) => void;
  readOnly: boolean;
}) {
  const validation = useMemo(() => validate(value), [value]);
  const editorId = `editor-${side}`;

  return (
    <div
      onFocusCapture={onFocus}
      onMouseDownCapture={onFocus}
      className={`studio-editor p-4 flex-1 flex flex-col transition-colors ${active ? "bg-white/[0.015]" : ""}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <label htmlFor={editorId} className="text-xs font-mono uppercase tracking-wider text-white font-medium truncate">
            {label}
          </label>
        </div>
        <span
          aria-live="polite"
          className={`text-[11px] font-mono break-words min-w-0 ${
            validation.state === "invalid" ? "text-rose-400" : validation.state === "valid" ? "text-emerald-400" : "text-[var(--dm-secondary)]"
          }`}
        >
          {validation.message}
        </span>
      </div>

      <details className="editor-help"><summary>Input format</summary><p>{hint}</p></details>

      <JsonInputEditor
        id={editorId}
        label={label}
        externalLabel
        minRows={10}
        value={value}
        placeholder={`{\n  "id": "ORD-1001",\n  "status": "shipped"\n}`}
        onChange={onChange}
        onFile={onFile}
        readOnly={readOnly}
      />

      {!readOnly && <div className="flex flex-wrap items-center gap-2 mt-2">
        <button
          type="button"
          onClick={onApply}
          disabled={validation.state !== "valid"}
          className="btn-geist-secondary px-2.5 py-1.5 rounded-lg text-xs font-mono text-white disabled:opacity-40"
        >
          Set as {side === "before" ? "baseline" : "candidate"}
        </button>
        {snapshot && (
          <span className="text-[10px] font-mono text-[var(--dm-secondary)] ml-auto truncate">Saved: {snapshot.versionLabel}</span>
        )}
      </div>}
    </div>
  );
}

function snapshotToText(snapshot: ContractSnapshot): string {
  if ("kind" in snapshot.contract && snapshot.contract.kind === "openapi") {
    return JSON.stringify(snapshot.contract.document, null, 2);
  }
  if (snapshot.samples.length === 0) return "";
  const payload = snapshot.samples.length === 1 ? snapshot.samples[0].value : snapshot.samples.map((sample) => sample.value);
  return JSON.stringify(payload, null, 2);
}
