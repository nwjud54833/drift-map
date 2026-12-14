"use client";

import { useRef, useState } from "react";
import { Activity, ArrowDown, ArrowRight, Braces, GitPullRequest, Play, ScanLine } from "lucide-react";
import Link from "next/link";
import { ContractTerrain, tracePoint } from "./contract-terrain";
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
  return <>
    <section className="map-hero">
      <div className="map-intro">
        <div className="atlas-label"><Activity size={17}/> API contract testing</div>
        <h1>Catch breaking<br/><span>API changes.</span></h1>
        <p>Compare JSON payloads and OpenAPI specs. See which fields changed and how they affect your consumers before you ship.</p>
        <div className="map-actions">
          <Link className="btn bp" href="/workbench" onClick={()=>setMode("table")}>Open the workbench <ArrowRight size={16}/></Link>
          <a className="btn bg" href="#inspector">Try the demo <ArrowDown size={15}/></a>
        </div>
      </div>
      <div className="map-model">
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
          <div className="stage-meter" aria-hidden="true">{levels.map(level=>result.summary[level]>0 && <i key={level} data-level={level} style={{flex:result.summary[level]}}/>)}</div>
          <div className="stage-filters" role="group" aria-label="Filter example changes">{["all",...levels.filter(l=>result.summary[l])].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>{setFilter(f); const i=result.findings.findIndex(v=>f==="all"||v.severity===f);select(i);}}>{f} <span>{f === "all" ? result.findings.length : result.summary[f as typeof levels[number]]}</span></button>)}</div>
          <div className="stage-columns"><span>Path</span><span>Classification</span></div>
          <div className="stage-rows">{result.findings.map((f,i)=>(filter==="all"||filter===f.severity)&&<button key={f.id} aria-pressed={selected===i} onClick={()=>select(i)}><code>{f.pointer}</code><em data-level={f.severity}>{f.severity}</em></button>)}{!result.findings.length && <p>No changes found.</p>}</div>
          {finding && <div className="stage-evidence">
            <h3>Observed at <code>{finding.pointer}</code></h3>
            <p>v1  {finding.baselineValue ?? "absent"}</p>
            <p data-level={finding.severity}>v2  {finding.candidateValue ?? "absent"}</p>
          </div>}
        </div>
        <div className="stage-inspector"><h2><ScanLine/> Finding Inspector</h2>{finding && <><code>{finding.pointer}</code><dl><dt>Baseline</dt><dd>{finding.before}</dd><dt>Candidate</dt><dd>{finding.after}</dd></dl><h3>Consumer impact</h3><p>{finding.explanation}</p></>}</div>
      </div>
      <div className="stage-status">
        {!dirty && <span data-level={blocked ? "breaking" : "safe"}><GitPullRequest size={15}/>{blocked ? "Breaking changes detected" : "No breaking changes"}</span>}
        <span role="status">{message}</span>
        <button disabled={dirty} onClick={copyMarkdown}>Copy Markdown</button>
        <span>{dirty ? "Previous results" : result.samples + " samples · " + result.paths + " paths"}</span>
      </div>
    </section>
  </>;
}
