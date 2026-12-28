/**
 * Shared DriftMap motion tokens — tuned for a restrained, machined
 * black-and-silver aesthetic inspired by Linear, Vercel, and Stripe.
 */
export const MOTION_EASE = {
  primary: "power3.out",
  expo: "expo.out",
  snappy: "power2.out",
  inOut: "power2.inOut",
  exit: "power2.in",
} as const;

export const MOTION_DURATION = {
  micro: 0.16,
  quick: 0.28,
  base: 0.48,
  reveal: 0.62,
  heroLine: 0.68,
  pulse: 3.4,
} as const;

export const MOTION_MEDIA = {
  reduced: "(prefers-reduced-motion: reduce)",
  allowed: "(prefers-reduced-motion: no-preference)",
  desktop: "(min-width: 769px)",
  mobile: "(max-width: 768px)",
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia(MOTION_MEDIA.reduced).matches;
}
