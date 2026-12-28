"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { enter } from "@/lib/motion/native";
import { useMotion } from "@/lib/motion/use-motion";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";

export type PageMotionVariant = "marketing" | "docs" | "auth" | "workspace";

/**
 * Consistent, restrained motion orchestrator for secondary pages.
 *
 * Inside authenticated/utility areas (`workspace` / `docs` / `auth`), motion is
 * deliberately faster and subtler so usability always comes first.
 */
export function PageMotion({
  children,
  variant = "marketing",
  className,
}: {
  children: ReactNode;
  variant?: PageMotionVariant;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || variant === "marketing" || matchMedia(MOTION_MEDIA.reduced).matches) return;
    const mobile = matchMedia(MOTION_MEDIA.mobile).matches;
    const stops: Array<(() => void) | undefined> = [];
    function reveal(selector: string, y: number, ms: number, delay = 0, stagger = 0, scale = 1) {
      root?.querySelectorAll(selector).forEach((el, i) => {
        const transform = "translateY(" + y + "px) scale(" + scale + ")";
        stops.push(enter(el, { opacity: 0, transform }, ms, delay + stagger * i, variant === "workspace"));
      });
    }
    if (variant === "auth") {
      reveal(".auth-header", -6, 280);
      reveal(".auth-panel", 14, 420, 40, 0, .99);
      reveal(".auth-brand-row, .auth-panel-heading, .auth-provider-list, .auth-divider, .auth-local-card, .auth-footer-section", 8, 300, 120, 40);
      reveal(".auth-legal-footer", 0, 320, 240);
    } else if (variant === "workspace") {
      reveal("header, .dm-account-panel, .dm-toolbar, #inputs, #radar, #workbench-inspector, [data-quota-level]", mobile ? 4 : 6, 240, 0, 25);
    } else {
      reveal(".dm-docs-breadcrumb, .dm-docs-kicker, .dm-docs-title, .dm-docs-lead, .dm-docs-detail, .dm-docs-cta, .dm-docs-tool-header", mobile ? 6 : 10, 340, 0, 35);
      reveal(".dm-docs-card, .dm-docs-int-card", 12, 380, 80, 40);
    }
    return () => stops.forEach(stop => stop?.());
  }, [variant]);

  useMotion(
    ({ gsap, loadScrollTrigger, scheduleScrollTriggerRefresh }) => {
      const root = ref.current;
      if (!root) return;
      let active = true;
      const mm = gsap.matchMedia(root);
      mm.add({ mobile: MOTION_MEDIA.mobile, desktop: MOTION_MEDIA.desktop }, (ctx) => {
        const mobile = Boolean(ctx.conditions?.mobile);
        const heroTargets = root.querySelectorAll(
          ".dl-back, .dl-intro > *, .dl-product > *, .dm-pricing > header > *",
        );
        if (heroTargets.length) {
          gsap.from(heroTargets, {
            opacity: 0,
            y: mobile ? 8 : 14,
            duration: 0.45,
            stagger: 0.055,
            ease: MOTION_EASE.primary,
            clearProps: "transform,opacity",
          });
        }

        const cardItems = root.querySelectorAll(".dl-cards > article, .dm-tiers > article");
        if (cardItems.length) {
          gsap.from(cardItems, {
            opacity: 0,
            y: mobile ? 10 : 18,
            duration: 0.48,
            stagger: 0.075,
            delay: 0.1,
            ease: MOTION_EASE.primary,
            clearProps: "transform,opacity",
          });
        }

        void loadScrollTrigger().then((ScrollTrigger) => {
          if (!active || !ref.current || ctx.isReverted || !window.matchMedia(MOTION_MEDIA.allowed).matches) return;
          ctx.add(() => {
            const scrollTargets = root.querySelectorAll(
              ".dl-registry, .dl-split, .dl-columns > section, .dm-downloads > section:not(.dl-columns), .dm-plan-table, .dm-pricing > h2",
            );
            scrollTargets.forEach((el) => {
              // Skip elements already inside the initial viewport entrance
              if (el.closest(".dl-cards, .dm-tiers")) return;
              gsap.from(el, {
                opacity: 0,
                y: mobile ? 8 : 16,
                duration: 0.46,
                ease: MOTION_EASE.primary,
                clearProps: "transform,opacity",
                scrollTrigger: {
                  trigger: el,
                  start: "top 90%",
                  once: true,
                },
              });
            });

            const figures = root.querySelectorAll(".dl-split figure, .dl-commands li");
            if (figures.length) {
              figures.forEach((fig) => {
                gsap.from(fig, {
                  opacity: 0,
                  y: 12,
                  duration: 0.44,
                  ease: MOTION_EASE.primary,
                  clearProps: "transform,opacity",
                  scrollTrigger: {
                    trigger: fig,
                    start: "top 92%",
                    once: true,
                  },
                });
              });
            }

            scheduleScrollTriggerRefresh(ScrollTrigger);
          });
        }).catch(() => mm.revert());
      });
      return () => {
        active = false;
        mm.revert();
      };
    },
    variant,
    variant === "marketing",
  );

  return (
    <div ref={ref} className={className} data-page-motion={variant}>
      {children}
    </div>
  );
}
