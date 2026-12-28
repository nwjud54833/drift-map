"use client";

import { useEntrance } from "@/lib/motion/native";
import { useCallback, useMemo, useRef, useState } from "react";
import { Activity, AlertOctagon, CheckCircle2, GitCompare, ShieldAlert } from "lucide-react";
import { useMotion, observeNearViewport } from "@/lib/motion/use-motion";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";
import type { ContractDirection } from "@/lib/contract/types";
import type { compareExample } from "@/lib/workbench/landing-comparison";

type Result = ReturnType<typeof compareExample>;
export type ApiFlowExample = {
  name: string;
  direction: ContractDirection;
  before: string;
  after: string;
  result: Result;
};

type SeverityFilter = "all" | "breaking" | "warning" | "safe" | "info";
const SEVERITIES = ["breaking", "warning", "safe", "info"] as const;

const PIPELINE_PATHS = [
  "M 190 48 C 235 48, 255 48, 300 48",
  "M 490 48 C 535 48, 555 48, 600 48",
  "M 790 48 C 835 48, 855 48, 900 48",
];

function colorForLevel(level: string) {
  if (level === "breaking") return "#ff5965";
  if (level === "warning") return "#ffb020";
  if (level === "safe") return "#00e676";
  return "#c0c0c0";
}

function connectorCurve(rowIndex: number, total: number): string {
  const step = 54;
  const y = rowIndex * step + step / 2;
  const center = ((total - 1) * step + step) / 2;
  const pull = (y - center) * 0.12;
  return `M 0 ${y} C 42 ${y}, 82 ${y - pull}, 124 ${y}`;
}

/**
 * Interactive API Flow Visualization powered by real DriftMap comparison output.
 *
 * Demonstrates:
 * - Requests & contract artifacts flowing across Baseline -> Engine -> Candidate -> Impact.
 * - Side-by-side old (v1) and new (v2) API schema fields linked by dependency arcs.
 * - Breaking changes in red, compatible changes in green, warnings in amber.
 * - GSAP MotionPathPlugin data pulses, ScrollTrigger entrance, and Flip row transitions.
 */
export function ApiFlowDiagram({ examples }: { examples: ApiFlowExample[] }) {
  const rootRef = useRef<HTMLElement>(null);
  const rowsWrapRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const pulseRef = useRef<SVGCircleElement>(null);
  const enteredViewportRef = useRef(false);

  const [presetIndex, setPresetIndex] = useState(0);
  const [filter, setFilter] = useState<SeverityFilter>("all");
  const [selectedId, setSelectedId] = useState<string>(examples[0]?.result.findings[0]?.id ?? "");

  const current = examples[presetIndex] ?? examples[0];
  const findings = useMemo(() => current?.result.findings ?? [], [current]);
  const summary = current?.result.summary ?? { breaking: 0, warning: 0, safe: 0, info: 0 };
  const visible = useMemo(
    () => findings.filter((f) => filter === "all" || f.severity === filter).slice(0, 6),
    [findings, filter],
  );
  const selected = visible.find((f) => f.id === selectedId) ?? visible[0] ?? findings[0] ?? null;
  const hasBreaking = summary.breaking > 0;
  const svgHeight = Math.max(visible.length, 1) * 54;

  const fireConnectorPulse = useCallback(async (rowIndex: number, severity: string) => {
    if (typeof window === "undefined" || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
    const dot = pulseRef.current;
    const pathEl = rootRef.current?.querySelector<SVGPathElement>(`#api-link-${rowIndex}`);
    if (!dot || !pathEl) return;

    const { gsap, loadMotionPath } = await import("@/lib/motion/gsap-config");
    await loadMotionPath();
    if (!pulseRef.current) return;
    gsap.killTweensOf(dot);
    gsap.set(dot, { fill: colorForLevel(severity), opacity: 0 });
    gsap.to(dot, {
      duration: 0.72,
      ease: "power2.inOut",
      motionPath: {
        path: pathEl,
        align: pathEl,
        alignOrigin: [0.5, 0.5],
      },
      keyframes: [
        { opacity: 0, duration: 0.06 },
        { opacity: 1, duration: 0.14 },
        { opacity: 1, duration: 0.36 },
        { opacity: 0, duration: 0.16 },
      ],
    });
  }, []);

  const transitionWithFlip = useCallback(async (apply: () => void) => {
    const container = rowsWrapRef.current;
    if (!container || typeof window === "undefined" || window.matchMedia(MOTION_MEDIA.reduced).matches) {
      apply();
      return;
    }
    const Flip = await import("@/lib/motion/gsap-config").then(m => m.loadFlip()).catch(() => null);
    if (!Flip || !container.isConnected) { apply(); return; }
    const items = container.querySelectorAll(".api-flow-field");
    const state = items.length ? Flip.getState(items) : null;
    apply();
    if (state) {
      requestAnimationFrame(() => {
        if (!rowsWrapRef.current) return;
        const nextItems = rowsWrapRef.current.querySelectorAll(".api-flow-field");
        if (nextItems.length) {
          Flip.from(state, {
            targets: nextItems,
            duration: 0.34,
            ease: MOTION_EASE.primary,
            absolute: false,
            simple: true,
            fade: true,
          });
        }
      });
    }
  }, []);

  const handlePreset = (idx: number) => {
    if (idx === presetIndex) return;
    void transitionWithFlip(() => {
      setPresetIndex(idx);
      setFilter("all");
      setSelectedId(examples[idx]?.result.findings[0]?.id ?? "");
    });
  };

  const handleFilter = (next: SeverityFilter) => {
    if (next === filter) return;
    void transitionWithFlip(() => {
      setFilter(next);
      const firstMatch = findings.find((f) => next === "all" || f.severity === next);
      if (firstMatch) setSelectedId(firstMatch.id);
    });
  };

  const handleSelectRow = (id: string, index: number, severity: string) => {
    setSelectedId(id);
    void fireConnectorPulse(index, severity).catch(() => {});
  };

  // Subtle fade-in whenever the active finding explanation updates.
  useEntrance(detailRef, [selected?.id, presetIndex].join(":"), { opacity: .55, transform: "translateY(4px)" }, 240, true, true);

  // Entrance & ambient pipeline pulse loop via ScrollTrigger + MotionPathPlugin.
  useMotion(
    ({ gsap, loadMotionPath, loadScrollTrigger, scheduleScrollTriggerRefresh }) => {
      const root = rootRef.current;
      if (!root) return;

      let active = true;
      let mm: gsap.MatchMedia | null = null;

      const init = () => {
        enteredViewportRef.current = true;
        void Promise.all([loadScrollTrigger(), loadMotionPath()]).then(([ScrollTrigger]) => {
          if (!active || !rootRef.current) return;
          mm = gsap.matchMedia(rootRef.current);
          mm.add(
            {
              motionOk: MOTION_MEDIA.allowed,
              isDesktop: MOTION_MEDIA.desktop,
            },
            (ctx) => {
              if (!ctx.conditions?.motionOk) return;
              const desktop = Boolean(ctx.conditions?.isDesktop);

              const introTl = gsap.timeline({
                scrollTrigger: {
                  trigger: root,
                  start: "top 84%",
                  once: true,
                },
              });

              introTl
                .from(".api-flow-head > *", {
                  y: 16,
                  opacity: 0,
                  duration: 0.48,
                  stagger: 0.06,
                  ease: MOTION_EASE.primary,
                  clearProps: "transform,opacity",
                })
                .from(
                  ".api-flow-frame",
                  {
                    y: 22,
                    opacity: 0,
                    duration: 0.56,
                    ease: MOTION_EASE.primary,
                    clearProps: "transform,opacity",
                  },
                  "-=0.3",
                )
                .from(
                  ".api-flow-node",
                  {
                    y: 10,
                    opacity: 0,
                    duration: 0.36,
                    stagger: 0.06,
                    ease: MOTION_EASE.primary,
                    clearProps: "transform,opacity",
                  },
                  "-=0.34",
                );

              scheduleScrollTriggerRefresh(ScrollTrigger);

              if (!desktop) return;

              const pulseConfigs = [
                { id: "[data-pipe-pulse='0']", path: "#api-pipe-0", delay: 0.2 },
                { id: "[data-pipe-pulse='1']", path: "#api-pipe-1", delay: 1.0 },
                { id: "[data-pipe-pulse='2']", path: "#api-pipe-2", delay: 1.8 },
              ];

              pulseConfigs.forEach(({ id, path, delay }) => {
                const dot = root.querySelector(id);
                if (!dot) return;
                gsap.to(dot, {
                  duration: 2.3,
                  delay,
                  repeat: -1,
                  repeatDelay: 0.9,
                  ease: "power1.inOut",
                  motionPath: { path, align: path, alignOrigin: [0.5, 0.5] },
                  keyframes: [
                    { opacity: 0, duration: 0.1 },
                    { opacity: 0.95, duration: 0.2 },
                    { opacity: 0.95, duration: 1.65 },
                    { opacity: 0, duration: 0.35 },
                  ],
                  scrollTrigger: {
                    trigger: root,
                    start: "top bottom",
                    end: "bottom top",
                    toggleActions: "play pause resume pause",
                  },
                });
              });
            },
          );
        }).catch(() => mm?.revert());
      };

      const stopObserve = observeNearViewport(root, init, "360px 0px");

      return () => {
        active = false;
        stopObserve();
        mm?.revert();
      };
    },
  );

  // Subtle draw-in for visible connector paths when preset or filter changes.
  useMotion(
    ({ gsap }) => {
      const root = rootRef.current;
      if (!root || !enteredViewportRef.current || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
      const links = root.querySelectorAll<SVGPathElement>(".api-flow-link");
      const tweens = Array.from(links, (path, i) => {
        const len = path.getTotalLength();
        return gsap.fromTo(
          path,
          { strokeDasharray: len, strokeDashoffset: len },
          {
            strokeDashoffset: 0,
            duration: 0.42,
            delay: i * 0.04,
            ease: "power2.out",
            clearProps: "strokeDasharray,strokeDashoffset",
          },
        );
      });
      return () => tweens.forEach(tween => tween.revert());
    },
    [presetIndex, filter].join(":"),
  );

  return (
    <section
      ref={rootRef}
      id="api-flow"
      className="api-flow-section"
      aria-labelledby="api-flow-heading"
    >
      <div className="api-flow-head">
        <div>
          <div className="atlas-label">
            <GitCompare size={15} aria-hidden /> Contract pipeline
          </div>
          <h2 id="api-flow-heading">
            Trace a change<br />through the pipeline.
          </h2>
          <p>
            Select any example below to inspect real output from DriftMap&apos;s inference engine.
            Old and new fields align side by side so breaking removals stand out in red and
            compatible additions read in green.
          </p>
        </div>

        <div className="api-flow-controls" role="group" aria-label="API flow examples">
          {examples.map((ex, i) => (
            <button
              key={ex.name}
              type="button"
              className="api-flow-preset-btn"
              aria-pressed={i === presetIndex}
              onClick={() => handlePreset(i)}
            >
              {ex.name}
            </button>
          ))}
        </div>
      </div>

      <div className="api-flow-frame">
        <div className="api-flow-pipeline">
          <svg
            className="api-flow-pipeline-svg"
            viewBox="0 0 1100 96"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {PIPELINE_PATHS.map((d, i) => (
              <path
                key={d}
                id={`api-pipe-${i}`}
                d={d}
                fill="none"
                stroke={
                  i === 2
                    ? hasBreaking
                      ? "rgb(255 89 101 / 42%)"
                      : "rgb(0 230 118 / 38%)"
                    : "rgb(229 229 229 / 22%)"
                }
                strokeWidth="1.25"
                strokeDasharray="4 6"
              />
            ))}
            <circle className="api-flow-pulse" data-pipe-pulse="0" cx="190" cy="48" r="3" fill="#e5e5e5" opacity="0" />
            <circle className="api-flow-pulse" data-pipe-pulse="1" cx="490" cy="48" r="3" fill="#c0c0c0" opacity="0" />
            <circle
              className="api-flow-pulse"
              data-pipe-pulse="2"
              cx="790"
              cy="48"
              r="3.2"
              fill={hasBreaking ? "#ff5965" : "#00e676"}
              opacity="0"
            />
          </svg>

          <div className="api-flow-node">
            <span className="api-flow-node-tag">01 / Source</span>
            <strong>Baseline (v1)</strong>
            <small>{current?.result.samples ?? 0} samples · {current?.direction}</small>
          </div>

          <div className="api-flow-node api-flow-node-active">
            <span className="api-flow-node-tag">02 / Engine</span>
            <strong>Infer &amp; Match</strong>
            <small>{current?.result.paths ?? 0} JSON pointers</small>
          </div>

          <div className="api-flow-node">
            <span className="api-flow-node-tag">03 / Target</span>
            <strong>Candidate (v2)</strong>
            <small>{findings.length} changes detected</small>
          </div>

          <div className={`api-flow-node ${hasBreaking ? "api-flow-node-breaking" : "api-flow-node-safe"}`}>
            <span className="api-flow-node-tag">04 / Gate</span>
            <strong>{hasBreaking ? "Breaking drift" : "Compatible"}</strong>
            <small data-level={hasBreaking ? "breaking" : "safe"}>
              {hasBreaking ? `${summary.breaking} breaking finding${summary.breaking === 1 ? "" : "s"}` : "0 breaking findings"}
            </small>
          </div>
        </div>

        <div className="api-flow-filterbar">
          <div className="api-flow-filters" role="group" aria-label="Filter visualized changes">
            <button
              type="button"
              className="api-flow-filter-btn"
              aria-pressed={filter === "all"}
              onClick={() => handleFilter("all")}
            >
              All <span>{findings.length}</span>
            </button>
            {SEVERITIES.filter((lvl) => summary[lvl] > 0).map((lvl) => (
              <button
                key={lvl}
                type="button"
                className="api-flow-filter-btn"
                aria-pressed={filter === lvl}
                onClick={() => handleFilter(lvl)}
              >
                <span className="api-flow-dot" data-level={lvl} aria-hidden />
                {lvl} <span>{summary[lvl]}</span>
              </button>
            ))}
          </div>
          <span className="api-flow-badge" data-level={hasBreaking ? "breaking" : "safe"}>
            {hasBreaking ? <ShieldAlert size={14} aria-hidden /> : <CheckCircle2 size={14} aria-hidden />}
            {hasBreaking ? "Red = breaking change" : "Green = compatible change"}
          </span>
        </div>

        <div ref={rowsWrapRef} className="api-flow-schema-grid">
          <div className="api-flow-schema-col">
            <div className="api-flow-col-head">
              <span>Old Schema · v1</span>
              <span>Baseline</span>
            </div>
            <div className="api-flow-row-list">
              {visible.map((f, i) => (
                <button
                  key={`before-${f.id}`}
                  type="button"
                  data-level={f.severity}
                  aria-pressed={selected?.id === f.id}
                  className="api-flow-field"
                  onClick={() => handleSelectRow(f.id, i, f.severity)}
                >
                  <code className="api-flow-pointer">{f.pointer || "/"}</code>
                  <span className="api-flow-type">{f.before}</span>
                </button>
              ))}
              {visible.length === 0 && (
                <div className="api-flow-field">
                  <span className="api-flow-type">No matching fields.</span>
                </div>
              )}
            </div>
          </div>

          <div className="api-flow-connector-rail" aria-hidden="true">
            <svg
              className="api-flow-connector-svg"
              viewBox={`0 0 124 ${svgHeight}`}
              preserveAspectRatio="none"
            >
              {visible.map((f, i) => (
                <path
                  key={`link-${f.id}`}
                  id={`api-link-${i}`}
                  data-level={f.severity}
                  className={`api-flow-link ${selected?.id === f.id ? "is-active" : ""}`}
                  d={connectorCurve(i, visible.length)}
                />
              ))}
              <circle ref={pulseRef} className="api-flow-pulse" cx="0" cy="0" r="3.4" opacity="0" fill="#e5e5e5" />
            </svg>
          </div>

          <div className="api-flow-schema-col">
            <div className="api-flow-col-head">
              <span>New Schema · v2</span>
              <span>Candidate</span>
            </div>
            <div className="api-flow-row-list">
              {visible.map((f, i) => (
                <button
                  key={`after-${f.id}`}
                  type="button"
                  data-level={f.severity}
                  aria-pressed={selected?.id === f.id}
                  className="api-flow-field"
                  onClick={() => handleSelectRow(f.id, i, f.severity)}
                >
                  <code className="api-flow-pointer">{f.pointer || "/"}</code>
                  <span className="api-flow-type">{f.after}</span>
                </button>
              ))}
              {visible.length === 0 && (
                <div className="api-flow-field">
                  <span className="api-flow-type">No matching fields.</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div ref={detailRef} className="api-flow-detail" aria-live="polite">
          {selected ? (
            <>
              <div>
                <div className="flex items-center gap-2 mb-1">
                  {selected.severity === "breaking" ? (
                    <AlertOctagon size={14} data-level="breaking" aria-hidden />
                  ) : (
                    <Activity size={14} data-level={selected.severity} aria-hidden />
                  )}
                  <code>{selected.pointer || "/"}</code>
                  <span className="api-flow-detail-meta" data-level={selected.severity}>
                    {selected.severity} · {selected.before} → {selected.after}
                  </span>
                </div>
                <p>{selected.explanation}</p>
              </div>
              <span className="api-flow-detail-meta">Real output from DriftMap&apos;s local diff engine</span>
            </>
          ) : (
            <p>Select a schema path above to inspect its compatibility impact.</p>
          )}
        </div>
      </div>
    </section>
  );
}
