"use client";

import { useRef } from "react";
import { useMotion } from "@/lib/motion/use-motion";
import { MOTION_MEDIA } from "@/lib/motion/presets";

const HERO_PATH_PRIMARY = "M 60 360 C 170 280, 260 220, 390 250 C 500 274, 590 175, 720 198";
const HERO_PATH_UPPER = "M 130 165 C 260 110, 410 155, 550 120 C 640 96, 705 128, 760 150";
const HERO_PATH_LOWER = "M 95 455 C 250 400, 360 370, 495 340 C 610 315, 690 295, 770 250";

/**
 * Subtle SVG API connection traces behind the hero terrain model with
 * travelling data pulses powered by GSAP MotionPathPlugin.
 * Lazy-loaded inside the hero so it never blocks initial LCP text paint.
 */
export function HeroFlowLines({ hasBreaking }: { hasBreaking: boolean }) {
  const svgRef = useRef<SVGSVGElement>(null);

  useMotion(
    ({ gsap, loadScrollTrigger, loadMotionPath }) => {
      const svg = svgRef.current;
      if (!svg) return;

      let active = true;
      let mm: gsap.MatchMedia | null = null;
      let rafId = 0;

      // Defer MotionPathPlugin init by one frame so hero heading LCP paints first.
      rafId = window.requestAnimationFrame(() => {
        void Promise.all([loadScrollTrigger(), loadMotionPath()]).then(() => {
          if (!active || !svgRef.current) return;
          mm = gsap.matchMedia(svgRef.current);
          mm.add(
            {
              motionOk: MOTION_MEDIA.allowed,
              isDesktop: MOTION_MEDIA.desktop,
            },
            (ctx) => {
              if (!ctx.conditions?.motionOk) return;
              const desktop = Boolean(ctx.conditions?.isDesktop);

              const drawPaths = svg.querySelectorAll<SVGPathElement>("path[data-draw]");
              drawPaths.forEach((path, i) => {
                const len = path.getTotalLength();
                gsap.fromTo(
                  path,
                  { strokeDasharray: len, strokeDashoffset: len, opacity: 0 },
                  {
                    strokeDashoffset: 0,
                    opacity: 1,
                    duration: 1.05,
                    delay: 0.18 + i * 0.14,
                    ease: "power2.out",
                    clearProps: "strokeDasharray,strokeDashoffset",
                  },
                );
              });

              const pulses = [
                { el: "[data-pulse='primary']", path: "#hero-path-primary", duration: desktop ? 3.8 : 4.6, delay: 0.5 },
                { el: "[data-pulse='upper']", path: "#hero-path-upper", duration: desktop ? 4.4 : 5.2, delay: 1.2 },
                { el: "[data-pulse='lower']", path: "#hero-path-lower", duration: desktop ? 5.0 : 5.8, delay: 2.0 },
              ];

              pulses.forEach(({ el, path, duration, delay }) => {
                const node = svg.querySelector(el);
                if (!node) return;
                gsap.to(node, {
                  duration,
                  delay,
                  repeat: 0,
                  scrollTrigger: { trigger: svg, start: "top bottom", end: "bottom top", toggleActions: "play pause restart pause" },
                  ease: "power1.inOut",
                  motionPath: {
                    path,
                    align: path,
                    alignOrigin: [0.5, 0.5],
                  },
                  keyframes: [
                    { opacity: 0, duration: 0.12 },
                    { opacity: 0.92, duration: 0.18 },
                    { opacity: 0.92, duration: duration * 0.62 },
                    { opacity: 0, duration: 0.2 },
                  ],
                });
              });
            },
          );
        }).catch(() => mm?.revert());
      });

      return () => {
        active = false;
        window.cancelAnimationFrame(rafId);
        mm?.revert();
      };
    },
    hasBreaking,
  );

  const pulseColor = hasBreaking ? "var(--dm-breaking)" : "var(--dm-safe)";

  return (
    <svg
      ref={svgRef}
      className="hero-flow-svg"
      viewBox="0 0 820 560"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <path id="hero-path-primary" data-draw="1" className="hero-flow-path" d={HERO_PATH_PRIMARY} />
      <path
        id="hero-path-upper"
        data-draw="2"
        className={hasBreaking ? "hero-flow-path-accent" : "hero-flow-path-safe"}
        d={HERO_PATH_UPPER}
      />
      <path id="hero-path-lower" data-draw="3" className="hero-flow-path" d={HERO_PATH_LOWER} />

      <circle className="hero-flow-node" cx="60" cy="360" r="3" />
      <circle className="hero-flow-node" cx="130" cy="165" r="2.5" />
      <circle className="hero-flow-node" cx="720" cy="198" r="3" />
      <circle className="hero-flow-node" cx="760" cy="150" r="2.5" />

      <circle className="hero-flow-pulse" data-pulse="primary" cx="60" cy="360" r="3.2" fill="#e5e5e5" opacity="0" />
      <circle className="hero-flow-pulse" data-pulse="upper" cx="130" cy="165" r="3" fill={pulseColor} opacity="0" />
      <circle className="hero-flow-pulse" data-pulse="lower" cx="95" cy="455" r="2.6" fill="#c0c0c0" opacity="0" />
    </svg>
  );
}
