"use client";

import { Activity, Box, List } from "lucide-react";
import { forwardRef, lazy, Suspense, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import type { ChangeSeverity } from "@/lib/contract/types";
import type { Finding, TimelineRevision } from "@/lib/driftmap/presentation";
import { severityPillClass } from "@/lib/driftmap/rules";
import { FindingPath } from "./finding-path";
import { Sparkline } from "./sparkline";
import type { ContractForceGraphHandle } from "./contract-force-graph";
import { TimelineScrubber } from "./timeline-scrubber";
import { useFloatingRowHighlight } from "./use-floating-row-highlight";
import { ensureGsapCore, gsap, useGSAP } from "@/lib/motion/gsap-config";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";

const ContractForceGraph = lazy(async () => ({
  default: (await import("./contract-force-graph")).ContractForceGraph,
}));

const SEVERITY_TABS: ReadonlyArray<{ key: ChangeSeverity | "all"; label: string; dot: string }> = [
  { key: "all", label: "All", dot: "bg-white" },
  { key: "breaking", label: "Breaking", dot: "bg-rose-400" },
  { key: "warning", label: "Warning", dot: "bg-amber-400" },
  { key: "safe", label: "Safe", dot: "bg-emerald-400" },
  { key: "info", label: "Info", dot: "bg-sky-400" },
];

export interface WorkbenchCenterHandle {
  zoomGraph: (delta: number) => void;
  resetGraph: () => void;
  toggleGraphOrbit: () => void;
  focusRow: (index: number) => void;
}

export const WorkbenchCenter = forwardRef<WorkbenchCenterHandle, {
  findings: readonly Finding[];
  revisions: readonly TimelineRevision[];
  activeRevisionIndex: number;
  onRevisionChange: (index: number) => void;
  candidateVersion: string;
  mode: "table" | "graph";
  onModeChange: (mode: "table" | "graph") => void;
  severity: ChangeSeverity | "all";
  onSeverityChange: (severity: ChangeSeverity | "all") => void;
  query: string;
  onQueryChange: (query: string) => void;
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  focusedPointer?: string | null;
  flashIndex: number;
  recomputing: boolean;
}>(function WorkbenchCenter({
  findings,
  revisions,
  activeRevisionIndex,
  onRevisionChange,
  candidateVersion,
  mode,
  onModeChange,
  severity,
  onSeverityChange,
  query,
  onQueryChange,
  selectedIndex,
  onSelectIndex,
  focusedPointer,
  flashIndex,
  recomputing,
}, ref) {
  const graphRef = useRef<ContractForceGraphHandle>(null);
  const centerWrapRef = useRef<HTMLDivElement>(null);
  const radarSummaryRef = useRef<HTMLDivElement>(null);
  const counts = useMemo(() => {
    const tally = { breaking: 0, warning: 0, safe: 0, info: 0 };
    for (const finding of findings) tally[finding.severity] += 1;
    return tally;
  }, [findings]);

  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    return findings.filter((finding) => {
      if (severity !== "all" && finding.severity !== severity) return false;
      if (!text) return true;
      return `${finding.pointer} ${finding.title} ${finding.ruleId} ${finding.explanation}`.toLowerCase().includes(text);
    });
  }, [findings, severity, query]);

  const radar = useMemo(() => {
    const total = Math.max(findings.length, 1);
    const breaking = Math.round((counts.breaking / total) * 100);
    const warning = Math.round((counts.warning / total) * 100);
    const safe = Math.round((counts.safe / total) * 100);
    const info = Math.round((counts.info / total) * 100);
    return { breaking, warning, safe, info, total: findings.length };
  }, [counts, findings.length]);

  const activeRevision = revisions[activeRevisionIndex] ?? revisions[0] ?? null;

  const { selectedIndex: rowIndex, select, stageRef, highlightRef, rowId } = useFloatingRowHighlight({
    count: filtered.length,
    enabled: mode === "table",
    hidden: filtered.length === 0,
    onSelect: onSelectIndex,
  });

  useImperativeHandle(ref, () => ({
    zoomGraph: (delta) => graphRef.current?.zoom(delta),
    resetGraph: () => graphRef.current?.resetCamera(),
    toggleGraphOrbit: () => graphRef.current?.toggleAutoOrbit(),
    focusRow: (index) => {
      select(index);
      const row = stageRef.current?.querySelector<HTMLElement>(`#${CSS.escape(rowId(index))}`);
      if (row && typeof row.scrollIntoView === "function") {
        row.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    },
  }), [select, stageRef, rowId]);

  // Keep the parent's selection authority: an external change (3D graph click,
  // palette command) moves the floating highlight too.
  useEffect(() => {
    if (selectedIndex !== rowIndex && selectedIndex >= 0 && selectedIndex < filtered.length) select(selectedIndex);
    // `select` is stable per count; re-running on every render would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIndex, filtered.length]);



  // Restrained, usability-first Workbench radar bar and view transitions.
  useGSAP(
    () => {
      if (!radarSummaryRef.current || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
      ensureGsapCore();
      const segs = radarSummaryRef.current.querySelectorAll("span");
      if (segs.length) {
        gsap.fromTo(
          segs,
          { scaleX: 0, transformOrigin: "left center" },
          { scaleX: 1, duration: 0.36, stagger: 0.03, ease: MOTION_EASE.primary, clearProps: "transform" },
        );
      }
    },
    { scope: radarSummaryRef, dependencies: [counts.breaking, counts.warning, counts.safe, counts.info] },
  );

  useGSAP(
    () => {
      if (!centerWrapRef.current || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
      ensureGsapCore();
      const body = centerWrapRef.current.querySelector(":scope > div:nth-child(2)");
      if (body) {
        gsap.fromTo(
          body,
          { opacity: 0.55, y: 4 },
          { opacity: 1, y: 0, duration: 0.2, ease: MOTION_EASE.snappy, clearProps: "transform,opacity" },
        );
      }
    },
    { scope: centerWrapRef, dependencies: [mode] },
  );

  return (
    <div ref={centerWrapRef} id="radar" className="bg-obsidian-950 flex flex-col live-grid-wrapper min-w-0">


      {/* Controls */}
      <div className="radar-controls p-4 bg-obsidian-900 border-b border-white/[0.08] space-y-3.5 relative z-10">
        {revisions.length > 1 && (
          <div className="studio-history p-3 rounded-md bg-obsidian-950 border border-white/[0.08]">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono mb-2">
              <span className="uppercase tracking-wider text-[#9496A1] flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                <span>Revision history</span>
              </span>
              <span className={`font-semibold ${activeRevision?.tone === "breaking" ? "text-rose-300" : activeRevision?.tone === "warning" ? "text-amber-300" : activeRevision?.tone === "safe" ? "text-emerald-300" : "text-sky-300"}`}>
                {activeRevision ? `${activeRevision.version} · ${activeRevision.fingerprint.slice(0, 7)}` : "—"}
              </span>
            </div>
            <TimelineScrubber
              revisions={revisions}
              activeIndex={activeRevisionIndex}
              onChange={onRevisionChange}
              idPrefix="wb"
              compact
              label="Commit timeline scrubber"
            />
          </div>
        )}

        <div className="space-y-2 radar-overview">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="studio-title"><Activity size={17}/> Diff Radar</h2>
            <div className="view-switch inline-flex items-center p-0.5 rounded-lg bg-obsidian-950 border border-white/[0.09] font-mono text-[11px]">
              <button
                type="button"
                onClick={() => onModeChange("table")}
                aria-pressed={mode === "table"}
                className={`px-2.5 py-1 rounded-md transition-all ${mode === "table" ? "bg-white text-[#030304] font-semibold" : "text-[#9496A1] hover:text-white"}`}
              >
                <List size={14}/> Table
              </button>
              <button
                type="button"
                onClick={() => onModeChange("graph")}
                aria-pressed={mode === "graph"}
                className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1 ${mode === "graph" ? "bg-white text-[#030304] font-semibold" : "text-[#9496A1] hover:text-white"}`}
              >
                <Box size={14}/> 3D graph
              </button>
            </div>
          </div>

          <div ref={radarSummaryRef} className="radar-summary w-full h-2 rounded-full bg-obsidian-800 border border-white/[0.07] overflow-hidden flex gap-0.5 p-0.5" role="img" aria-label={`Diff radar: ${radar.breaking}% breaking, ${radar.warning}% warning, ${radar.safe}% safe, ${radar.info}% info`}>
            <span className="h-full bg-rose-500 rounded-l-full transition-all duration-500" style={{ flex: counts.breaking }} />
            <span className="h-full bg-amber-400 transition-all duration-500" style={{ flex: counts.warning }} />
            <span className="h-full bg-emerald-400 transition-all duration-500" style={{ flex: counts.safe }} />
            <span className="h-full bg-sky-400 rounded-r-full transition-all duration-500" style={{ flex: counts.info }} />
          </div>
        </div>

        {/* Severity filter tabs */}
        <div className="radar-filters" role="group" aria-label="Filter findings by severity">
          {SEVERITY_TABS.map((tab) => {
            const count = tab.key === "all" ? findings.length : counts[tab.key];
            const active = severity === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSeverityChange(tab.key)}
                aria-pressed={active}
                disabled={count === 0 && tab.key !== "all"}
                className={`px-2.5 py-1 rounded-lg font-mono text-xs inline-flex items-center gap-1.5 transition-all disabled:opacity-40 ${
                  active ? "bg-white text-[#030304] font-semibold" : "bg-obsidian-800 text-[#9496A1] hover:text-white border border-white/[0.07]"
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${tab.dot}`} />
                <span>{tab.label}</span>
                <span className="opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        {/* Path search */}
        <div className="relative">
          <svg className="w-3.5 h-3.5 text-[var(--dm-secondary)] absolute left-3 top-1/2 -translate-y-1/2" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <label className="sr-only" htmlFor="path-search-input">Filter by JSON pointer path</label>
          <input
            id="path-search-input"
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search paths or rules…"
            className="w-full pl-9 pr-20 py-1.5 rounded-lg bg-obsidian-800 border border-white/[0.08] focus:border-white/25 focus:outline-none font-mono text-xs text-white placeholder-[#5E606E]"
          />
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono text-[var(--dm-secondary)]">↑↓ / JK</span>
        </div>

        {recomputing && (
          <p className="text-[11px] font-mono text-sky-300" role="status">Recomputing from the debounced draft…</p>
        )}
      </div>

      {/* Table grid view */}
      {mode === "table" && <div className="flex-1 flex flex-col">
        <div className="radar-columns grid grid-cols-12 px-4 py-2 text-[11px] font-mono uppercase tracking-wider text-[var(--dm-secondary)] border-b border-white/[0.06] bg-[#08080B] relative z-10">
          <div className="col-span-5">Path</div>
          <div className="col-span-4">Classification</div>
          <div className="col-span-3 text-right">Type shift</div>
        </div>

        <div className="relative overflow-y-auto max-h-[520px]" ref={stageRef} role="listbox" tabIndex={0} aria-activedescendant={filtered[rowIndex] ? rowId(rowIndex) : undefined} aria-label="Contract drift findings">
          <div ref={highlightRef} className="floating-row-highlight" aria-hidden="true" />
          <div className="divide-y divide-white/[0.05] relative z-10">
            {filtered.length === 0 ? (
              <p role="status" className="graph-empty">
                {findings.length ? "No matches. Try another path or severity." : "No findings to inspect."}
              </p>
            ) : (
              filtered.map((finding, index) => (
                <div
                  key={finding.id}
                  id={rowId(index)}
                  role="option"
                  aria-selected={index === rowIndex}
                  data-level={finding.severity}
                  data-pointer={finding.pointer}
                  data-permalink-focused={focusedPointer === finding.pointer ? "true" : undefined}
                  tabIndex={-1}
                  onClick={() => select(index)}
                  className={`grid grid-cols-12 items-center px-4 py-3 font-mono text-xs cursor-pointer transition-colors ${
                    focusedPointer === finding.pointer ? "bg-sky-500/[0.06] ring-1 ring-inset ring-sky-400/35" : ""
                  } ${index === flashIndex ? `flash-${finding.severity}` : ""}`}
                >
                  <div className="col-span-5 pr-2 flex items-center justify-between gap-2 min-w-0">
                    <FindingPath pointer={finding.pointer}/>
                    <Sparkline points={finding.sparkPoints} severity={finding.severity} />
                  </div>
                  <div className="col-span-4 min-w-0">
                    <span className={`drift-kind ${severityPillClass(finding.severity)} px-2 py-0.5 rounded text-[11px] font-medium inline-block truncate max-w-full`}>
                      {finding.driftLabel}
                    </span>
                  </div>
                  <div className="col-span-3 text-right text-[11px] text-[#9496A1] flex items-center justify-end gap-1 min-w-0">
                    <span className="text-white/70 truncate">{finding.fromType}</span>
                    <span className="text-white/30" aria-hidden="true">→</span>
                    <span className="text-white truncate">{finding.toType}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>}

      {mode === "graph" && (
        <Suspense fallback={<p className="graph-empty" role="status">Loading contract graph…</p>}>
          <ContractForceGraph ref={graphRef} findings={filtered}
            selected={filtered[rowIndex] ? rowIndex : 0} onSelectFinding={select}/>
        </Suspense>
      )}

      <p className="sr-only" aria-live="polite">
        Showing {filtered.length} of {findings.length} findings for revision {candidateVersion}.
      </p>
    </div>
  );
});
