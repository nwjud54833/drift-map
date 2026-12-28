"use client";

import { useEffect } from "react";
import { MOTION_MEDIA } from "@/lib/motion/presets";

export function marketingRoute(path: string) {
  return ["/", "/pricing", "/downloads", "/downloads/cli", "/downloads/vscode"].includes(path);
}

// Native navigation owns URL fragments, focus, popstate and scroll restoration.
// Only ease a mouse wheel on the document itself.
export function MarketingScroll({ path }: { path: string }) {
  useEffect(() => {
    if (!marketingRoute(path)) return;
    const media = matchMedia(MOTION_MEDIA.allowed + " and (pointer: fine)");
    let dispose: (() => void) | undefined;
    let version = 0;
    function configure() {
      const epoch = ++version;
      dispose?.();
      dispose = undefined;
      if (!media.matches) return;
      void Promise.all([import("lenis"), import("@/lib/motion/gsap-config").then(async runtime => ({
        gsap: runtime.gsap, trigger: await runtime.loadScrollTrigger(),
      }))]).then(([{default: Lenis}, {gsap, trigger}]) => {
        if (epoch !== version) return;
        const lenis = new Lenis({
          autoRaf: false, syncTouch: false, anchors: false, lerp: 0.17,
          allowNestedScroll: true,
          prevent: node => node instanceof Element && !!node.closest("textarea, input, select, [contenteditable], [role=dialog], dialog, details[open], pre, [data-lenis-prevent]"),
          virtualScroll: ({event}) => !event.ctrlKey && !document.querySelector('dialog[open], [aria-modal="true"]'),
        });
        // Wake only for wheel input. Cap elapsed time after idle or tab suspension.
        let elapsed = 1;
        let ticking = false;
        const tick = (_: number, delta: number) => {
          elapsed += Math.min(32, delta);
          lenis.raf(elapsed);
          if (lenis.isScrolling !== "smooth") { ticking = false; gsap.ticker.remove(tick); }
        };
        lenis.on("virtual-scroll", ({event}) => {
          if (!ticking && event.type === "wheel" && !document.hidden) {
            ticking = true;
            gsap.ticker.add(tick);
          }
        });
        const cancel = () => {
          ticking = false;
          gsap.ticker.remove(tick);
          if (lenis.isScrolling === "smooth") lenis.reset();
        };
        const key = (e: KeyboardEvent) => {
          if (["Home","End","ArrowDown","ArrowUp","PageDown","PageUp"," ","Tab"].includes(e.key)) cancel();
        };
        const anchor = (e: MouseEvent) => {
          if (e.target instanceof Element && e.target.closest("a[href]")) cancel();
        };
        lenis.on("scroll", () => trigger.update());
        window.addEventListener("keydown", key);
        window.addEventListener("click", anchor, true);
        window.addEventListener("popstate", cancel);
        window.addEventListener("pageshow", cancel);
        document.addEventListener("visibilitychange", cancel);
        dispose = () => {
          gsap.ticker.remove(tick);
          lenis.destroy();
          window.removeEventListener("keydown", key);
          window.removeEventListener("click", anchor, true);
          window.removeEventListener("popstate", cancel);
          window.removeEventListener("pageshow", cancel);
          document.removeEventListener("visibilitychange", cancel);
        };
      }).catch(() => { /* Native scrolling remains available without the optional chunk. */ });
    }
    media.addEventListener("change", configure);
    configure();
    return () => {
      ++version;
      media.removeEventListener("change", configure);
      dispose?.();
    };
  }, [path]);
  return null;
}
