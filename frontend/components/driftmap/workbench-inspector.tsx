"use client";

import { FindingPath } from "./finding-path";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Check, Link2, ScanLine } from "lucide-react";
import { astDiffInputFor, buildSplitAstDiffHTML } from "@/lib/driftmap/ast-diff";
import { presencePercent, type Finding } from "@/lib/driftmap/presentation";
import { severityPillClass } from "@/lib/driftmap/rules";
import { stringFormatLabel } from "@/lib/contract/formats";
import { ensureGsapCore, gsap, useGSAP } from "@/lib/motion/gsap-config";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";

/**
 * Deep finding inspector (right column).
 *
 * Ported from the reference build's `renderWorkbenchInspector`: the compatibility
 * rule citation, the Split JSON AST Diff slice, the baseline and candidate
 * contract summaries with observed values, the sample-frequency readout and the
 * consumer-impact explanation.
 */
export function WorkbenchInspector({
  finding,onAsk,
  candidateVersion,
  index,
  total,
  onCopyReport,
  onCopyPath,
  onCopyPermalink,
  isPermalinkFocused = false,
  inspectorRef,
}: {
  onAsk?:(ask:string)=>void;
  finding: Finding | null;
  candidateVersion: string;
  index: number;
  total: number;
  onCopyReport: () => void;
  onCopyPath: (pointer: string) => void;
  onCopyPermalink?: (pointer: string) => Promise<boolean> | boolean | void;
  isPermalinkFocused?: boolean;
  inspectorRef?: RefObject<HTMLDivElement | null>;
}) {
  const [copiedPermalink, setCopiedPermalink] = useState(false);
  const detailsRef = useRef<HTMLDivElement>(null);
  const astHtml = useMemo(
    () => (finding ? buildSplitAstDiffHTML(astDiffInputFor(finding.change, candidateVersion)) : ""),
    [finding, candidateVersion],
  );

  useGSAP(
    () => {
      if (!finding || !detailsRef.current || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
      ensureGsapCore();
      gsap.fromTo(
        detailsRef.current,
        { opacity: 0.65, y: 3 },
        { opacity: 1, y: 0, duration: 0.16, ease: MOTION_EASE.snappy, clearProps: "transform,opacity" },
      );
    },
    { dependencies: [finding?.id] },
  );

  useEffect(() => {
    setCopiedPermalink(false);
  }, [finding?.pointer]);

  useEffect(() => {
    if (!copiedPermalink) return;
    const timer = window.setTimeout(() => setCopiedPermalink(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedPermalink]);

  async function handleCopyPermalink(pointer: string) {
    const result = await onCopyPermalink?.(pointer);
    if (result !== false) setCopiedPermalink(true);
  }

  if (!finding) {
    return (
      <div id="workbench-inspector" ref={inspectorRef} className="bg-obsidian-900 p-5 flex flex-col justify-between min-w-0">
        <div>
          <h2 className="studio-title"><ScanLine size={17}/> Finding Inspector</h2>
          <p className="mt-2 text-xs font-mono text-[var(--dm-secondary)] leading-relaxed">
            Select a change in the table or graph to see its impact on consumers.
          </p>
        </div>
      </div>
    );
  }

  const percent = presencePercent(finding);

  return (
    <div
      id="workbench-inspector"
      ref={inspectorRef}
      data-permalink-focused={isPermalinkFocused ? "true" : undefined}
      className={`bg-obsidian-900 p-5 flex flex-col justify-between min-w-0 transition-shadow ${
        isPermalinkFocused ? "ring-1 ring-inset ring-sky-400/45 " : ""
      }`}
    >
      <div ref={detailsRef} className="finding-details">
        {onAsk&&<details className="dm-ai-options"><summary>Ask AI about this finding</summary>
        {["Explain this change",...(finding.severity==="breaking"?["Why is this breaking?"]:[]),"Who could be affected?","Suggest a compatible fix","Generate migration steps","Generate regression tests","Explain in simple English"].map(q=><button key={q} onClick={()=>onAsk(q)}>{q}</button>)}</details>}
        <div className="pb-3 border-b border-white/[0.08]">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="studio-title"><ScanLine size={17}/> Finding Inspector</h2>
              {isPermalinkFocused && (
                <span className="rounded-full border border-sky-400/35 bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9px] text-sky-200">
                  Linked path
                </span>
              )}
            </div>
            <span className={`${severityPillClass(finding.severity)} px-2 py-0.5 rounded text-[11px] font-mono shrink-0`}>
              {finding.severity.toUpperCase()}
            </span>
          </div>
          <div className="text-base font-semibold text-white"><FindingPath pointer={finding.pointer}/></div>
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onCopyPath(finding.pointer)}
              className="text-[11px] font-mono text-[#9496A1] hover:text-white transition-colors"
            >
              Copy path
            </button>
            <button
              type="button"
              onClick={() => void handleCopyPermalink(finding.pointer)}
              aria-label="Copy link to this change"
              title="Copy link to this change"
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                copiedPermalink
                  ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
                  : "border-white/[0.1] bg-white/[0.03] text-[#9496A1] hover:border-white/25 hover:text-white"
              }`}
            >
              {copiedPermalink ? (
                <Check className="w-3 h-3 text-emerald-300" aria-hidden="true" />
              ) : (
                <Link2 className="w-3 h-3" aria-hidden="true" />
              )}
              <span>{copiedPermalink ? "Copied!" : "Copy link"}</span>
            </button>
          </div>
        </div>

        <div className="finding-impact" data-level={finding.severity}>
          <div className="font-medium text-white mb-1">Consumer impact</div>
          <p className="text-xs text-[#9496A1] leading-relaxed mb-2">{finding.explanation}</p>
          {finding.ruleExplanation !== finding.explanation && <p>{finding.ruleExplanation}</p>}
        </div>
        <div className="finding-rule font-mono text-xs">
          <div className="text-[11px] text-[var(--dm-secondary)] uppercase mb-0.5">Compatibility rule</div>
          <div className="text-white font-medium break-all">{finding.ruleId}</div>
          <div className="text-[11px] text-[var(--dm-secondary)] mt-1">{finding.title}</div>
        </div>

        {/* `astHtml` is built by `buildSplitAstDiffHTML`, which escapes every
            interpolated pointer segment and example value. */}
        <div dangerouslySetInnerHTML={{ __html: astHtml }} />

        <div className="finding-evidence font-mono text-xs">
          <div className="p-2.5 rounded-md bg-obsidian-950 border border-white/[0.07]">
            <div className="text-[11px] text-[var(--dm-secondary)] uppercase mb-0.5">Baseline contract (v1)</div>
            <div className="text-white font-medium">{finding.baseSummary}</div>
            <div className="text-[11px] text-[#9496A1] mt-0.5 break-all">
              Observed: <code className="text-emerald-300">{finding.baseSample ?? "no sample recorded"}</code>
            </div>
          </div>

          <div className="p-2.5 rounded-md bg-obsidian-950 border border-white/[0.07]">
            <div className="text-[11px] text-[var(--dm-secondary)] uppercase mb-0.5">Candidate contract ({candidateVersion})</div>
            <div className="text-white font-medium">{finding.candSummary}</div>
            <div className="text-[11px] text-[#9496A1] mt-0.5 break-all">
              Observed: <code className="text-amber-300">{finding.candSample ?? "no sample recorded"}</code>
            </div>
            <div className="mt-1.5 pt-1.5 border-t border-white/[0.05] flex items-center justify-between text-[11px] text-[#9496A1]">
              <span>{finding.hasSampleEvidence ? (finding.evidenceUnit === "items" ? "Item frequency" : "Sample frequency") : "Evidence source"}</span>
              <span className="text-white">{finding.hasSampleEvidence ? `${percent}%` : "declared"}</span>
            </div>
          </div>

          {(finding.fromFormat || finding.toFormat) && (
            <div className="p-2.5 rounded-md bg-obsidian-950 border border-white/[0.07] flex items-center justify-between gap-2 text-[11px] text-[#9496A1]">
              <span className="uppercase">Detected string format</span>
              <span className="text-white text-right">{stringFormatLabel(finding.fromFormat)} → {stringFormatLabel(finding.toFormat)}</span>
            </div>
          )}
        </div>


      </div>

      <div className="pt-3 mt-3 border-t border-white/[0.08] space-y-2">
        <p className="text-[11px] font-mono text-[var(--dm-secondary)] text-center">Finding {index + 1} of {total}</p>
        <button
          type="button"
          onClick={onCopyReport}
          className="btn-geist-secondary w-full py-2 rounded-lg text-xs font-mono flex items-center justify-center gap-2"
        >
          <span>Copy PR Markdown report</span>
        </button>
      </div>
    </div>
  );
}
