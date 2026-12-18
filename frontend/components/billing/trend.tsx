"use client";

import { useId, useState } from "react";
import { button, primary } from "./dashboard";

export function PeriodPicker({ days, onChange }: { days: number; onChange: (n: number) => void }) {
  return (
    <div className="flex gap-1.5" role="group" aria-label="Reporting window">
      {[7, 30, 90, 365].map((n) => (
        <button
          key={n}
          className={(n === days ? primary : button) + " !px-3 !py-1.5 text-xs tabular-nums"}
          aria-pressed={n === days}
          onClick={() => onChange(n)}
        >
          {n === 365 ? "1Y" : n + "D"}
        </button>
      ))}
    </div>
  );
}

export function growth(now: number, previous: number) {
  if (!previous) return now ? "No prior base" : "—";
  const delta = (100 * (now - previous)) / previous;
  return (delta > 0 ? "+" : "") + Number(delta.toFixed(1)) + "%";
}

type Sample = { day: string; value: number };
export function Trend({
  current,
  previous,
  label,
}: {
  current: Sample[];
  previous?: Sample[];
  label: string;
}) {
  const gradient = useId();
  const [hover, setHover] = useState<number | null>(null);
  const last = current.length - 1;
  if (last < 0) return <p>No records in this period.</p>;
  const index = Math.min(last, hover ?? last);
  const max = Math.max(1, ...current.map((p) => p.value), ...(previous?.map((p) => p.value) ?? []));
  const x = (i: number) => (1000 * i) / Math.max(1, last);
  const y = (v: number) => 174 - (v / max) * 164;
  const trace = (rows: Sample[]) =>
    rows.map((p, i) => (i ? "L" : "M") + x(i).toFixed(2) + " " + y(p.value).toFixed(2)).join(" ");
  const tip = current[index];
  const prior = previous?.[index];
  const value = (p: Sample) => p.day + " · " + p.value.toLocaleString();
  const empty = !current.some((v) => v.value) && !previous?.some((v) => v.value);
  return (
    <div className="space-y-2 text-xs font-mono text-[#c0c0c0] tabular-nums">
      <div className="flex flex-wrap justify-between gap-1">
        <span className="text-white">━━ {value(tip)}</span>
        {prior && <span>┄┄ Prior {value(prior)}</span>}
      </div>
      <div
        className="relative h-48 ml-10 mr-1 focus-visible:outline focus-visible:outline-white rounded-sm cursor-crosshair touch-pan-y"
        role="slider"
        tabIndex={0}
        aria-label={label + " by UTC day"}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={value(tip) + (prior ? " vs " + value(prior) : "")}
        onKeyDown={(e) => {
          const target = (
            {
              ArrowLeft: index - 1,
              ArrowDown: index - 1,
              ArrowRight: index + 1,
              ArrowUp: index + 1,
              Home: 0,
              End: last,
            } as Record<string, number>
          )[e.key];
          if (typeof target === "number") {
            e.preventDefault();
            setHover(Math.max(0, Math.min(last, target)));
          }
        }}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.round(last * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))));
        }}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.round(last * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))));
        }}
      >
        {[0, Math.floor(max / 2), max]
          .filter((n, i, a) => a.indexOf(n) === i)
          .map((n) => (
            <span key={n} className="absolute right-full mr-2 -translate-y-1/2" style={{ top: y(n) }}>
              {Intl.NumberFormat("en", { notation: "compact" }).format(n)}
            </span>
          ))}
        <svg
          viewBox="0 0 1000 192"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="h-full w-full overflow-visible"
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="white" stopOpacity=".15" />
              <stop offset="1" stopColor="white" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {[10, 51, 92, 133, 174].map((line) => (
            <path key={line} d={"M0 " + line + "H1000"} stroke="#292929" />
          ))}
          {previous && (
            <path
              d={trace(previous)}
              fill="none"
              stroke="#888"
              strokeDasharray="4 5"
              strokeWidth="1.4"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <path d={trace(current) + " L1000 174 H0 Z"} fill={`url(#${gradient})`} />
          <path
            d={trace(current)}
            stroke="white"
            fill="none"
            strokeLinejoin="round"
            strokeWidth="1.8"
            vectorEffect="non-scaling-stroke"
          />
          <path d={`M${x(index)} 5V174`} stroke="#999" vectorEffect="non-scaling-stroke" />
        </svg>
        <span
          className="absolute block size-2 -translate-x-1/2 -translate-y-1/2 bg-white rounded-full ring-4 ring-white/15"
          style={{ top: y(tip.value), left: x(index) / 10 + "%" }}
        />
        {empty && (
          <span className="absolute inset-x-0 top-1/2 text-center text-sm font-sans bg-[#090909]">
            No recorded {label.toLowerCase()} in this window.
          </span>
        )}
      </div>
      <div className="ml-10 flex justify-between">
        {[0, Math.floor(last / 2), last].map((i) => (
          <span key={i}>{current[i].day.slice(5)}</span>
        ))}
      </div>
    </div>
  );
}
