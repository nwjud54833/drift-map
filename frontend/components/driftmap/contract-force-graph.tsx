"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, Orbit, Plus, Scan } from "lucide-react";
import { DriftAudioSynth } from "@/lib/driftmap/audio-synth";
import type { Finding } from "@/lib/driftmap/presentation";
import { buildContractMap, graphPages, homeCamera, labelPosition, projectMap, type MapPoint, type Vertex } from "@/lib/workbench/contract-map";

export interface ContractForceGraphHandle {
  zoom: (delta: number) => void;
  resetCamera: () => void;
  toggleAutoOrbit: () => void;
}

const swatches = {
  structural: "platinum", breaking: "signal", warning: "warning", safe: "safe", info: "info",
} as const;

function graphPalette(canvas: HTMLCanvasElement) {
  const style = getComputedStyle(canvas);
  const read = (name: string) => style.getPropertyValue("--dm-" + name).trim();
  return {
    structural: read(swatches.structural), breaking: read(swatches.breaking),
    warning: read(swatches.warning), safe: read(swatches.safe), info: read(swatches.info),
    ink: read("ink"), rim: read("rim"), steel: read("steel"), text: read("text"), alert: read("breaking"),
  };
}
const clamp = (v: number, limit: number) => Math.min(limit, Math.max(-limit, v));

function paint(ctx: CanvasRenderingContext2D, points: MapPoint[], nodes: Vertex[], fields: readonly Finding[],
  selected: number, hovered: number, width: number, height: number, font: string, colors: ReturnType<typeof graphPalette>) {
  const current = nodes.findIndex(v => v.indices.includes(selected));
  const priority = hovered >= 0 ? hovered : current;
  const trail = new Set<number>();
  for (let id = priority; id >= 0; id = nodes[id].parent) trail.add(id);
  const tone = (id: number): keyof typeof swatches => {
    const v = nodes[id];
    if (id === current) return fields[selected].severity;
    if (!v.indices.length) return "structural";
    return v.indices.some(i => fields[i].severity === "breaking") ? "breaking" : fields[v.indices[0]].severity;
  };
  ctx.clearRect(0,0,width,height);
  for (const p of points) {
    const v = nodes[p.id];
    const q = points[v.parent];
    if (!q) continue;
    const active = trail.has(p.id);
    const color = colors[tone(p.id)];
    const line = ctx.createLinearGradient(q.x,q.y,p.x,p.y);
    line.addColorStop(0, active ? colors.text : colors.steel);
    line.addColorStop(.32, active ? colors.structural : colors.rim);
    line.addColorStop(.7, active ? color : colors.steel);
    line.addColorStop(1, active ? color : color + "dc");
    ctx.strokeStyle = line;
    ctx.lineWidth = active ? 2 : 1.3;
    if (v.compressed) ctx.setLineDash([4,4]);
    ctx.beginPath();
    ctx.moveTo(q.x,q.y);
    ctx.bezierCurveTo(q.x+(p.x-q.x)*.36, q.y+(p.y-q.y)*.12, p.x+(q.x-p.x)*.36, p.y+(q.y-p.y)*.12, p.x,p.y);
    ctx.stroke();
    if (v.compressed) ctx.setLineDash([]);
  }

  const visible = points.filter(p => p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height);
  const boxes = visible.map(p=>({x:p.x-12,y:p.y-12,w:24,h:24}));
  for (const p of visible) {
    const { x, y, id } = p;
    const severity = tone(id);
    const breaking = severity === "breaking";
    const color = colors[severity];
    const r = Math.max(5, Math.min(10,(id === 0 || id === current ? 9 : breaking ? 8 : 6.6)*p.scale));
    // A strip reflection, dark horizon and lower bounce on each sphere.
    const metal = ctx.createRadialGradient(x-r*.36, y-r*.52, 0, x, y, r);
    metal.addColorStop(0, colors.text);
    metal.addColorStop(.21, severity === "structural" ? colors.text : color);
    metal.addColorStop(.46, color);
    metal.addColorStop(.62, severity === "structural" ? colors.rim : color + "ba");
    metal.addColorStop(.78, severity === "structural" ? colors.ink : color + "62");
    metal.addColorStop(.95, color);
    metal.addColorStop(1, colors.text);
    ctx.beginPath();
    ctx.arc(x,y,r,0,2*Math.PI);
    ctx.fillStyle = colors.ink;
    ctx.fill();
    ctx.fillStyle = metal;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = .85;
    ctx.stroke();
    if (breaking) {
      ctx.fillStyle = colors.ink;
      ctx.font = "bold 12px sans-serif";
      ctx.fillText("!",x-2,y+4);
    }
    if (id === current || id === hovered) {
      ctx.beginPath();
      ctx.arc(x,y,r+4,0,2*Math.PI);
      ctx.strokeStyle = id === hovered ? "#fff" : color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  // Hover changes the readout and edge emphasis, never the label hit regions.
  const rank = (id: number) => id === current ? 4 : tone(id)==="breaking" ? 2 : 0;
  const labels = [];
  ctx.font = "500 12px "+font;
  for (const p of visible.sort((a,b)=>rank(b.id)-rank(a.id))) {
    const node = nodes[p.id];
    const name = node.label.length > 20 ? node.label.slice(0,17)+"…" : node.label;
    const box = labelPosition(p, Math.ceil(ctx.measureText(name).width)+10, width, height, boxes);
    if (!box) continue;
    boxes.push(box);
    labels.push({ ...box, id:p.id });
    ctx.fillStyle = colors.ink + "ed";
    ctx.fillRect(box.x,box.y,box.w,box.h);
    ctx.fillStyle = trail.has(p.id) || p.id === current ? colors.text : tone(p.id)==="breaking" ? colors.alert : colors.structural;
    ctx.fillText(name,box.x+5,box.y+14);
  }
  return labels;
}

export const ContractForceGraph = forwardRef<ContractForceGraphHandle, {
  findings: readonly Finding[];
  selected: number;
  onSelectFinding: (index: number) => void;
}>(function ContractForceGraph({findings, selected, onSelectFinding}, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draw = useRef<() => void>(()=>{});
  const camera = useRef({...homeCamera});
  const [orbit, setOrbit] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [zoomLevel,setZoomLevel] = useState(100);
  const [hovered,setHovered] = useState(-1);
  const pages = useMemo(()=>graphPages(findings),[findings]);
  const page = useMemo(()=>Math.max(0,pages.findLastIndex(start=>start<=selected)),[pages,selected]);
  const start = pages[page] ?? 0;
  const end = pages[page+1] ?? findings.length;
  const nodes = useMemo(()=>buildContractMap(findings,start,end),[findings,start,end]);
  const focus = nodes[hovered];
  const detail = focus && !focus.indices.includes(selected) ? findings[focus.indices[0]] : findings[selected];

  useEffect(()=>{
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { setReduced(media.matches); if (media.matches) setOrbit(false); };
    sync();
    media.addEventListener("change",sync);
    return ()=>media.removeEventListener("change",sync);
  },[]);

  const zoom = useCallback((delta: number)=>{
    const c = camera.current;
    c.zoom = Math.max(.7,Math.min(2.5,Math.round((c.zoom+delta)*100)/100));
    c.panX = clamp(c.panX, Math.max(0,c.zoom-1)*(canvasRef.current?.clientWidth ?? 0)/2);
    c.panY = clamp(c.panY, Math.max(0,c.zoom-1)*(canvasRef.current?.clientHeight ?? 0)/2);
    setZoomLevel(Math.round(c.zoom*100));
    draw.current();
  },[]);
  function resetCamera() {
    camera.current = {...homeCamera};
    setZoomLevel(100);
    setOrbit(false);
    setHovered(-1);
    draw.current();
    DriftAudioSynth.playTick(1020);
  }
  function toggleAutoOrbit() {
    if (!reduced) setOrbit(v=>!v);
  }
  useImperativeHandle(ref,()=>({zoom, resetCamera, toggleAutoOrbit}));

  const actions = useRef({selected, onSelectFinding});
  actions.current = {selected, onSelectFinding};
  useEffect(()=>{
    camera.current = {...homeCamera};
    setZoomLevel(100);
    setHovered(-1);
  },[nodes]);

  useEffect(()=>{
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const colors = graphPalette(canvas);
    const font = getComputedStyle(canvas).getPropertyValue("--font-geist-mono") || "monospace";
    let width = 0, height = 0, frame = 0, last = 0;
    let visible = false;
    let points: MapPoint[] = [];
    let labels: ReturnType<typeof paint> = [];
    let drag: {id:number; x:number; y:number; moved:boolean; pan:boolean} | null = null;
    let hover = -1;
    setHovered(-1);
    function render(time: number) {
      frame = 0;
      if (!ctx || !visible || document.hidden || !width || !height) return;
      const spin = orbit && !drag && hover < 0 && !reduced;
      if (spin) camera.current.yaw += Math.min(50,time-last)*.00016;
      last = time;
      points = projectMap(nodes,width,height,camera.current);
      labels = paint(ctx,points,nodes,findings,actions.current.selected,hover,width,height,font,colors);
      if (spin) schedule();
    }
    function schedule() {
      if (!frame && visible && !document.hidden) frame = requestAnimationFrame(render);
    }
    draw.current = schedule;
    const intersection = new IntersectionObserver(([entry])=>{ visible = entry.isIntersecting; schedule(); });
    intersection.observe(canvas);
    const observer = new ResizeObserver(([entry])=>{
      const ratio = Math.min(2, window.devicePixelRatio);
      width = entry.contentRect.width;
      height = entry.contentRect.height;
      canvas.width = Math.round(width*ratio);
      canvas.height = Math.round(height*ratio);
      ctx.setTransform(ratio,0,0,ratio,0,0);
      schedule();
    });
    observer.observe(canvas);
    function hit(e: PointerEvent) {
      const rect = canvas!.getBoundingClientRect();
      const x = e.clientX-rect.left, y = e.clientY-rect.top;
      const label = labels.find(b=>x>=b.x && x<=b.x+b.w && y>=b.y && y<=b.y+b.h);
      if (label) return label.id;
      let best = -1, distance = 22;
      for (const p of points) {
        const d = Math.hypot(x-p.x,y-p.y);
        if (d < distance) { distance = d; best = p.id; }
      }
      return best;
    }
    function highlight(id: number) {
      if (hover === id) return;
      setHovered(id);
      hover = id;
      canvas!.style.cursor = id < 0 ? "grab" : "pointer";
      schedule();
    }
    function down(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0) return;
      canvas!.focus({preventScroll:true});
      canvas!.setPointerCapture(e.pointerId);
      drag = {id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,pan:e.shiftKey || (e.pointerType==="touch" && camera.current.zoom>1)};
    }
    function move(e: PointerEvent) {
      if (!drag) { highlight(hit(e)); return; }
      if (drag.id !== e.pointerId) return;
      const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
      if (!drag.moved && Math.hypot(dx,dy)<4) return;
      drag.moved = true;
      drag.x=e.clientX;
      drag.y=e.clientY;
      highlight(-1);
      const c=camera.current;
      if (drag.pan && c.zoom>1) {
        c.panX=clamp(c.panX+dx,width*(c.zoom-1)/2);
        c.panY=clamp(c.panY+dy,height*(c.zoom-1)/2);
      } else {
        c.yaw+=dx*.008;
        c.tilt=clamp(c.tilt+dy*.008,1.3);
      }
      schedule();
    }
    function up(e: PointerEvent) {
      if (drag?.id !== e.pointerId) return;
      const activate = !drag.moved && e.type === "pointerup";
      drag = null;
      if (activate) {
        const id=hit(e);
        const v=nodes[id];
        if (v?.indices.length) {
          const next=(v.indices.indexOf(actions.current.selected)+1)%v.indices.length;
          actions.current.onSelectFinding(v.indices[next]);
        }
        highlight(e.pointerType === "touch" && v?.indices.length ? -1 : id);
      }
      schedule();
    }
    function leave() { highlight(-1); }
    function onKey() { highlight(-1); }
    function wheel(e: WheelEvent) {
      if (document.activeElement !== canvas || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      zoom(e.deltaY < 0 ? .1 : -.1);
    }
    canvas.addEventListener("keydown",onKey);
    canvas.addEventListener("wheel",wheel,{passive:false});
    canvas.addEventListener("pointerdown",down);
    canvas.addEventListener("pointermove",move);
    canvas.addEventListener("pointerleave",leave);
    canvas.addEventListener("pointerup",up);
    canvas.addEventListener("pointercancel",up);
    document.addEventListener("visibilitychange",schedule);
    return ()=>{
      cancelAnimationFrame(frame);
      observer.disconnect();
      intersection.disconnect();
      canvas.removeEventListener("keydown",onKey);
      canvas.removeEventListener("wheel",wheel);
      canvas.removeEventListener("pointerdown",down);
      canvas.removeEventListener("pointermove",move);
      canvas.removeEventListener("pointerleave",leave);
      canvas.removeEventListener("pointerup",up);
      canvas.removeEventListener("pointercancel",up);
      document.removeEventListener("visibilitychange",schedule);
      draw.current=()=>{};
    };
  },[findings,nodes,orbit,reduced,zoom]);
  useEffect(()=>{ draw.current(); },[selected]);

  if (!findings.length) return <p className="graph-empty">No visible findings. Try another path or severity.</p>;
  return <div className="contract-map">
    <div className="map-controls">
      <button type="button" aria-pressed={orbit} onClick={toggleAutoOrbit} disabled={reduced} title={reduced ? "Reduced motion is enabled" : "Toggle automatic rotation"}><Orbit size={15}/> {orbit ? "Pause" : "Orbit"}</button>
      <button type="button" aria-label="Zoom out" title="Zoom out (−)" onClick={()=>zoom(-.15)} disabled={zoomLevel<=70}><Minus size={16}/></button>
      <output>{zoomLevel}%</output>
      <button type="button" aria-label="Zoom in" title="Zoom in (+)" onClick={()=>zoom(.15)} disabled={zoomLevel>=250}><Plus size={16}/></button>
      <button type="button" title="Reset camera (Home)" onClick={resetCamera}><Scan size={15}/>Reset</button>
    </div>
    <canvas ref={canvasRef} id="contract-force-graph-canvas" tabIndex={0} role="group"
      aria-label="3D contract graph. Left and right rotate. Up and down select findings. Plus and minus zoom. Home resets."
      onKeyDown={e=>{
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        switch (e.key) {
          case "ArrowLeft": case "ArrowRight": camera.current.yaw += e.key==="ArrowLeft" ? -.18 : .18; draw.current(); break;
          case "ArrowDown": case "j": onSelectFinding((selected+1)%findings.length); break;
          case "ArrowUp": case "k": onSelectFinding((selected+findings.length-1)%findings.length); break;
          case "+": case "=": zoom(.15); break;
          case "-": zoom(-.15); break;
          case "Home": resetCamera(); break;
          default:return;
        }
        e.preventDefault();
      }}/>
    <div className="map-reading" aria-live="polite">
      <code>{(focus?.path ?? detail?.pointer) || "root"}</code>
      {detail ? <span data-level={detail.severity}>{detail.driftLabel} · {detail.fromType} → {detail.toType}</span> :
        <span>{focus?.children.length} child paths in this view</span>}
    </div>
    {pages.length>1 && <div className="map-controls">
      <button aria-label="Previous findings" disabled={!page} onClick={()=>onSelectFinding(pages[page-1])}><ChevronLeft size={16}/></button>
      <span>{start+1}–{end} of {findings.length} findings</span>
      <button aria-label="Next findings" disabled={page===pages.length-1} onClick={()=>onSelectFinding(end)}><ChevronRight size={16}/></button>
    </div>}
    <div className="map-key">
      {Object.entries(swatches).map(([tone,color])=><span key={tone}><i style={{background:`var(--dm-${color})`}}/>{tone === "structural" ? "Branch" : tone}</span>)}
    </div>
    <p className="map-instructions">{zoomLevel>100 ? "Shift-drag or swipe to pan" : "Drag to rotate"} · Select a field to inspect
      {nodes.some(v=>v.compressed) && " · Dashed lines skip nested levels"}</p>
  </div>;
});
