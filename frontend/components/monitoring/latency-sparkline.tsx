"use client";

interface LatencySparklineProps {
  values: readonly number[];
  thresholdMs: number;
  width?: number;
  height?: number;
}

/**
 * Pure SVG sparkline for measured monitor latencies (CSP-safe, zero chart dependencies).
 */
export function LatencySparkline({ values, thresholdMs, width = 96, height = 24 }: LatencySparklineProps) {
  if (!values.length) {
    return <span className="font-mono text-xs text-zinc-500">—</span>;
  }
  const max = Math.max(thresholdMs, ...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(1, max - min);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const pts = values
    .map((v, i) => {
      const x = (i * step).toFixed(1);
      const y = (height - 3 - ((v - min) / span) * (height - 6)).toFixed(1);
      return `${x},${y}`;
    })
    .join(" ");
  const last = values[values.length - 1];
  const stroke = last > thresholdMs ? "#fbbf24" : "#34d399";
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Latency trend: latest ${last} milliseconds`}
      className="overflow-visible"
    >
      <line
        x1={0}
        x2={width}
        y1={(height - 3 - ((thresholdMs - min) / span) * (height - 6)).toFixed(1)}
        y2={(height - 3 - ((thresholdMs - min) / span) * (height - 6)).toFixed(1)}
        stroke="rgba(255,255,255,0.16)"
        strokeDasharray="2 2"
      />
      {values.length > 1 ? (
        <polyline fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" points={pts} />
      ) : (
        <circle cx={width / 2} cy={height / 2} r="2.5" fill={stroke} />
      )}
    </svg>
  );
}
