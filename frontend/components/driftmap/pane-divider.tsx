import { useState } from "react";

/** Column resizing stays local to the divider so dragging never reparses editor drafts. */
export function PaneDivider({ side }: { side: "inputs" | "inspector" }) {
  const inputs = side === "inputs";
  const initial = inputs ? 30 : 26;
  const min = inputs ? 25 : 22;
  const max = inputs ? 37 : 31;
  const [size, setSize] = useState(initial);
  function resize(element: HTMLElement, percent: number) {
    const value = Math.min(max, Math.max(min, Math.round(percent * 10) / 10));
    element.parentElement?.style.setProperty("--" + side, value + "%");
    setSize(value);
  }

  return <div role="separator" aria-label={inputs ? "Editor width" : "Inspector width"}
    aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max}
    aria-valuenow={size} aria-valuetext={size + "%"} tabIndex={0} className="pane-divider"
    title="Drag or use arrow keys to resize. Double-click to reset."
    onDoubleClick={e => resize(e.currentTarget, initial)}
    onKeyDown={e => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        resize(e.currentTarget, size + ((e.key === "ArrowLeft") === inputs ? -1 : 1));
      }
      if (e.key === "Home") { e.preventDefault(); resize(e.currentTarget, initial); }
    }}
    onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
    onPointerMove={e => {
      const grid = e.currentTarget.parentElement;
      if (!grid || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const rect = grid.getBoundingClientRect();
      resize(e.currentTarget, 100 * (inputs ? e.clientX - rect.left : rect.right - e.clientX) / rect.width);
    }}
  />;
}
