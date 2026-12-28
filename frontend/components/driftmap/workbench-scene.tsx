"use client";

import { enter } from "@/lib/motion/native";
import { HeroFlowLines } from "@/components/motion/hero-flow-lines";
import { SilverNet } from "@/components/motion/silver-net";
import { useEffect, useRef, useState } from "react";
import { Activity, ArrowDown, ArrowRight, Braces, GitPullRequest, Play, ScanLine } from "lucide-react";
import Link from "next/link";
import { ContractTerrain, tracePoint } from "./contract-terrain";
import { useMotion } from "@/lib/motion/use-motion";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";
import { useSpatialUIStore } from "@/stores/spatial-ui-store";
import type { ContractDirection } from "@/lib/contract/types";
import type { compareExample } from "@/lib/workbench/landing-comparison";

type Result = ReturnType<typeof compareExample>;
type Example = { name: string; direction: ContractDirection; before: string; after: string; result: Result };
const levels = ["breaking", "warning", "safe", "info"] as const;

function SampleEditor({ side, value, onChange }: { side: string; value: string; onChange: (value: string) => void }) {
  return <label className="stage-editor">
    <span className="stage-editor-head"><i />{side}<small>JSON</small></span>
    <textarea wrap="off" aria-label={side + " example JSON"} spellCheck={false} value={value} onChange={e => onChange(e.target.value)} />
  </label>;
}

export function WorkbenchScene({ examples }: { examples: Example[] }) {
  const [index, setIndex] = useState(0);
  const example = examples[index];
  const [before, setBefore] = useState(example.before);
  const [after, setAfter] = useState(example.after);
  const [result, setResult] = useState(example.result);
  const [selected, select] = useState(0);
  const [filter, setFilter] = useState("all");
  const [message, setMessage] = useState("");
  const generation = useRef(0);
  const sceneRootRef = useRef<HTMLDivElement>(null);
  const meterRef = useRef<HTMLDivElement>(null);
  const evidenceRef = useRef<HTMLDivElement>(null);
  const inspectorRef = useRef<HTMLDivElement>(null);
  const setMode = useSpatialUIStore(state => state.setCenterMode);
  const finding = result.findings[selected];
  const [dirty, setDirty] = useState(false);
  function edit(side: "before" | "after", value: string) {
    generation.current++;
    setDirty(true);
    setMessage("Run the comparison to refresh results.");
    if (side === "before") setBefore(value);
    else setAfter(value);
  }
  function choose(i: number) {
    generation.current++;
    setDirty(false); setIndex(i); setBefore(examples[i].before); setAfter(examples[i].after);
    setResult(examples[i].result); select(0); setFilter("all"); setMessage("");
  }
  async function compare() {
    const request = ++generation.current;
    try {
      const { compareExample } = await import("@/lib/workbench/landing-comparison");
      if (generation.current !== request) return;
      const next = compareExample(before, after, example.direction);
      setDirty(false); setResult(next); select(0); setFilter("all"); setMessage("Comparison complete.");
    } catch (error) {
      if (generation.current === request) setMessage(error instanceof Error ? error.message : "Unable to compare these samples.");
    }
  }
  async function copyMarkdown() {
    const request = generation.current;
    try {
      await navigator.clipboard.writeText(result.markdown);
      if (request === generation.current) setMessage("Markdown copied.");
    } catch {
      if (request === generation.current) setMessage("Clipboard unavailable. Check browser permissions.");
    }
  }

  const blocked = result.summary.breaking > 0;
  const pins = dirty ? [] : result.findings.filter(f => f.severity === "breaking").slice(0,2);

  // Hero cinematic entrance timeline: SplitText masked headline, sequential
  // subtitle/CTA entrance, subtle silver gradient drift, and ScrollTrigger
  // entrance/parallax for the terrain and interactive workbench stage.
  useMotion(
    ({ gsap, loadScrollTrigger, loadSplitText, scheduleScrollTriggerRefresh }) => {
      const root = sceneRootRef.current;
      if (!root) return;

      let active = true;
      let mm: gsap.MatchMedia | null = null;


      const run = async () => {
        const [SplitText, ScrollTrigger] = await Promise.all([
          loadSplitText(),
          loadScrollTrigger(),
        ]);
        if (!active || !sceneRootRef.current) return;

        mm = gsap.matchMedia(sceneRootRef.current);
        mm.add(
          {
            motionOk: MOTION_MEDIA.allowed,
            isDesktop: MOTION_MEDIA.desktop,
            isMobile: MOTION_MEDIA.mobile,
          },
          (ctx) => {
            if (!ctx.conditions?.motionOk) return;
            const desktop = Boolean(ctx.conditions?.isDesktop);
            const heading = root.querySelector<HTMLElement>("[data-hero-heading]");
            const label = root.querySelector<HTMLElement>("[data-hero-label]");
            const sub = root.querySelector<HTMLElement>("[data-hero-sub]");
            const actions = root.querySelectorAll<HTMLElement>("[data-hero-actions] > *");
            const pinsEls = root.querySelectorAll<HTMLElement>(".map-pin");
            const accentLine = root.querySelector<HTMLElement>(".hero-accent-line");
            const silverAmbient = root.querySelector<HTMLElement>(".hero-silver-ambient");
            const modelWrap = root.querySelector<HTMLElement>(".map-model");
            const stage = root.querySelector<HTMLElement>(".stage-scene");

            let split: { revert(): void } | undefined;
            const heroTl = gsap.timeline({ defaults: { ease: MOTION_EASE.expo } });

            if (label) {
              heroTl.from(label, { y: 10, opacity: 0, duration: 0.4, clearProps: "transform,opacity" }, 0);
            }

            if (heading) {
              const words = SplitText.create(heading, {
                type: "words",
                mask: "words",
                wordsClass: "dm-split-word",
                aria: "none",
              });

              split = words;
              if (words.words.length) {
                heroTl.from(
                  words.words,
                  {
                    yPercent: 105,
                    duration: 0.68,
                    stagger: 0.055,
                    ease: MOTION_EASE.expo,
                    clearProps: "transform",
                  },
                  0.04,
                );
              }
            }

            if (sub) {
              heroTl.from(sub, { y: 12, opacity: 0, duration: 0.48, ease: MOTION_EASE.primary, clearProps: "transform,opacity" }, 0.24);
            }

            if (actions.length) {
              heroTl.from(
                actions,
                { y: 10, opacity: 0, duration: 0.42, stagger: 0.07, ease: MOTION_EASE.primary, clearProps: "transform,opacity" },
                0.34,
              );
            }

            if (pinsEls.length) {
              heroTl.from(
                pinsEls,
                { scale: 0.86, opacity: 0, duration: 0.46, stagger: 0.1, ease: MOTION_EASE.primary, clearProps: "transform,opacity" },
                0.42,
              );
            }

            // Subtle ambient silver sheen across headline accent & hero backdrop.
            if (accentLine) {
              gsap.to(accentLine, {
                backgroundPosition: "200% 50%",
                duration: 2.8,
                repeat: 0,
                yoyo: true,
                ease: "sine.inOut",
              });
            }

            if (silverAmbient && desktop) {
              gsap.to(silverAmbient, {
                xPercent: 5,
                yPercent: 4,
                opacity: 0.85,
                duration: 3,
                repeat: 0,
                yoyo: true,
                ease: "sine.inOut",
              });
            }

            // Subtle scrubbed parallax on the sculptural terrain model.
            if (modelWrap && desktop) {
              gsap.to(modelWrap, {
                y: 34,
                ease: "none",
                scrollTrigger: {
                  trigger: ".map-hero",
                  start: "top top",
                  end: "bottom top",
                  scrub: 0.5,
                  invalidateOnRefresh: true,
                },
              });
            }

            // Smooth entrance for the interactive Workbench stage.
            if (stage) {
              gsap.from(stage, {
                y: desktop ? 24 : 14,
                opacity: 0,
                duration: 0.62,
                ease: MOTION_EASE.primary,
                clearProps: "transform,opacity",
                scrollTrigger: {
                  trigger: stage,
                  start: "top 92%",
                  once: true,
                },
              });
            }

            scheduleScrollTriggerRefresh(ScrollTrigger);
            const pointer = desktop && matchMedia("(hover: hover) and (pointer: fine)").matches;
            const hero = root.querySelector<HTMLElement>(".map-hero");
            if (!pointer || !hero) return () => split?.revert();
            const controls = [...actions, ...(modelWrap ? [modelWrap] : [])];
            const followers = controls.map(el => ({
              el,
              x: gsap.quickTo(el, "x", { duration: .42, ease: "power3.out" }),
              y: el === modelWrap ? null : gsap.quickTo(el, "y", { duration: .42, ease: "power3.out" }),
            }));
            const move = (event: PointerEvent) => {
              if (event.pointerType !== "mouse") return;
              const box = hero.getBoundingClientRect();
              for (const { el, x, y } of followers) {
                if (!y) { x((event.clientX - box.left - box.width / 2) / box.width * 18); continue; }
                const r = el.getBoundingClientRect();
                const dx = event.clientX - r.left - r.width/2, dy = event.clientY - r.top - r.height/2;
                const near = Math.abs(dx) < r.width/2 + 12 && Math.abs(dy) < 36;
                x(near ? dx * .055 : 0);
                y(near ? dy * .12 : 0);
              }
            };
            const reset = () => followers.forEach(({x,y}) => { x(0); y?.(0); });
            hero.addEventListener("pointermove", move);
            hero.addEventListener("pointerleave", reset);
            return () => {
              hero.removeEventListener("pointermove", move);
              hero.removeEventListener("pointerleave", reset);
              split?.revert();
            };
          },
        );
      };

      void run().catch(() => mm?.revert());

      return () => {
        active = false;

        mm?.revert();
      };
    },
  );

  // Smooth severity meter fill & subtle finding transition when comparison changes.
  useEffect(() => {
    if (typeof window === "undefined" || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
    const bars = meterRef.current?.querySelectorAll("i");
    if (bars?.length) {
      const stops = Array.from(bars, (bar, i) => enter(bar, { transform: "scaleX(0)" }, 480, i * 50));
      return () => stops.forEach(stop => stop?.());
    }
  }, [result]);

  useEffect(() => {
    const stops = [evidenceRef.current, inspectorRef.current].map(el =>
      enter(el, { opacity: .55, transform: "translateY(4px)" }, 220, 0, true));
    return () => stops.forEach(stop => stop?.());
  }, [selected, index]);

  return <div ref={sceneRootRef}>
    <section className="map-hero">
      <div className="hero-silver-ambient" aria-hidden="true" />
      <div className="map-intro">
        <div className="atlas-label" data-hero-label><Activity size={17}/> API contract testing</div>
        <h1 data-hero-heading aria-label="Catch breaking API changes.">Catch breaking<br/><span className="hero-accent-line">API changes.</span></h1>
        <p data-hero-sub>Compare JSON payloads and OpenAPI specs. See which fields changed and how they affect your consumers before you ship.</p>
        <div className="map-actions" data-hero-actions>
          <Link className="btn bp" href="/workbench" onClick={()=>setMode("table")}>Open the workbench <ArrowRight size={16}/></Link>
          <a className="btn bg" href="#inspector">Try the demo <ArrowDown size={15}/></a>
        </div>
      </div>
      <div className="map-model">
        <SilverNet />
        <HeroFlowLines hasBreaking={blocked} />
        <ContractTerrain highlight={pins.length > 0} />
        {pins.length > 0 && <p className="map-caption">Select a marker · Terrain height is illustrative</p>}
        {pins.map((f,i) => <a key={f.id} href="#example-results" style={tracePoint(i ? .76 : .46)} className="map-pin" aria-label={`Inspect breaking change at ${f.pointer || "root"}: ${f.before} to ${f.after}`}
          aria-current={finding === f ? "true" : undefined} title={`Inspect ${f.pointer || "root"} in the live example`}
          onClick={() => {
            setFilter("all");
            select(result.findings.indexOf(f));
            requestAnimationFrame(() => {
              const target = document.querySelector<HTMLElement>(".stage-rows [aria-pressed=true]");
              target?.focus({preventScroll:true});
              if (target?.parentElement) target.parentElement.scrollTop = target.offsetTop - target.parentElement.offsetTop;
            });
          }}>
          <span><b>Breaking <ArrowRight size={12}/></b><code>{f.pointer || "root"}</code><small>{f.before} → {f.after}</small></span>
        </a>)}
      </div>
    </section>
    <section className="stage-scene" id="inspector" aria-label="Interactive contract comparison">
      <div className="stage-tools">
        <strong><Braces size={18}/> Live example</strong>
        <select aria-label="Example workspace" value={index} onChange={e=>choose(Number(e.target.value))}>{examples.map((ex,i)=><option key={ex.name} value={i}>{ex.name}</option>)}</select>
        <button className="btn bp" onClick={compare}><Play size={13}/> Infer &amp; Compare</button>
      </div>
      <div className="stage-panes">
        <div className="stage-inputs"><SampleEditor side="Baseline (v1)" value={before} onChange={v=>edit("before",v)}/><SampleEditor side="Candidate (v2)" value={after} onChange={v=>edit("after",v)}/></div>
        <div className="stage-results" id="example-results" tabIndex={-1}><h2><Activity/> Diff Radar</h2>
          <div ref={meterRef} className="stage-meter" aria-hidden="true">{levels.map(level=>result.summary[level]>0 && <i key={level} data-level={level} style={{flex:result.summary[level]}}/>)}</div>
          <div className="stage-filters" role="group" aria-label="Filter example changes">{["all",...levels.filter(l=>result.summary[l])].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>{setFilter(f); const i=result.findings.findIndex(v=>f==="all"||v.severity===f);select(i);}}>{f} <span>{f === "all" ? result.findings.length : result.summary[f as typeof levels[number]]}</span></button>)}</div>
          <div className="stage-columns"><span>Path</span><span>Classification</span></div>
          <div className="stage-rows">{result.findings.map((f,i)=>(filter==="all"||filter===f.severity)&&<button key={f.id} aria-pressed={selected===i} onClick={()=>select(i)}><code>{f.pointer}</code><em data-level={f.severity}>{f.severity}</em></button>)}{!result.findings.length && <p>No changes found.</p>}</div>
          {finding && <div ref={evidenceRef} className="stage-evidence">
            <h3>Observed at <code>{finding.pointer}</code></h3>
            <p>v1  {finding.baselineValue ?? "absent"}</p>
            <p data-level={finding.severity}>v2  {finding.candidateValue ?? "absent"}</p>
          </div>}
        </div>
        <div ref={inspectorRef} className="stage-inspector"><h2><ScanLine/> Finding Inspector</h2>{finding && <><code>{finding.pointer}</code><dl><dt>Baseline</dt><dd>{finding.before}</dd><dt>Candidate</dt><dd>{finding.after}</dd></dl><h3>Consumer impact</h3><p>{finding.explanation}</p></>}</div>
      </div>
      <div className="stage-status">
        {!dirty && <span data-level={blocked ? "breaking" : "safe"}><GitPullRequest size={15}/>{blocked ? "Breaking changes detected" : "No breaking changes"}</span>}
        <span role="status">{message}</span>
        <a href="#product-tour" className="nl">Follow an order change →</a>
        <button disabled={dirty} onClick={copyMarkdown}>Copy Markdown</button>
        <span>{dirty ? "Previous results" : result.samples + " samples · " + result.paths + " paths"}</span>
      </div>
    </section>
  </div>;
}
