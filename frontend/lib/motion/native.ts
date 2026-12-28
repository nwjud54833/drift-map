"use client";

import { useLayoutEffect, type RefObject } from "react";
import { MOTION_MEDIA, prefersReducedMotion } from "./presets";

const primary = "cubic-bezier(.165,.84,.44,1)";
const snappy = "cubic-bezier(.215,.61,.355,1)";

// Short, compositor-friendly UI feedback needs no animation runtime.
// Cancel only our own animation when the component leaves or motion is disabled.
export function enter(
  el: Element | null, from: Keyframe, duration: number, delay = 0, quick = false,
) {
  if (!el?.animate || prefersReducedMotion()) return;
  const media = matchMedia(MOTION_MEDIA.reduced);
  const animation = el.animate([from, {}], {
    duration, delay, fill: "backwards", easing: quick ? snappy : primary,
  });
  const end = () => media.removeEventListener("change", cancel);
  const cancel = () => { end(); animation.cancel(); };
  media.addEventListener("change", cancel);
  animation.onfinish = animation.oncancel = end;
  return cancel;
}

export function useEntrance(
  ref: RefObject<Element | null>, revision: unknown, from: Keyframe,
  duration: number, enabled = true, quick = false,
) {
  // Re-rendering an unchanged control must not replay its entrance.
  useLayoutEffect(() => {
    if (enabled) return enter(ref.current, from, duration, 0, quick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, enabled, ref]);
}

export function placeIndicator(pill: HTMLElement, x: number, width: number, animate: boolean, duration: number) {
  pill.style.transition = animate && !prefersReducedMotion()
    ? 'transform ' + duration + 'ms ' + primary + ', width ' + duration + 'ms ' + primary
    : "none";
  pill.style.transform = "translateX(" + x + "px)";
  pill.style.width = width + "px";
  pill.style.opacity = "1";
}
