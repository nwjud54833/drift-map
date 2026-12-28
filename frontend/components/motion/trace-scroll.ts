import { gsap, loadScrollTrigger } from "@/lib/motion/gsap-config";

export function watchTrace(el: HTMLElement, step: (index:number)=>void) {
  const mm = gsap.matchMedia();
  let active = true;
  void loadScrollTrigger().then(trigger => {
    if (!active) return;
    mm.add("(min-width: 900px) and (min-height: 690px) and (prefers-reduced-motion: no-preference)", () => {
      let previous = -1;
      trigger.create({
        trigger: el, start: "top 28%", end: "bottom 74%",
        onUpdate({progress}) {
          const index = Math.min(7,Math.floor(progress*8));
          if (index === previous) return;
          previous = index;
          if (!el.contains(document.activeElement) || !document.activeElement?.matches(":focus-visible")) step(index);
        },
      });
    });
  }).catch(() => mm.revert());
  return () => {active=false; mm.revert();};
}
