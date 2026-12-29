"use client";

import { useRef, type ReactNode } from "react";
import {
  ensureGsapCore,
  gsap,
  loadScrollTrigger,
  scheduleScrollTriggerRefresh,
  useGSAP,
} from "@/lib/motion/gsap-config";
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

  useGSAP(
    () => {
      ensureGsapCore();
      const root = ref.current;
      if (!root) return;

      let active = true;
      let mm: gsap.MatchMedia | null = null;

      const run = () => {
        if (!active || !ref.current) return;
        mm = gsap.matchMedia(ref.current);
        mm.add(
          {
            motionOk: MOTION_MEDIA.allowed,
            isMobile: MOTION_MEDIA.mobile,
          },
          (ctx) => {
            if (!ctx.conditions?.motionOk) return;
            const mobile = Boolean(ctx.conditions?.isMobile);

            if (variant === "auth") {
              const card = root.querySelector(".auth-panel");
              const header = root.querySelector(".auth-header");
              const footer = root.querySelector(".auth-legal-footer");
              const tl = gsap.timeline({ defaults: { ease: MOTION_EASE.primary } });

              if (header) {
                tl.from(header, { opacity: 0, y: -6, duration: 0.28, clearProps: "transform,opacity" }, 0);
              }
              if (card) {
                tl.from(
                  card,
                  { opacity: 0, y: 14, scale: 0.99, duration: 0.42, clearProps: "transform,opacity" },
                  0.04,
                );
                const inner = card.querySelectorAll(
                  ".auth-brand-row, .auth-panel-heading, .auth-provider-list, .auth-divider, .auth-local-card, .auth-footer-section",
                );
                if (inner.length) {
                  tl.from(
                    inner,
                    {
                      opacity: 0,
                      y: 8,
                      duration: 0.3,
                      stagger: 0.04,
                      clearProps: "transform,opacity",
                    },
                    0.12,
                  );
                }
              }
              if (footer) {
                tl.from(footer, { opacity: 0, duration: 0.32, clearProps: "opacity" }, 0.24);
              }
              return;
            }

            if (variant === "workspace") {
              const targets = root.querySelectorAll(
                "header, .dm-account-panel, .dm-toolbar, #inputs, #radar, #workbench-inspector, [data-quota-level]",
              );
              if (targets.length) {
                gsap.from(targets, {
                  opacity: 0,
                  y: mobile ? 4 : 6,
                  duration: 0.24,
                  stagger: 0.025,
                  ease: MOTION_EASE.snappy,
                  clearProps: "transform,opacity",
                });
              }
              return;
            }

            if (variant === "docs") {
              const topItems = root.querySelectorAll(
                ".dm-docs-breadcrumb, .dm-docs-kicker, .dm-docs-title, .dm-docs-lead, .dm-docs-detail, .dm-docs-cta, .dm-docs-tool-header",
              );
              if (topItems.length) {
                gsap.from(topItems, {
                  opacity: 0,
                  y: mobile ? 6 : 10,
                  duration: 0.34,
                  stagger: 0.035,
                  ease: MOTION_EASE.primary,
                  clearProps: "transform,opacity",
                });
              }
              const cards = root.querySelectorAll(".dm-docs-card, .dm-docs-int-card");
              if (cards.length) {
                gsap.from(cards, {
                  opacity: 0,
                  y: 12,
                  duration: 0.38,
                  stagger: 0.04,
                  delay: 0.08,
                  ease: MOTION_EASE.primary,
                  clearProps: "transform,opacity",
                });
              }
              return;
            }

            // Marketing variant: /pricing, /downloads, /downloads/vscode, /downloads/cli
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
              if (!active || !ref.current) return;
              const scrollTargets = root.querySelectorAll(
                ".dl-registry, .dl-split, .dl-columns > section, .dm-downloads > section, .dm-plan-table, .dm-pricing > h2",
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
          },
        );
      };

      run();

      return () => {
        active = false;
        mm?.revert();
      };
    },
    { scope: ref, dependencies: [variant] },
  );

  return (
    <div ref={ref} className={className} data-page-motion={variant}>
      {children}
    </div>
  );
}
