"use client";

import { useEffect, useRef } from "react";

// Oblique projection. Each slice occludes the lines behind it. Drawing only
// on resize keeps the mesh independent of pointer events and React updates.
const trace = 0.5;
const slices = 240;

// The slope of each face reflects two large studio lights, separated by
// a dark horizon. A narrow rim follows the silhouette at grazing angles.
function reflectedLight(x: number, y: number, slope: number, rise: number) {
  const band = (d: number) => 1 / (1 + d * d);
  const tilt = Math.atan2(slope, 1 + Math.abs(rise) * .34);
  const key = tilt + .64 + .23 * Math.sin(x * 11 - y * 4);
  const fill = tilt - .91 + .15 * Math.sin(y * 8);
  const specular = .83 * band(key * 9) + .2 * band(key * 3)
    + .79 * band(fill * 15) + .18 * band(fill * 3)
    + .42 * band((key - .32) * 31);
  const horizon = .68 * band((rise - .42) * 6);
  const crest = .86 * band((rise - .045) * 13) + .29 * band((rise - .11) * 4);
  const light = (specular + crest) * (1 - horizon);
  return Math.min(1, .28 + y * 3.5, 2.2 - y * 2) * light;
}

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
      if (!w || !h) return;
      const {width, height} = canvas;
      const image = ctx.createImageData(width, height);
      const pixels = image.data;
      // Interpolate a sampled height field. Only visit visible pixels once,
      // scanning from the foreground up to the last unobscured crest.
      const columns = Math.min(750, Math.ceil(w));
      const stride = slices + 1;
      const heights = new Float32Array((columns + 1) * stride);
      for (let j = 0; j <= columns; j++) {
        for (let i = 0; i <= slices; i++) {
          heights[j * stride + i] = elevation(j / columns, i / slices);
        }
      }
      const light = new Float32Array(heights.length);
      for (let j = 0; j <= columns; j++) {
        const left = Math.max(0, j - 3);
        const right = Math.min(columns, j + 3);
        for (let i = 0; i <= slices; i++) {
          const back = Math.max(0, i - 2);
          const front = Math.min(slices, i + 2);
          const slope = (heights[right * stride + i] - heights[left * stride + i]) * columns / (right - left);
          const rise = (heights[j * stride + front] - heights[j * stride + back]) * slices / (front - back);
          light[j * stride + i] = reflectedLight(j / columns, i / slices, slope, rise);
        }
      }
      for (let column = 0; column < width; column++) {
        const u = column * columns / width;
        const start = Math.floor(u) * stride;
        const t = u - Math.floor(u);
        let row = height - 1;
        let bottom = height;
        let previous = 0;
        for (let i = slices; i >= 0 && row >= 0; i--) {
          const k = start + i;
          const top = (heights[k] * (1 - t) + heights[k + stride] * t) * height;
          const luminance = light[k] * (1 - t) + light[k + stride] * t;
          while (row >= top && row >= 0) {
            const f = (row - top) / (bottom - top);
            const reflection = luminance + (previous - luminance) * f;
            // Sparse etched contours turn dark in bright reflections.
            const distance = i % 6 === 0 ? row - top : i % 6 === 5 ? bottom - row : Infinity;
            const edge = Math.max(0, 1 - distance / scale);
            const value = 2 + 252 * reflection + edge * (26 - 57 * reflection);
            const offset = 4 * (row * width + column);
            pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = value;
            pixels[offset + 3] = 255;
            row--;
          }
          bottom = top;
          previous = luminance;
        }
      }
      ctx.putImageData(image, 0, 0);
      if (!highlight) return;
      const path = new Path2D();
      for (let j = 0; j <= columns; j++) {
        path.lineTo(j * width / columns, heights[j * stride + slices * trace] * height);
      }
      const signal = getComputedStyle(canvas).getPropertyValue("--dm-signal").trim();
      ctx.strokeStyle = "#000b";
      ctx.lineWidth = 5 * scale;
      ctx.stroke(path);
      ctx.strokeStyle = signal;
      ctx.lineWidth = 3 * scale;
      ctx.stroke(path);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [highlight]);
  return <canvas aria-hidden="true" className="contract-terrain" ref={ref} />;
}
