"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { MOTION_MEDIA } from "./presets";

type Setup = (runtime: typeof import("./gsap-config")) => void | (() => void);

// Only the marketing timelines load this chunk. Each new preference or route
// invalidates pending imports before any animation can attach to a stale node.
export function useMotion(setup: Setup, revision?: string | boolean, enabled = true) {
  const current = useRef(setup);
  useLayoutEffect(() => { current.current = setup; });
  useEffect(() => {
    if (!enabled) return;
    const media = matchMedia(MOTION_MEDIA.allowed);
    let generation = 0;
    let dispose: ReturnType<Setup>;
    function sync() {
      const request = ++generation;
      dispose?.();
      dispose = undefined;
      if (!media.matches) return;
      void import("./gsap-config").then(runtime => {
        if (request === generation) dispose = current.current(runtime);
      }, () => { /* Keep server-rendered content usable offline. */ });
    }
    media.addEventListener("change", sync);
    sync();
    return () => {
      ++generation;
      media.removeEventListener("change", sync);
      dispose?.();
    };
  }, [revision, enabled]);
}

/**
 * Defer loading/initializing below-the-fold GSAP plugins until a section
 * approaches the viewport, keeping mobile initial hydration and TBT lean
 * without changing any visible scroll animation.
 */
export function observeNearViewport(
  target: Element,
  onEnter: () => void,
  rootMargin = "320px 0px",
): () => void {
  if (typeof window === "undefined") return () => {};
  if (typeof IntersectionObserver === "undefined") {
    onEnter();
    return () => {};
  }
  const rect = target.getBoundingClientRect();
  if (rect.top <= window.innerHeight + 320 && rect.bottom >= -320) {
    onEnter();
    return () => {};
  }
  let fired = false;
  const observer = new IntersectionObserver(
    (entries) => {
      if (fired) return;
      if (entries.some((entry) => entry.isIntersecting)) {
        fired = true;
        observer.disconnect();
        onEnter();
      }
    },
    { rootMargin },
  );
  observer.observe(target);
  return () => observer.disconnect();
}
