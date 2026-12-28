"use client";

import { useEffect, useRef } from "react";
import { MOTION_MEDIA } from "@/lib/motion/presets";

export function SilverNet() {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = holder.current;
    if (!host || !("IntersectionObserver" in window)) return;
    const media = matchMedia(MOTION_MEDIA.allowed + " and (min-width: 960px) and (pointer: fine)");
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    if ((nav.deviceMemory ?? 8) <= 4 || nav.hardwareConcurrency <= 4 || nav.connection?.saveData) return;
    let active = true, visible = false, loading = false, failed = false;
    let engine: ReturnType<typeof import("./net-renderer").mountNet> | undefined;
    function fallback() {
      failed = true;
      engine?.dispose();
      engine = undefined;
    }
    async function sync() {
      if (!active || failed) return;
      if (!media.matches) {
        engine?.dispose();
        engine = undefined;
        return;
      }
      if (!visible || document.hidden) { engine?.pause(); return; }
      if (engine) { engine.play(); return; }
      if (loading) return;
      loading = true;
      try {
        const { mountNet } = await import("./net-renderer");
        if (active && visible && !document.hidden && media.matches) {
          engine = mountNet(host!, fallback);
          engine.play();
        }
      } catch { fallback(); }
      finally { loading = false; }
    }
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; void sync(); });
    observer.observe(host);
    media.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      active = false;
      observer.disconnect();
      media.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      engine?.dispose();
    };
  }, []);
  return <div className="dm-sky" aria-hidden="true" ref={holder}>
    <svg viewBox="0 0 900 320" fill="none" preserveAspectRatio="xMidYMid slice">
      <path d="M40 183 170 74 332 131 450 51 604 88 748 34 890 118M170 74 216 194 332 131 485 173 450 51M485 173 604 88 723 156 748 34M332 131 260 37 170 74" stroke="white" strokeOpacity=".24"/>
      {[[170,74],[332,131],[450,51],[604,88],[748,34],[485,173],[723,156],[216,194]].map(([x,y])=><circle key={x} cx={x} cy={y} r="2" fill="white"/>)}
    </svg>
  </div>;
}
