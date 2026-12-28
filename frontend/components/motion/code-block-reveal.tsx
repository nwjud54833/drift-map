"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { enter } from "@/lib/motion/native";
import { prefersReducedMotion } from "@/lib/motion/presets";

/**
 * Progressive reveal wrapper for code blocks.
 * Uses a GPU-friendly clip-path + slight vertical slide once on scroll, then
 * clears inline styles so horizontal code scrolling and selection stay crisp.
 */
export function CodeBlockReveal({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root || prefersReducedMotion() || !("IntersectionObserver" in window)) return;
    const stops: Array<(() => void) | undefined> = [];
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      stops.push(
        enter(root, { opacity: 0, transform: "translateY(12px)" }, 420),
        enter(root.querySelector(".dm-docs-code-head"), { opacity: 0 }, 240, 140, true),
        enter(root.querySelector("pre"), { clipPath: "inset(0 100% 0 0)" }, 520, 200),
      );
    }, { rootMargin: "0px 0px -10% 0px" });
    observer.observe(root);
    return () => { observer.disconnect(); stops.forEach(stop => stop?.()); };
  }, []);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
