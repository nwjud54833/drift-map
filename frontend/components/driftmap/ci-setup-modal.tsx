"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, ShieldAlert, ShieldCheck, Terminal, X } from "lucide-react";
import type { ContractDirection } from "@/lib/contract/types";
import { toast } from "@/components/ui/toast";
import {
  buildDriftMapWorkflowYaml,
  resolveCIWorkspaceId,
  WORKSPACE_ID_PLACEHOLDER,
  type CIFailOn,
  type CIWorkflowMode,
} from "@/lib/workbench/ci-workflow";

export interface CISetupModalProps {
  workspaceId?: string | null;
  workspaceName?: string | null;
  isCloudSignedIn: boolean;
  hasBaseline: boolean;
  direction: ContractDirection;
  candidatePath?: string;
  breakingCount: number;
  onClose: () => void;
  onOpenTokenExport?: () => void;
  onSignIn?: () => void;
}

/**
 * Interactive "Block This in GitHub CI" setup dialog.
 *
 * Pre-fills the cloud workspace ID when signed into a cloud workspace, or uses
 * `YOUR_WORKSPACE_ID` and `${{ secrets.DRIFTMAP_TOKEN }}` placeholders so
 * local/guest users can adopt the `.github/workflows/driftmap.yml` gate immediately.
 */
export function CISetupModal({
  workspaceId,
  workspaceName,
  isCloudSignedIn,
  hasBaseline,
  direction,
  candidatePath,
  breakingCount,
  onClose,
  onOpenTokenExport,
  onSignIn,
}: CISetupModalProps) {
  const [workflowMode, setWorkflowMode] = useState<CIWorkflowMode>("action");
  const [failOn, setFailOn] = useState<CIFailOn>("breaking");
  const [copied, setCopied] = useState(false);

  const resolvedWorkspaceId = resolveCIWorkspaceId(isCloudSignedIn, workspaceId);
  const hasPrefilledWorkspace = resolvedWorkspaceId !== WORKSPACE_ID_PLACEHOLDER;

  const workflowYaml = useMemo(
    () =>
      buildDriftMapWorkflowYaml({
        workspaceId,
        isCloudSignedIn,
        direction,
        failOn,
        candidatePath,
        mode: workflowMode,
      }),
    [workspaceId, isCloudSignedIn, direction, failOn, candidatePath, workflowMode],
  );

  useEffect(() => {
    setCopied(false);
  }, [workflowYaml]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function copyWorkflowYaml() {
    try {
      await navigator.clipboard.writeText(workflowYaml);
      setCopied(true);
      toast.success("Copied .github/workflows/driftmap.yml");
    } catch {
      toast.error("Clipboard permission is unavailable. Select the YAML text to copy it manually.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="ci-setup-title"
        className="obsidian-card max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/15 p-5 shadow-2xl sm:p-7"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${
                  breakingCount > 0
                    ? "border-rose-400/40 bg-rose-500/15 text-rose-200"
                    : "border-emerald-400/35 bg-emerald-500/10 text-emerald-200"
                }`}
              >
                {breakingCount > 0 ? (
                  <ShieldAlert size={12} aria-hidden="true" />
                ) : (
                  <ShieldCheck size={12} aria-hidden="true" />
                )}
                <span>
                  {breakingCount > 0
                    ? `${breakingCount} breaking ${breakingCount === 1 ? "change" : "changes"} detected`
                    : "GitHub Pull Request Gate"}
                </span>
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#777985]">
                .github/workflows/driftmap.yml
              </span>
            </div>
            <h2 id="ci-setup-title" className="text-xl font-semibold text-white">
              Block breaking API drift in GitHub CI
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#A4A5AE]">
              Add this workflow to reject pull requests when{workspaceName ? ` ${workspaceName}` : " your API"} introduces breaking schema drift and post a sticky impact summary on every PR.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#A4A5AE] transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close GitHub CI setup dialog"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#777985]">Template:</span>
            <div className="inline-flex items-center rounded-lg border border-white/[0.09] bg-[#050507] p-0.5 font-mono text-[11px]" role="group" aria-label="Workflow runner type">
              <button
                type="button"
                onClick={() => setWorkflowMode("action")}
                aria-pressed={workflowMode === "action"}
                className={`rounded-md px-2.5 py-1 transition-all ${workflowMode === "action" ? "bg-white font-semibold text-[#030304]" : "text-[#9496A1] hover:text-white"}`}
              >
                GitHub Action
              </button>
              <button
                type="button"
                onClick={() => setWorkflowMode("cli")}
                aria-pressed={workflowMode === "cli"}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-all ${workflowMode === "cli" ? "bg-white font-semibold text-[#030304]" : "text-[#9496A1] hover:text-white"}`}
              >
                <Terminal size={11} aria-hidden="true" />
                <span>CLI (`driftmap-cli`)</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#777985]">Fail PR on:</span>
            <div className="inline-flex items-center rounded-lg border border-white/[0.09] bg-[#050507] p-0.5 font-mono text-[11px]" role="group" aria-label="Failure severity threshold">
              <button
                type="button"
                onClick={() => setFailOn("breaking")}
                aria-pressed={failOn === "breaking"}
                className={`rounded-md px-2.5 py-1 transition-all ${failOn === "breaking" ? "bg-white font-semibold text-[#030304]" : "text-[#9496A1] hover:text-white"}`}
              >
                breaking
              </button>
              <button
                type="button"
                onClick={() => setFailOn("warning")}
                aria-pressed={failOn === "warning"}
                className={`rounded-md px-2.5 py-1 transition-all ${failOn === "warning" ? "bg-white font-semibold text-[#030304]" : "text-[#9496A1] hover:text-white"}`}
              >
                warning
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#07070A] p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="ci-setup-workflow-yaml" className="font-mono text-xs font-medium text-white">
                  .github/workflows/driftmap.yml
                </label>
                {hasPrefilledWorkspace ? (
                  <span className="rounded-md border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] text-sky-200">
                    Workspace ID pre-filled
                  </span>
                ) : (
                  <span className="rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-200">
                    Placeholder IDs
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => void copyWorkflowYaml()}
                className="btn-geist-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs"
              >
                {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                <span>{copied ? "Copied!" : "Copy workflow YAML"}</span>
              </button>
            </div>

            <textarea
              id="ci-setup-workflow-yaml"
              readOnly
              value={workflowYaml}
              rows={workflowMode === "cli" ? 20 : 18}
              className="w-full resize-y rounded-lg border border-white/[0.08] bg-[#040406] p-3 font-mono text-xs leading-5 text-[#D4D4DA] focus:border-white/25 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 text-xs text-[#9496A1]">
            <div className="min-w-0 space-y-1">
              {hasPrefilledWorkspace ? (
                <p>
                  Using cloud workspace <code className="text-white">{resolvedWorkspaceId}</code>. Store a workspace read token in GitHub repository secret{" "}
                  <code className="text-sky-200">DRIFTMAP_TOKEN</code>.
                </p>
              ) : (
                <p>
                  Replace <code className="text-white">YOUR_WORKSPACE_ID</code> and add <code className="text-sky-200">DRIFTMAP_TOKEN</code> to GitHub repository secrets after signing in to a cloud workspace.
                </p>
              )}
            </div>

            {hasPrefilledWorkspace && hasBaseline && onOpenTokenExport ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenTokenExport();
                }}
                className="btn-geist-secondary shrink-0 rounded-lg px-3 py-1.5 font-mono text-xs text-sky-200"
              >
                Issue workspace tokens →
              </button>
            ) : !isCloudSignedIn && onSignIn ? (
              <button
                type="button"
                onClick={onSignIn}
                className="btn-geist-secondary shrink-0 rounded-lg px-3 py-1.5 font-mono text-xs text-sky-200"
              >
                Sign in to sync workspace →
              </button>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
