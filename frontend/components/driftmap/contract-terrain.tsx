"use client";

import { useEffect, useRef } from "react";

// Oblique projection. Each slice occludes the lines behind it. Drawing only
// on resize keeps the mesh independent of pointer events and React updates.
const trace = 0.5;
const slices = 120;
function elevation(x: number, y: number) {
  const hill = (a: number, b: number, w: number, d: number) =>
    Math.exp(-(((x - a) / w) ** 2 + ((y - b) / d) ** 2));
  const ripple = Math.sin(19*x + 8*y) + 0.38*Math.cos(43*x - 11*y) + 0.2*Math.sin(72*x + 21*y);
  const warp = 0.036 * ripple;
  return 0.43 + 0.56*y + 0.08*Math.sin(x*6 - y*3)
    - 0.36*hill(0.56 + warp, 0.42, 0.159, 0.31)
    - 0.23*hill(0.79 + warp, 0.23, 0.21, 0.28)
    - 0.23*hill(0.27 + warp, 0.63, 0.145, 0.28)
    - 0.18*hill(0.87 + warp, 0.81, 0.235, 0.27)
    - 0.023*ripple - 0.019*Math.sin(x*33 + y*15);
}

export function tracePoint(x: number) {
  return { left: x * 100 + "%", top: elevation(x, trace) * 100 + "%" };
}

export function ContractTerrain({ highlight = false }: { highlight?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const observer = new ResizeObserver(() => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = w * scale;
      canvas.height = h * scale;
      ctx.scale(scale, scale);
      if (!w || !h) return;
      const columns = Math.min(680, Math.ceil(w / 2));
      const previous = new Float32Array(columns + 1);
      const silver = ctx.createLinearGradient(0, 0, w, h * 0.35);
      ["#262627", "#8e8f92", "#444446", "#f5f5f6", "#939497", "#383839", "#ececed", "#69696c"].forEach((color, i) => silver.addColorStop(i/7, color));
      for (let i = 0; i <= slices; i++) {
        const y = i / slices;
        const contour = new Path2D();
        const cross = new Path2D();
        for (let j = 0; j <= columns; j++) {
          const x = j / columns;
          const z = elevation(x, y) * h;
          contour.lineTo(x*w, z);
          if (i && j % 3 === 0) {
            cross.moveTo(x*w, z);
            cross.lineTo(x*w - 1, previous[j]);
          }
          previous[j] = z;
        }
        const face = new Path2D(contour);
        face.lineTo(w,h*1.4);
        face.lineTo(0,h*1.4);
        ctx.fillStyle = "#070708";
        ctx.fill(face);
        ctx.strokeStyle = "rgba(224,224,226,.16)";
        ctx.lineWidth = 0.65;
        ctx.stroke(cross);
        const marked = highlight && y === trace;
        ctx.strokeStyle = marked ? "#ff5046" : silver;
        ctx.lineWidth = marked ? 2.3 : i % 8 === 0 ? 1.05 : .72;
        ctx.globalAlpha = marked ? 1 : Math.min(.92, .11 + y*1.95, 1.42 - y);
        ctx.stroke(contour);
        ctx.globalAlpha = 1;
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [highlight]);
  return <canvas aria-hidden="true" className="contract-terrain" ref={ref} />;
}
