import { describe, expect, it } from "vitest";
import { buildContractMap, graphPages, homeCamera, labelPosition, projectMap } from "@/lib/workbench/contract-map";

const paths = (...pointers: string[]) => pointers.map(pointer => ({pointer, severity:"breaking" as const}));

describe("contract graph", () => {
  it("keeps escaped keys, empty keys, wildcard segments and root changes distinct", () => {
    const rows = paths("", "/", "/a~1b/*/x~0", "/a~1b", "/a~1b");
    const nodes = buildContractMap(rows,0,rows.length);
    expect(nodes.map(v=>v.label)).toEqual(["root",'""',"a/b","*","x~"]);
    expect(nodes.map(v=>v.parent)).toEqual([-1,0,0,2,3]);
    expect(nodes[2].indices).toEqual([3,4]);
    expect(nodes[0].indices).toEqual([0]);
  });

  it("bounds the visible tree without losing finding indices in large comparisons", () => {
    const fields = paths(...Array.from({length:5000},(_,i)=>"/items/*/"+i+"/x/y/z/price/total"));
    const indices: number[] = [];
    const starts = graphPages(fields);
    starts.forEach((start,i)=>{
      const nodes = buildContractMap(fields,start,starts[i+1] ?? fields.length);
      expect(nodes.length).toBeLessThanOrEqual(55);
      expect(nodes.some(v=>v.compressed)).toBe(true);
      for (const n of nodes) indices.push(...n.indices);
    });
    expect(indices).toEqual(fields.map((_,i)=>i));
  });

  it("fits and separates projected nodes on narrow and wide canvases at multiple angles", () => {
    const fields = paths(...Array.from({length:18},(_,i)=>"/k"+i+"/data/amount"));
    const nodes=buildContractMap(fields,0,fields.length);
    for (const w of [308,310,590,880]) {
      for (let i=0;i<12;i++) {
        const height = w === 308 ? 282 : 370;
        const pts = projectMap(nodes,w,height,{...homeCamera,yaw:i*Math.PI/6});
        const bad = pts.filter(p=>p.x<15 || p.y<15 || p.x>w-15 || p.y>height-15 ||
          pts.some(q=>q.id!==p.id && Math.hypot(p.x-q.x,p.y-q.y)<28));
        expect(bad).toEqual([]);
      }
    }
  });

  it("uses a free side for labels and suppresses labels that have no room",()=>{
    const point={id:0,x:70,y:60,z:0,scale:1};
    const occupied=[{x:0,y:0,w:160,h:45}];
    const label=labelPosition(point,65,160,120,occupied);
    expect(label?.y).toBeGreaterThan(60);
    expect(labelPosition(point,200,160,120,occupied)).toBeUndefined();
  });
});
