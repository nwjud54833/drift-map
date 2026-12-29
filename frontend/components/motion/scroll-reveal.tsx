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
import { MOTION_DURATION, MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";

type ScrollRevealProps = {
  children: ReactNode;
  className?: string;
  id?: string;
  stagger?: number;
  distance?: number;
  duration?: number;
  selector?: string;
  parallax?: number;
  start?: string;
  immediate?: boolean;
};

/**
 * Progressive scroll-triggered section reveal.
 *
 * SSR renders children at full opacity with zero hiding CSS, so content stays
 * completely readable when JavaScript or animations are disabled. Once hydrated
 * and when `prefers-reduced-motion: no-preference`, children gently lift into
 * place and clear inline transform/opacity properties for crisp hover states.
 */
export function ScrollReveal({
  children,
  className,
  id,
  stagger = 0.06,
  distance = 18,
  duration = MOTION_DURATION.reveal,
  selector = "[data-motion-item]",
  parallax = 0,
  start = "top 88%",
  immediate = false,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      ensureGsapCore();
      const root = ref.current;
      if (!root) return;

      let active = true;
      let mm: gsap.MatchMedia | null = null;

      const setup = async () => {
        const ScrollTrigger = await loadScrollTrigger();
        if (!active || !ref.current) return;

        mm = gsap.matchMedia(ref.current);
        mm.add(
          {
            motionOk: MOTION_MEDIA.allowed,
            isDesktop: MOTION_MEDIA.desktop,
            isMobile: MOTION_MEDIA.mobile,
          },
          (ctx) => {
            if (!ctx.conditions?.motionOk) return;
            const mobile = Boolean(ctx.conditions?.isMobile);
            const items = Array.from(root.querySelectorAll<HTMLElement>(selector));
            const targets = items.length > 0 ? items : [root];
            const travel = mobile ? Math.round(distance * 0.65) : distance;

            if (immediate) {
              gsap.from(targets, {
                y: travel,
                opacity: 0,
                duration: mobile ? duration * 0.85 : duration,
                stagger: items.length > 1 ? Math.min(stagger, mobile ? 0.04 : stagger) : 0,
                ease: MOTION_EASE.primary,
                clearProps: "transform,opacity",
              });
            } else {
              gsap.from(targets, {
                y: travel,
                opacity: 0,
                duration: mobile ? duration * 0.85 : duration,
                stagger: items.length > 1 ? Math.min(stagger, mobile ? 0.04 : stagger) : 0,
                ease: MOTION_EASE.primary,
                clearProps: "transform,opacity",
                scrollTrigger: {
                  trigger: root,
                  start,
                  once: true,
                },
              });
            }

            if (parallax !== 0 && !mobile) {
              gsap.fromTo(
                root,
                { y: parallax },
                {
                  y: -parallax,
                  ease: "none",
                  scrollTrigger: {
                    trigger: root,
                    start: "top bottom",
                    end: "bottom top",
                    scrub: 0.45,
                    invalidateOnRefresh: true,
                  },
                },
              );
            }

            // Batch newly mounted sections into a single ScrollTrigger refresh.
            scheduleScrollTriggerRefresh(ScrollTrigger);
          },
        );
      };

      const stopObserve = immediate
        ? (void setup(), () => {})
        : observeNearViewport(root, () => void setup(), "320px 0px");

      return () => {
        active = false;
        stopObserve();
        mm?.revert();
      };
    },
    { scope: ref },
  );

  return (
    <div ref={ref} id={id} className={className}>
      {children}
    </div>
  );
}
