"use client";

import gsap from "gsap";


type ScrollTriggerModule = typeof import("gsap/ScrollTrigger")["ScrollTrigger"];
type SplitTextModule = typeof import("gsap/SplitText")["SplitText"];
type FlipModule = typeof import("gsap/Flip")["Flip"];
type MotionPathModule = typeof import("gsap/MotionPathPlugin")["MotionPathPlugin"];

let scrollTriggerPromise: Promise<ScrollTriggerModule> | null = null;
let splitTextPromise: Promise<SplitTextModule> | null = null;
let flipPromise: Promise<FlipModule> | null = null;
let motionPathPromise: Promise<MotionPathModule> | null = null;

export { gsap };

/**
 * Lazy-load GSAP plugins on the client only so non-essential animation code
 * stays out of the critical SSR/initial hydration bundle.
 */
export function loadScrollTrigger(): Promise<ScrollTriggerModule> {
  if (!scrollTriggerPromise) {
    scrollTriggerPromise = import("gsap/ScrollTrigger").then(({ ScrollTrigger }) => {
      gsap.registerPlugin(ScrollTrigger);
      return ScrollTrigger;
    });
  }
  return scrollTriggerPromise;
}

export function loadSplitText(): Promise<SplitTextModule> {
  if (!splitTextPromise) {
    splitTextPromise = import("gsap/SplitText").then(({ SplitText }) => {
      gsap.registerPlugin(SplitText);
      return SplitText;
    });
  }
  return splitTextPromise;
}

export function loadFlip(): Promise<FlipModule> {
  if (!flipPromise) {
    flipPromise = import("gsap/Flip").then(({ Flip }) => {
      gsap.registerPlugin(Flip);
      return Flip;
    });
  }
  return flipPromise;
}

export function loadMotionPath(): Promise<MotionPathModule> {
  if (!motionPathPromise) {
    motionPathPromise = import("gsap/MotionPathPlugin").then(({ MotionPathPlugin }) => {
      gsap.registerPlugin(MotionPathPlugin);
      return MotionPathPlugin;
    });
  }
  return motionPathPromise;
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
