"use client";

import { ControlDisclosure } from "./control-disclosure";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Cloud, HardDrive, Share2, FolderOpen, Check, FileText, ShieldAlert, ShieldCheck } from "lucide-react";
import type { Workspace } from "@/lib/contract/types";
import { getProCheckoutUrl } from "@/lib/client/pro-checkout";
import type { ExampleDiffPresetId } from "@/lib/workbench/example-presets";
import { Spinner } from "@/components/ui/spinner";

/**
 * Workbench sub-toolbar.
 *
 * Ported from the reference build's workbench toolbar: workspace selection,
 * preset loading, `{ } Format JSON`, `Infer & Compare`, `⚡ Simulate Live
 * Traffic`, the local IndexedDB / cloud sync status, the payload size badge with
 * the 2 MB cap, `Copy PR Summary`, `Copy Markdown`, `Block in CI` and `Export JSON`.
 *
 * Every control is wired to the existing workbench state and export functions —
 * nothing here invents data.
 */

export interface WorkbenchToolbarProps {
  workspaces: readonly Workspace[];
  active: Workspace | null;
  mode: "local" | "cloud";
  onChangeMode: (mode: "local" | "cloud") => void;
  onSelectWorkspace: (id: string) => void;
  onOpenDrawer: () => void;
  onFormatJSON: () => void;
  onAnalyze?:(trigger: HTMLElement | null) => void;
  onAsk?:()=>void;
  onInferAndCompare: () => void;
  streaming: boolean;
  onToggleStreaming: () => void;
  payloadBytes: number;
  onCopyMarkdown: () => void;
  hasDiffResults?: boolean;
  breakingCount?: number;
  onCopyPrSummary?: () => Promise<boolean> | boolean | void;
  onOpenCISetup?: () => void;
  onExportCI: () => void;
  onExportJSON: () => void;
  onShareReview: () => void;
  sharingReview: boolean;
  pending: boolean;
  onLoadExampleDiff: (preset: ExampleDiffPresetId) => void;
  cloudStatus: string | null;
  onSignIn: () => void;
}

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function WorkbenchToolbar({
  workspaces,
  active,
  mode,
  onChangeMode,
  onSelectWorkspace,
  onOpenDrawer,
  onFormatJSON,
  onInferAndCompare, onAsk, onAnalyze,
  streaming,
  onToggleStreaming,
  payloadBytes,
  onCopyMarkdown,
  hasDiffResults = false,
  breakingCount = 0,
  onCopyPrSummary,
  onOpenCISetup,
  onExportCI,
  onExportJSON,
  onShareReview,
  sharingReview,
  pending,
  onLoadExampleDiff,
  cloudStatus,
}: WorkbenchToolbarProps) {
  const overCap = payloadBytes > MAX_IMPORT_BYTES;
  const canUseCloud = Boolean(cloudStatus);
  const checkoutUrl = getProCheckoutUrl();
  const [copiedSummary, setCopiedSummary] = useState(false);

  useEffect(() => {
    if (!copiedSummary) return;
    const timer = window.setTimeout(() => setCopiedSummary(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedSummary]);

  async function handleCopySummary() {
    const result = await onCopyPrSummary?.();
    if (result !== false) setCopiedSummary(true);
  }

  return (
    <div className="dm-toolbar" role="region" aria-label="Workspace tools">
      <div className="dm-tool-group dm-workspace-tools" role="group" aria-label="Workspace">
          <select
            id="preset-selector"
            aria-label="Select workspace"
            value={active?.id ?? ""}
            disabled={workspaces.length === 0}
            onChange={(event) => {
              if (event.target.value === "__drawer__") onOpenDrawer();
              else onSelectWorkspace(event.target.value);
            }}
            className="bg-[#111116] text-white font-mono text-xs px-3 py-1.5 rounded-lg border border-white/[0.12] focus:outline-none focus:border-white/30 max-w-[16rem] truncate"
          >
            {workspaces.length === 0 && <option value="">No workspaces yet</option>}
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name} · {workspace.direction}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenDrawer}
            className="btn-geist-secondary inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-mono text-[#9496A1] hover:text-white"
            title="Browse workspaces, snapshots and samples"
          >
            <FolderOpen size={15} aria-hidden/> Browse
          </button>

      </div>
      <div className="dm-tool-group dm-compare-tools" role="group" aria-label="Compare documents">
        <ControlDisclosure label="Inputs">
          {onAnalyze && <button className="btn-geist-secondary" onClick={(event) => {
            onAnalyze(event.currentTarget.closest("details")?.querySelector("summary") ?? null);
          }}>Contract studio</button>}
          <select
            id="preset-loader"
            value=""
            onChange={(event) => {
              if (event.target.value) onLoadExampleDiff(event.target.value as ExampleDiffPresetId);
            }}
            disabled={pending}
            className="bg-[#111116] text-white font-mono text-xs px-3 py-1.5 rounded-lg border border-white/[0.12] focus:outline-none focus:border-white/30"
            aria-label="Load Example Diff"
          >
            <option value="">Load Example Diff…</option>
            <option value="payment-webhook">Payment Webhook Drift · Breaking</option>
            <option value="order-fulfillment">Order Fulfillment API · Warning + Safe</option>
            <option value="openapi-upgrade">OpenAPI 3.0 Spec Upgrade</option>
          </select>

          <button
            type="button"
            onClick={onFormatJSON}
            title="Pretty-print the baseline and candidate JSON"
            className="btn-geist-secondary px-2.5 py-1.5 rounded-lg text-xs font-mono text-[#9496A1] hover:text-white"
          >
            {"{ }"} Format JSON
          </button>

          <button
            type="button"
            onClick={onToggleStreaming}
            aria-pressed={streaming}
            className="btn-geist-secondary px-3 py-1.5 rounded-lg text-xs font-mono inline-flex items-center gap-1.5"
          >
            <span className={`w-2 h-2 rounded-full ${streaming ? "bg-emerald-400 " : "bg-[#5E606E]"}`} />
            <span>{streaming ? "Streaming live samples…" : "Simulate live traffic"}</span>
          </button>
        </ControlDisclosure>
          <button
            type="button"
            onClick={onInferAndCompare}
            disabled={pending}
            className="btn-geist-primary px-3.5 py-1.5 rounded-lg text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
            <span>Infer &amp; Compare</span>
          </button>
          {onAsk&&<button className="dm-ai-trigger" onClick={onAsk} title="DriftMap Intelligence · Alt+I">Ask AI</button>}

      </div>
      <div className="dm-tool-group dm-cloud-tools" role="group" aria-label="Storage and delivery">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#050507] border border-white/[0.09] font-mono text-[11px] shrink-0" role="group" aria-label="Storage mode">
            <button
              type="button"
              aria-label="Local" title="Local storage"
              onClick={() => onChangeMode("local")}
              aria-pressed={mode === "local"}
              className={`px-2.5 py-1 rounded-md transition-all ${mode === "local" ? "bg-white text-[#030304] font-semibold" : "text-[#9496A1] hover:text-white"}`}
            >
              <HardDrive size={16} aria-hidden/><span>Local</span>
            </button>
            <button
              type="button"
              aria-label="Cloud"
              onClick={() => onChangeMode("cloud")}
              aria-pressed={mode === "cloud"}
              disabled={!canUseCloud}
              title={canUseCloud ? "Store workspaces in your synced cloud account" : "Sign in to use cloud"}
              className={`px-2.5 py-1 rounded-md transition-all disabled:opacity-45 disabled:cursor-not-allowed ${mode === "cloud" ? "bg-white text-[#030304] font-semibold" : "text-[#9496A1] hover:text-white disabled:hover:text-[#9496A1]"}`}
            >
              <Cloud size={16} aria-hidden/><span>Cloud</span>
            </button>
          </div>

        <ControlDisclosure label="Share & export" compact={<Share2 size={16} aria-hidden/>}>
          <Link href="/integrations#stack-heading" className="inline-flex items-center px-2.5 py-1 rounded-md text-xs border border-white/20 hover:text-white">Connectors &amp; CI</Link>
          {!canUseCloud && (
            <Link
              href="/signin"
              className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-mono border border-sky-500/25 bg-sky-500/10 text-sky-300 hover:text-white hover:border-sky-400/50 transition-colors"
            >
              Sign in to use cloud
            </Link>
          )}

          {mode === "cloud" ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono bg-sky-500/10 text-sky-300 border border-sky-500/25 max-w-[16rem] truncate">
              <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
              <span className="truncate">{cloudStatus ? `Cloud · ${cloudStatus}` : "Cloud · not signed in"}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>IndexedDB local</span>
            </span>
          )}

          <span
            title="Total size of both editor payloads against the 2 MB per-document import cap"
            className={`inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-mono border ${
              overCap ? "bg-rose-500/10 text-rose-300 border-rose-500/30" : "bg-white/[0.03] text-[#9496A1] border-white/[0.07]"
            }`}
          >
            {formatBytes(payloadBytes)} / 2.0 MB cap
          </span>

          <a href={checkoutUrl ?? "/#team"} target={checkoutUrl ? "_blank" : undefined} rel={checkoutUrl ? "noopener noreferrer" : undefined} className="btn-geist-secondary rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-sky-200">
            {checkoutUrl ? "Upgrade to Team CI Cloud" : "Team CI Cloud · Early Access"}
          </a>
          {hasDiffResults && (
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className={`btn-geist-secondary px-3 py-1.5 rounded-lg text-xs font-mono inline-flex items-center gap-1.5 transition-colors ${
                copiedSummary ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200" : ""
              }`}
            >
              {copiedSummary ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              )}
              <span>{copiedSummary ? "Copied!" : "Copy PR Summary"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onCopyMarkdown}
            className="btn-geist-secondary px-3 py-1.5 rounded-lg text-xs font-mono inline-flex items-center gap-1.5"
          >
            <svg className="w-3.5 h-3.5 text-sky-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
            <span>Copy Markdown</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenCISetup?.()}
            aria-label={breakingCount > 0 ? `Block ${breakingCount} breaking changes in GitHub CI` : "Block this in GitHub CI"}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono inline-flex items-center gap-1.5 border transition-all ${
              breakingCount > 0
                ? "border-rose-400/55 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25 font-semibold"
                : "btn-geist-secondary border-white/[0.14] text-white hover:border-white/30"
            }`}
          >
            {breakingCount > 0 ? (
              <ShieldAlert className="w-3.5 h-3.5 text-rose-300 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
            )}
            <span>Block in CI</span>
            {breakingCount > 0 && (
              <span className="rounded-full bg-rose-500/30 px-1.5 py-0.5 text-[10px] leading-none text-rose-100">
                {breakingCount}
              </span>
            )}
          </button>

          {mode === "cloud" && cloudStatus && active?.baselineSnapshotId && (
            <button
              type="button"
              onClick={onExportCI}
              disabled={pending}
              className="btn-geist-secondary px-3 py-1.5 rounded-lg text-xs font-mono inline-flex items-center gap-1.5 disabled:opacity-50"
              aria-label="Use this workspace in CI or a GitHub Action"
            >
              <span aria-hidden="true">⇧</span>
              <span>Use in CI / GitHub Action</span>
            </button>
          )}

          <button type="button" onClick={onShareReview} disabled={sharingReview || !active?.baselineSnapshotId || !active.candidateSnapshotId} aria-busy={sharingReview} className="btn-geist-secondary rounded-lg px-3 py-1.5 text-xs font-mono text-sky-200 inline-flex items-center gap-1.5 disabled:opacity-50">
            {sharingReview && <Spinner variant="flow" size={11} />}
            <span>{sharingReview ? "Preparing link…" : "Share Review Link"}</span>
          </button>

          <button
            type="button"
            onClick={onExportJSON}
            className="btn-geist-secondary px-3 py-1.5 rounded-lg text-xs font-mono inline-flex items-center gap-1.5"
          >
            <svg className="w-3.5 h-3.5 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>Export JSON</span>
          </button>
        </ControlDisclosure>
      </div>
    </div>
  );
}
