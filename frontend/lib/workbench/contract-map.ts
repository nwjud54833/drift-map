import { pointerLabel } from "@/lib/contract/normalize";
import type { Finding } from "@/lib/driftmap/presentation";

type Field = Pick<Finding, "pointer" | "severity">;
export interface Vertex {
  path: string;
  label: string;
  parent: number;
  children: number[];
  indices: number[];
  weight: number;
  x: number;
  y: number;
  z: number;
  compressed: boolean;
}

// Bound work per frame independently of the size of the comparison. Ranges
// follow the filtered table order and retain the original selection indices.
export function graphPages(fields: readonly Field[]) {
  const pages: number[] = [];
  let cost = 0;
  for (let i = 0; i < fields.length; i++) {
    const depth = Math.min(6, fields[i].pointer.split("/").length - 1);
    if (!i || i - pages[pages.length - 1] >= 24 || cost + depth > 54) {
      pages.push(i);
      cost = 0;
    }
    cost += depth;
  }
  return pages;
}

export function buildContractMap(fields: readonly Field[], start: number, end: number) {
  const nodes: Vertex[] = [];
  const lookup = new Map<string, number>();
  function add(path: string, parent: number, compressed = false) {
    const existing = lookup.get(path);
    if (existing !== undefined) return existing;
    const id = nodes.length;
    lookup.set(path, id);
    nodes.push({
      path, parent, children: [], indices: [], weight: 1, x: 0, y: 0, z: 0,
      label: path === "" ? "root" : pointerLabel(path) || '""', compressed,
    });
    if (parent >= 0) nodes[parent].children.push(id);
    return id;
  }
  add("", -1);
  for (let i = start; i < end; i++) {
    const parts = fields[i].pointer.split("/").slice(1);
    let parent = 0;
    let path = "";
    for (let j = 0; j < parts.length; j++) {
      path += "/" + parts[j];
      // Preserve the root and last three keys. Dashed edges mark skipped ancestors.
      if (j >= 3 && j < parts.length - 3) continue;
      parent = add(path, parent, nodes[parent].path + "/" + parts[j] !== path);
    }
    nodes[parent].indices.push(i);
  }
  // Give siblings disjoint sectors sized by the number of terminal paths.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const v = nodes[i];
    if (v.children.length) v.weight = v.children.reduce((sum, c) => sum + nodes[c].weight, 0);
  }
  function place(id: number, from: number, arc: number, depth: number) {
    const v = nodes[id];
    let cursor = from;
    for (const child of v.children) {
      const c = nodes[child];
      const span = arc * c.weight / v.weight;
      const a = cursor + span / 2;
      const length = 1 / Math.sqrt(depth + 1);
      c.x = v.x + Math.cos(a) * length;
      c.y = v.y + Math.sin(a) * length;
      c.z = v.z * .45 + .46 * Math.sin(a * 3 + depth * 1.7);
      place(child, cursor, span, depth + 1);
      cursor += span;
    }
  }
  // A common top-level prefix needs room behind it for the root.
  place(0, -Math.PI * .86, Math.PI * (nodes[0].children.length === 1 ? 1.72 : 2), 0);
  return nodes;
}

export type Camera = { yaw: number; tilt: number; zoom: number; panX: number; panY: number };
export const homeCamera: Camera = { yaw: 0, tilt: .18, zoom: 1, panX: 0, panY: 0 };

export function projectMap(nodes: Vertex[], width: number, height: number, camera: Camera) {
  const { yaw, tilt, zoom, panX, panY } = camera;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(tilt), sx = Math.sin(tilt);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  const points = nodes.map((v, id) => {
    const dz = v.z * cy + v.x * sy;
    const z = dz * cx + v.y * sx;
    const scale = 1 / (1 + z * .105);
    const x = (v.x * cy - v.z * sy) * scale;
    const y = (v.y * cx - dz * sx) * scale;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    return { id, x, y, z, scale };
  });
  // Recenter the projected bounds before applying the user's camera.
  const pad = width < 400 ? 32 : 52;
  const kx = (width - pad * 2) / Math.max(.5, right - left);
  const ky = (height - 88) / Math.max(.65, bottom - top);
  const gap = Math.min(46, Math.max(29, Math.sqrt(width * height / nodes.length) * .52));
  const placed: typeof points = [];
  for (const p of points) {
    const x = width / 2 + panX + (p.x - (left + right) / 2) * zoom * Math.min(kx, ky * 1.85);
    const y = height / 2 + panY + (p.y - (top + bottom) / 2) * zoom * Math.min(ky, kx * 1.85);
    p.x = x;
    p.y = y;
    // Resolve foreshortened branches in screen space, keeping the tree intact.
    let fitted = false;
    for (let i = 0; i < 250; i++) {
      if (i) {
        const radius = Math.sqrt(i) * gap * .43;
        p.x = x + radius * Math.cos(i * 2.4);
        p.y = y + radius * Math.sin(i * 2.4);
      }
      if (zoom <= 1 && (p.x < 19 || p.x > width-19 || p.y < 19 || p.y > height-19)) continue;
      if (placed.every(q => (q.x-p.x)**2 + (q.y-p.y)**2 >= gap**2)) {
        fitted = true;
        break;
      }
    }
    // Dense edge-on projections can exhaust local space. Choose the nearest
    // free slot instead of letting the last spiral step escape the viewport.
    if (!fitted) {
      let best = Infinity;
      for (let sx = 16; sx <= width-16; sx+=10) {
        for (let sy = 16; sy <= height-16; sy+=10) {
          const d = (sx-x)**2+(sy-y)**2;
          if (d >= best || placed.some(q => (q.x-sx)**2+(q.y-sy)**2 < 29**2)) continue;
          p.x = sx;
          p.y = sy;
          best = d;
        }
      }
    }
    placed.push(p);
  }
  return points;
}

export type MapPoint = ReturnType<typeof projectMap>[number];
export interface Box { x: number; y: number; w: number; h: number }
export function labelPosition(p: MapPoint, w: number, width: number, height: number, occupied: Box[]) {
  const h = 20;
  for (const [dx,dy] of [[0,-25],[0,25],[w/2+16,0],[-w/2-16,0],[w/2,-23],[-w/2,-23],[w/2,23],[-w/2,23]]) {
    const x = Math.round(Math.max(4, Math.min(width-w-4, p.x+dx-w/2)));
    const y = Math.round(p.y + dy - h/2);
    if (y < 3 || y+h > height-3 || x+w > width-3) continue;
    if (occupied.every(b => x+w+2 <= b.x || x >= b.x+b.w+2 || y+h+2 <= b.y || y >= b.y+b.h+2))
      return {x,y,w,h};
  }
}
