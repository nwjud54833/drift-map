"use client";

import { useRef, useState } from "react";
import { ArrowDown, ArrowRight, Download, GitBranch, ScanLine } from "lucide-react";
import type { Tour } from "@/lib/motion/tour";
import { useMotion, observeNearViewport } from "@/lib/motion/use-motion";

const chapters = [
  "Original response", "Updated response", "Removed field", "Changed type",
  "Possible rename", "Breaking changes", "Migration plan", "Compatibility report",
];
const features = [
  "Smart Contract Comparison", "API Time Machine", "Dependency Visualization", "Local Intelligence",
  "API Playground", "GraphQL", "Team Collaboration", "Compatibility Reports",
];

function Pair({data, step}: {data: Tour; step: number}) {
  const selected = step === 2 ? ["/currency"] : step === 3 ? ["/total"] :
    step === 4 ? [data.rename.from, data.rename.to] : step > 4 ?
      data.rows.filter(r => r.severity === "breaking").map(r => r.pointer) : [];
  return <div className="tour-pair">
    {[data.before, data.after].map((source, i) => (
      <div className="tour-file" key={i} data-current={i === step}>
        <div>order.v{i+1}.json</div>
        <pre>{source.split("\n").map((line, j) => {
          const pointer = "/" + (line.match(/"(\w+)":/)?.[1] ?? "");
          return <span key={j} data-hot={selected.includes(pointer)} data-side={i}>{pointer === "/" ? line : <>{line.slice(0,3)}<em>{pointer.slice(1)}</em>{line.slice(pointer.length+2)}</>}</span>;
        })}</pre>
      </div>
    ))}
    <svg viewBox="0 0 46 160" preserveAspectRatio="none" className="tour-bridge" aria-hidden="true">
      <path d={step === 3 ? "M0 85 C24 85 22 62 46 62" : step === 4 ? "M0 108 C24 108 22 85 46 85" : step === 2 ? "M0 62H22" : "M0 39H46"}
        stroke={step === 2 || step === 3 ? "var(--dm-breaking)" : "currentColor"} strokeDasharray={step===2?"3 4":"none"}
        fill="none" pathLength="100" key={step}/>
    </svg>
  </div>;
}

function Report({data}: {data: Tour}) {
  return <div className="tour-report">
    <div><b>{data.summary.breaking} breaking</b> · {data.summary.warning} warning</div>
    <a download="driftmap-order-review.md" href={"data:text/markdown;charset=utf-8," + encodeURIComponent(data.report)}>
      <Download size={15}/> Save Markdown
    </a>
  </div>;
}

function OrderTrace({data}: {data: Tour}) {
  const box = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [announcement, announce] = useState("");
  const removed = data.rows.find(f => f.pointer === "/currency")!;
  const notes = [
    "Checkout reads the original order total in cents and uses currency to format it.",
    "The next response sends a decimal string and changes the customer key.",
    "/currency is missing. The receipt can no longer identify its currency.",
    "/total changed from a number to a string. A numeric decoder may fail.",
    data.rename.from + " → " + data.rename.to + ". " + data.rename.evidence.slice(0,2).join(" · ") + ". Check intent before mapping.",
    data.summary.breaking + " breaking findings. A rename suggestion never cancels the original removal.",
    removed.fix + " " + data.rows.find(f => f.pointer === "/total")!.fix,
    "Review the evidence and save the report generated from this pair.",
  ];
  useMotion(() => {
    const el = box.current;
    if (!el) return;
    let dispose: (() => void) | undefined, alive=true;
    const stop = observeNearViewport(el, () => {
      void import("./trace-scroll").then(({watchTrace})=>{
        if (alive) dispose = watchTrace(el,setStep);
      }).catch(() => { /* Manual navigation remains available. */ });
    });
    return () => {alive=false; stop(); dispose?.();};
  });
  return <div className="tour-trace" ref={box}>
    <div className="tour-console" id="order-evidence">
      <div className="tour-top"><span><GitBranch size={16}/> GET /orders/381</span><span>0{step+1} / 08</span></div>
      <div className="tour-meter" aria-hidden><i style={{transform:"scaleX("+((step+1)/8)+")"}}/></div>
      <Pair data={data} step={step}/>
      <div key={step} className="tour-readout">
        <strong>{chapters[step]}</strong>
        <p>{notes[step]}</p>
        {step === 7 && <Report data={data}/>}
      </div>
    </div>
    <span className="sr-only" role="status">{announcement}</span>
    <div className="tour-steps" role="group" aria-label="Order comparison steps">
      {chapters.map((label,i)=><button key={label} type="button" aria-pressed={step===i} aria-controls="order-evidence"
        onClick={()=>{setStep(i); announce(notes[i]);}}><span>0{i+1}</span>{label}<ArrowRight size={14}/></button>)}
    </div>
  </div>;
}

function FeatureDetail({index,data,alternate}:{index:number;data:Tour;alternate:boolean}) {
  const n=Number(alternate);
  switch(index) {
    case 0: return <>{data.rows.filter(row=>!alternate||row.severity==="breaking").map(f=>
      <div className="tour-change" key={f.pointer}><code>{f.pointer}</code><span data-level={f.severity}>{f.title}</span></div>)}</>;
    case 1: return <><div className="tour-line"><span>v1</span><ArrowRight size={16}/><span>{alternate?"v2.1":"v2"}</span><b>{data.history[n].breaking} breaking</b></div>
      <pre>{alternate?data.patch:data.after}</pre></>;
    case 2: return <div className="tour-path">{data.paths[n].map((node,i)=>
      <div key={node}>{i>0&&<ArrowDown size={17}/>}<code>{node}</code></div>)}</div>;
    case 3: return <><code>/currency</code><p>{alternate?data.guidance:data.rows.find(f=>f.pointer==="/currency")?.title}</p>
      <small>Local analysis · no model request</small></>;
    case 4: return <><small>{alternate?"Generated JSON · local only":"Response properties"}</small>
      <pre>{alternate?data.sample:data.schema}</pre></>;
    case 5: return <><code>{data.graphql.pointer}</code><pre>type Order {"{"}{"\n  total: Int!"}
      {alternate?"":"\n  currency: String!"}{"\n}"}</pre>
      {alternate&&<p><b>{data.graphql.title}</b> · {data.graphql.fix}</p>}</>;
    case 6: return <><div className="tour-line"><span>{alternate?"Editor":"Viewer"}</span><ArrowRight size={16}/>Order v1 → v2</div>
      <p>{alternate?"Can comment and approve this snapshot pair. A different pair requires a fresh review.":"Can inspect shared snapshots without commenting or approving."}</p>
      <small>Role preview · no invitation sent</small></>;
    default: return <><Report data={data}/>{alternate&&<pre tabIndex={0}>{data.report}</pre>}</>;
  }
}

const choices = [
  ["All changes","Breaking only"],["Compare v2","Compare v2.1"],["Checkout","Receipts"],["Finding","Suggested fix"],
  ["Schema","Generate sample"],["Original","Remove currency"],["Viewer","Editor"],["Summary","View Markdown"],
];

function FeatureExplorer({data}:{data:Tour}) {
  const [index,pick] = useState(0);
  const [alternate,toggle] = useState(false);
  return <div className="tour-explorer">
    <div className="tour-nav" role="group" aria-label="Explore capabilities">
      {features.map((name,i)=><button key={name} type="button" aria-pressed={index===i} aria-controls="tour-detail"
        onClick={()=>{pick(i);toggle(false);}}>{name}<ArrowRight size={15}/></button>)}
    </div>
    <div className="tour-lab" id="tour-detail">
      <div className="tour-top"><span><ScanLine size={16}/>{features[index]}</span></div>
      <div className="tour-choice" role="group" aria-label="Preview mode">{choices[index].map((label,i)=>
        <button type="button" key={label} aria-pressed={alternate===!!i} onClick={()=>toggle(!!i)}>{label}</button>)}</div>
      <div className="tour-output" key={index+":"+alternate} aria-live="polite">
        <FeatureDetail data={data} index={index} alternate={alternate}/>
      </div>
    </div>
  </div>;
}

export function ProductTour({data}:{data: Tour}) {
  return <section id="product-tour" aria-labelledby="order-heading">
    <div className="atlas-label">Guided comparison · synthetic order API</div>
    <h2 id="order-heading">One response.<br/>{data.summary.breaking} breaking changes.</h2>
    <OrderTrace data={data}/>
    <h3>Explore the same change.</h3>
    <FeatureExplorer data={data}/>
  </section>;
}
