"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { enter } from "@/lib/motion/native";
import { prefersReducedMotion } from "@/lib/motion/presets";

export function ControlDisclosure({ label, compact, children }: { label: string; compact?: ReactNode; children: ReactNode }) {
  const root = useRef<HTMLDetailsElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const exit = useRef<Animation | null>(null);
  const closingRef = useRef(false);
  const [open, setOpen] = useState(false);

  const animateClose = useCallback((returnFocus = false) => {
    const details = root.current;
    const panel = panelRef.current;
    if (!details || !details.open || closingRef.current) return;

    const finish = () => {
      closingRef.current = false;
      details.open = false;
      setOpen(false);
      if (returnFocus) details.querySelector("summary")?.focus();
    };

    if (!panel?.animate || prefersReducedMotion()) {
      finish();
      return;
    }

    closingRef.current = true;
    const animation = panel.animate(
      [{}, { opacity: 0, transform: "translateY(-5px) scale(.985)" }],
      { duration: 140, easing: "cubic-bezier(.55,.055,.675,.19)" },
    );
    exit.current = animation;
    animation.onfinish = finish;
  }, []);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const cancel = enter(panel, { opacity: 0, transform: "translateY(-6px) scale(.98)" }, 220);
    const items = panel?.querySelectorAll(":scope > a, :scope > button, :scope > select") ?? [];
    const stops = Array.from(items, (el, i) =>
      enter(el, { opacity: 0, transform: "translateX(-4px)" }, 180, i * 22, true));

    const closeOutside = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) animateClose(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      cancel?.();
      stops.forEach(stop => stop?.());
      exit.current?.cancel();
      exit.current = null;
    };
  }, [open, animateClose]);

  return (
    <details
      ref={root}
      className="dm-disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open) {
          closingRef.current = false;
          setOpen(true);
        } else {
          setOpen(false);
        }
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          animateClose(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && root.current?.open) {
          event.preventDefault();
          event.stopPropagation();
          animateClose(true);
        }
      }}
    >
      <summary
        aria-label={compact ? label : undefined}
        title={compact ? label : undefined}
        onClick={(event) => {
          if (root.current?.open && !prefersReducedMotion()) {
            event.preventDefault();
            animateClose(false);
          }
        }}
      >
        {compact ? (
          <>
            <span className="disclosure-text">{label}</span>
            <span className="disclosure-icon">{compact}</span>
          </>
        ) : (
          label
        )}
        <ChevronDown size={13} aria-hidden="true" />
      </summary>
      <div
        ref={panelRef}
        className="dm-disclosure-content"
        onClick={(event) => {
          if ((event.target as Element).closest("a,button") && root.current) {
            animateClose(true);
          }
        }}
      >
        {children}
      </div>
    </details>
  );
}
