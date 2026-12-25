"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { ensureGsapCore, gsap } from "@/lib/motion/gsap-config";
import { MOTION_DURATION, MOTION_EASE, prefersReducedMotion } from "@/lib/motion/presets";

export function ControlDisclosure({ label, compact, children }: { label: string; compact?: ReactNode; children: ReactNode }) {
  const root = useRef<HTMLDetailsElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const chevronRef = useRef<SVGSVGElement>(null);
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

    if (!panel || prefersReducedMotion()) {
      finish();
      return;
    }

    ensureGsapCore();
    closingRef.current = true;
    gsap.killTweensOf(panel);
    if (chevronRef.current) {
      gsap.to(chevronRef.current, { rotation: 0, duration: MOTION_DURATION.micro, ease: MOTION_EASE.exit });
    }
    gsap.to(panel, {
      opacity: 0,
      y: -5,
      scale: 0.985,
      duration: 0.14,
      ease: MOTION_EASE.exit,
      clearProps: "transform,opacity",
      onComplete: finish,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (panel && !prefersReducedMotion()) {
      ensureGsapCore();
      gsap.killTweensOf(panel);
      gsap.fromTo(
        panel,
        { opacity: 0, y: -6, scale: 0.98 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.22,
          ease: MOTION_EASE.primary,
          clearProps: "transform,opacity",
        },
      );
      const items = panel.querySelectorAll<HTMLElement>(":scope > a, :scope > button, :scope > select");
      if (items.length) {
        gsap.fromTo(
          items,
          { opacity: 0, x: -4 },
          {
            opacity: 1,
            x: 0,
            duration: 0.18,
            stagger: 0.022,
            ease: MOTION_EASE.snappy,
            clearProps: "transform,opacity",
          },
        );
      }
      if (chevronRef.current) {
        gsap.to(chevronRef.current, { rotation: 180, duration: 0.2, ease: MOTION_EASE.primary });
      }
    }

    const closeOutside = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) animateClose(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      if (panel) gsap.killTweensOf(panel);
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
          if (chevronRef.current && !prefersReducedMotion()) {
            gsap.to(chevronRef.current, { rotation: 0, duration: MOTION_DURATION.micro, ease: MOTION_EASE.exit });
          }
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
        <ChevronDown ref={chevronRef} size={13} aria-hidden="true" />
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
