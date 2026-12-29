"use client";

import { useRef, type ReactNode } from "react";
import {
  ensureGsapCore,
  gsap,
  loadScrollTrigger,
  observeNearViewport,
  scheduleScrollTriggerRefresh,
  useGSAP,
} from "@/lib/motion/gsap-config";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";

/**
 * Progressive reveal wrapper for code blocks.
 * Uses a GPU-friendly clip-path + slight vertical slide once on scroll, then
 * clears inline styles so horizontal code scrolling and selection stay crisp.
 */
export function CodeBlockReveal({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      ensureGsapCore();
      const root = ref.current;
      if (!root) return;

      let active = true;
      let mm: gsap.MatchMedia | null = null;

      const init = () => {
        void loadScrollTrigger().then((ScrollTrigger) => {
          if (!active || !ref.current) return;
          mm = gsap.matchMedia(ref.current);
          mm.add(MOTION_MEDIA.allowed, () => {
            const pre = root.querySelector("pre");
            const header = root.querySelector(".dm-docs-code-head");
            const tl = gsap.timeline({
              scrollTrigger: {
                trigger: root,
                start: "top 90%",
                once: true,
              },
            });

            tl.from(root, {
              y: 12,
              opacity: 0,
              duration: 0.42,
              ease: MOTION_EASE.primary,
              clearProps: "transform,opacity",
            });

            if (header) {
              tl.from(
                header,
                { opacity: 0, duration: 0.24, ease: MOTION_EASE.snappy, clearProps: "opacity" },
                "-=0.28",
              );
            }

            if (pre) {
              tl.fromTo(
                pre,
                { clipPath: "inset(0 100% 0 0)" },
                {
                  clipPath: "inset(0 0% 0 0)",
                  duration: 0.52,
                  ease: MOTION_EASE.expo,
                  clearProps: "clipPath",
                },
                "-=0.22",
              );
            }
            scheduleScrollTriggerRefresh(ScrollTrigger);
          });
        });
      };

      const stopObserve = observeNearViewport(root, init, "280px 0px");

      return () => {
        active = false;
        stopObserve();
        mm?.revert();
      };
    },
    { scope: ref },
  );

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
