"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";

type ScrollTriggerModule = typeof import("gsap/ScrollTrigger")["ScrollTrigger"];
type SplitTextModule = typeof import("gsap/SplitText")["SplitText"];
type FlipModule = typeof import("gsap/Flip")["Flip"];
type MotionPathModule = typeof import("gsap/MotionPathPlugin")["MotionPathPlugin"];

let registeredCore = false;
let scrollTriggerPromise: Promise<ScrollTriggerModule> | null = null;
let splitTextPromise: Promise<SplitTextModule> | null = null;
let flipPromise: Promise<FlipModule> | null = null;
let motionPathPromise: Promise<MotionPathModule> | null = null;

export function ensureGsapCore() {
  if (typeof window === "undefined") return gsap;
  if (!registeredCore) {
    gsap.registerPlugin(useGSAP);
    gsap.config({ nullTargetWarn: false });
    registeredCore = true;
  }
  return gsap;
}

/**
 * Lazy-load GSAP plugins on the client only so non-essential animation code
 * stays out of the critical SSR/initial hydration bundle.
 */
export function loadScrollTrigger(): Promise<ScrollTriggerModule> {
  ensureGsapCore();
  if (!scrollTriggerPromise) {
    scrollTriggerPromise = import("gsap/ScrollTrigger").then(({ ScrollTrigger }) => {
      gsap.registerPlugin(ScrollTrigger);
      return ScrollTrigger;
    });
  }
  return scrollTriggerPromise;
}

export function loadSplitText(): Promise<SplitTextModule> {
  ensureGsapCore();
  if (!splitTextPromise) {
    splitTextPromise = import("gsap/SplitText").then(({ SplitText }) => {
      gsap.registerPlugin(SplitText);
      return SplitText;
    });
  }
  return splitTextPromise;
}

export function loadFlip(): Promise<FlipModule> {
  ensureGsapCore();
  if (!flipPromise) {
    flipPromise = import("gsap/Flip").then(({ Flip }) => {
      gsap.registerPlugin(Flip);
      return Flip;
    });
  }
  return flipPromise;
}

export function loadMotionPath(): Promise<MotionPathModule> {
  ensureGsapCore();
  if (!motionPathPromise) {
    motionPathPromise = import("gsap/MotionPathPlugin").then(({ MotionPathPlugin }) => {
      gsap.registerPlugin(MotionPathPlugin);
      return MotionPathPlugin;
    });
  }
  return motionPathPromise;
}

/**
 * Helper for creating a scoped gsap.matchMedia context with cleanup safety
 * when animations depend on lazily loaded GSAP plugins.
 */
export function createScopedMatchMedia(scope: Element | null) {
  ensureGsapCore();
  if (!scope || typeof window === "undefined") return null;
  return gsap.matchMedia(scope);
}

/**
 * Shared Flip helper for subtle active pill/tab indicators.
 * Gracefully degrades to instant DOM update when reduced motion is preferred.
 */
export async function animateFlipTarget(
  container: Element | null,
  selector: string,
  applyDomChange: () => void,
  options: { duration?: number; ease?: string } = {},
) {
  if (!container || typeof window === "undefined") {
    applyDomChange();
    return;
  }
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced) {
    applyDomChange();
    return;
  }
  const Flip = await loadFlip();
  const targets = container.querySelectorAll(selector);
  if (!targets.length) {
    applyDomChange();
    return;
  }
  const state = Flip.getState(targets);
  applyDomChange();
  Flip.from(state, {
    duration: options.duration ?? 0.28,
    ease: options.ease ?? "power3.out",
    simple: true,
    overwrite: true,
  });
}

let refreshRaf: number | null = null;

/**
 * Batch multiple component mounts into a single ScrollTrigger.refresh() pass
 * per animation frame to avoid repeated forced synchronous layout reflows.
 */
export function scheduleScrollTriggerRefresh(ScrollTrigger: ScrollTriggerModule) {
  if (typeof window === "undefined" || refreshRaf !== null) return;
  refreshRaf = window.requestAnimationFrame(() => {
    refreshRaf = null;
    ScrollTrigger.refresh(false);
  });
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

export { gsap, useGSAP };
