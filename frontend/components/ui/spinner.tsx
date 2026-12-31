import type { CSSProperties } from "react";

export type SpinnerVariant =
  | "plane"
  | "chase"
  | "bounce"
  | "wave"
  | "pulse"
  | "flow"
  | "swing"
  | "circle"
  | "circle-fade"
  | "grid"
  | "fold"
  | "wander";

export interface SpinnerProps {
  /** Which SpinKit animation to render. Defaults to `"grid"`. */
  variant?: SpinnerVariant;
  /** Size in px (or CSS length) assigned to `--sk-size`. Defaults to `28`. */
  size?: number | string;
  /** Color assigned to `--sk-color`. Defaults to `currentColor`. */
  color?: string;
  /** Center horizontally via `.sk-center`. */
  center?: boolean;
  /** Accessible status label when rendered standalone. Omit when paired with visible status text. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

const VARIANT_CONFIG: Record<SpinnerVariant, { rootClass: string; childClass?: string; count: number }> = {
  plane: { rootClass: "sk-plane", count: 0 },
  chase: { rootClass: "sk-chase", childClass: "sk-chase-dot", count: 6 },
  bounce: { rootClass: "sk-bounce", childClass: "sk-bounce-dot", count: 2 },
  wave: { rootClass: "sk-wave", childClass: "sk-wave-rect", count: 5 },
  pulse: { rootClass: "sk-pulse", count: 0 },
  flow: { rootClass: "sk-flow", childClass: "sk-flow-dot", count: 3 },
  swing: { rootClass: "sk-swing", childClass: "sk-swing-dot", count: 2 },
  circle: { rootClass: "sk-circle", childClass: "sk-circle-dot", count: 12 },
  "circle-fade": { rootClass: "sk-circle-fade", childClass: "sk-circle-fade-dot", count: 12 },
  grid: { rootClass: "sk-grid", childClass: "sk-grid-cube", count: 9 },
  fold: { rootClass: "sk-fold", childClass: "sk-fold-cube", count: 4 },
  wander: { rootClass: "sk-wander", childClass: "sk-wander-cube", count: 4 },
};

type SpinnerStyle = CSSProperties & {
  "--sk-size"?: string;
  "--sk-color"?: string;
};

/**
 * Pure-CSS SpinKit loading indicator themed with `--sk-size` / `--sk-color`.
 * Defaults to `aria-hidden="true"` when used decoratively next to status text;
 * pass `label` when rendering the spinner on its own.
 */
export function Spinner({
  variant = "grid",
  size = 28,
  color,
  center = false,
  label,
  className,
  style,
}: SpinnerProps) {
  const { rootClass, childClass, count } = VARIANT_CONFIG[variant];
  const cssVars: SpinnerStyle = {
    "--sk-size": typeof size === "number" ? `${size}px` : size,
    ...(color ? { "--sk-color": color } : null),
    ...style,
  };
  const classes = [rootClass, center ? "sk-center" : "", className ?? ""].filter(Boolean).join(" ");

  return (
    <span
      className={classes}
      style={cssVars}
      {...(label ? { role: "status", "aria-label": label } : { "aria-hidden": true })}
    >
      {childClass
        ? Array.from({ length: count }, (_, index) => <span key={index} className={childClass} />)
        : null}
    </span>
  );
}
