"use client";

import { MarketingScroll, marketingRoute } from "@/components/motion/marketing-scroll";
import { NotificationCenter } from "@/components/billing/inbox";
import { PanelsTopLeft, Terminal, Search, Download, CodeXml } from "lucide-react";
import { ControlDisclosure } from "./control-disclosure";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { DriftAudioSynth } from "@/lib/driftmap/audio-synth";
import { DriftMapLogo } from "@/components/brand/driftmap-logo";
import { enter, placeIndicator } from "@/lib/motion/native";
import { useSpatialUIStore } from "@/stores/spatial-ui-store";

/* --------------------------------------------------------------------------
 * DriftMap mark — transparent isometric Cartographic Shift emblem
 * ------------------------------------------------------------------------ */

export function DriftMapMark({ className = "shrink-0" }: { className?: string }) {
  return <DriftMapLogo size={24} className={className} />;
}

/* --------------------------------------------------------------------------
 * Audio synthesizer toggle with animated equaliser bars
 * ------------------------------------------------------------------------ */

function AudioSynthToggle() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => DriftAudioSynth.subscribe(setEnabled), []);

  return (
    <button
      type="button"
      id="audio-synth-toggle"
      onClick={() => setEnabled(DriftAudioSynth.toggle())}
      aria-pressed={enabled}
      title="Toggle Web Audio API micro-synthesizer (muted by default)"
      className={`h-8 px-2.5 rounded-lg text-xs font-mono whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 bg-white/[0.03] hover:bg-white/[0.07] border transition-all ${
        enabled ? "border-emerald-500/40 text-white eq-active" : "border-white/[0.08] text-[#9496A1] hover:text-white"
      }`}
    >
      <span id="audio-synth-icon" className="inline-flex items-center shrink-0">
        {enabled ? (
          <svg className="w-3.5 h-3.5 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          </svg>
        ) : (
          <svg className="w-3.5 h-3.5 text-[#9496A1]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <line x1="23" y1="9" x2="17" y2="15" />
            <line x1="17" y1="9" x2="23" y2="15" />
          </svg>
        )}
      </span>
      <span id="audio-synth-label" className="whitespace-nowrap">{enabled ? "FX On" : "FX Off"}</span>
      <span
        id="audio-eq-bars"
        aria-hidden="true"
        className={`${enabled ? "inline-flex" : "hidden"} items-end gap-0.5 h-3 shrink-0`}
      >
        <span className="eq-1 w-0.5 bg-emerald-400 rounded-full" />
        <span className="eq-2 w-0.5 bg-sky-400 rounded-full" />
        <span className="eq-3 w-0.5 bg-rose-500 rounded-full" />
      </span>
    </button>
  );
}

/* --------------------------------------------------------------------------
 * Header
 * ------------------------------------------------------------------------ */

const sections = [
  ["inspector", "Interactive demo"], ["product-tour", "Product tour"], ["how", "How it works"],
  ["capabilities", "CLI & GitHub Actions"], ["team", "Team CI Cloud"], ["limits", "Limitations"], ["faq", "FAQ"],
] as const;

export function SiteHeader({ billing = true }: { billing?: boolean } = {}) {
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const openCommand = useSpatialUIStore(state => state.openCommandPalette);
  const openModal = useSpatialUIStore(state => state.openModal);
  const setCenterMode = useSpatialUIStore(state => state.setCenterMode);
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const hasPlacedRef = useRef(false);

  const headerRef = useRef<HTMLElement>(null);
  const marketing = marketingRoute(pathname);
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el || !marketing) return;
    const sync = () => el.toggleAttribute("data-raised", scrollY > 12);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    const cancel = enter(el, { transform: "translateY(-9px)", opacity: .55 }, 460);
    return () => {
      cancel?.();
      window.removeEventListener("scroll", sync);
      el.removeAttribute("data-raised");
    };
  }, [marketing]);

  useLayoutEffect(() => {
      const nav = navRef.current;
      const pill = indicatorRef.current;
      if (!nav || !pill) return;

      const measureAndPlace = (animate: boolean) => {
        const activeLink =
          nav.querySelector<HTMLElement>(':scope > a[aria-current="page"]') ??
          nav.querySelector<HTMLElement>(":scope > details:has([aria-current]) > summary");

        if (!activeLink || activeLink.offsetParent === null) {
          pill.style.opacity = "0";
          nav.classList.remove("has-glide-indicator");
          return;
        }

        const navRect = nav.getBoundingClientRect();
        const itemRect = activeLink.getBoundingClientRect();
        const x = itemRect.left - navRect.left;
        const width = itemRect.width;
        nav.classList.add("has-glide-indicator");
        placeIndicator(pill, x, width, animate && hasPlacedRef.current, 280);
        hasPlacedRef.current = true;
      };

      measureAndPlace(true);

      const observer = new ResizeObserver(() => measureAndPlace(false));
      observer.observe(nav);
      return () => observer.disconnect();
  }, [pathname]);

  if (pathname === "/signin" || pathname === "/signup") return null;

  return (
    <header ref={headerRef} className="dm-navbar">
      {marketing && <MarketingScroll path={pathname} />}
      <Link href="/" aria-label="DriftMap home" className="dm-brand"><DriftMapLogo size={33} /><span>DriftMap</span></Link>
      <nav ref={navRef} className="dm-switch" aria-label="Application">
        <Link href="/" aria-current={pathname === "/" ? "page" : undefined}><PanelsTopLeft aria-hidden size={14} />Home</Link>
        <Link href="/workbench" aria-current={pathname === "/workbench" ? "page" : undefined}><Terminal aria-hidden size={14} /><span>Workbench</span></Link>
        <Link href="/docs" aria-current={pathname?.startsWith("/docs") ? "page" : undefined}>Docs</Link>
        <Link href="/pricing" aria-current={pathname === "/pricing" ? "page" : undefined}>Pricing</Link>
        <ControlDisclosure label="Downloads">
          <Link href="/downloads/vscode" aria-current={pathname === "/downloads/vscode" ? "page" : undefined}><CodeXml size={16} aria-hidden />VS Code Extension</Link>
          <Link href="/downloads/cli" aria-current={pathname === "/downloads/cli" ? "page" : undefined}><Terminal size={16} aria-hidden />Command Line Interface</Link>
          <Link href="/downloads" aria-current={pathname === "/downloads" ? "page" : undefined}><Download size={16} aria-hidden />All Downloads</Link>
        </ControlDisclosure>
        <span ref={indicatorRef} className="dm-switch-indicator" aria-hidden="true" />
      </nav>
      <div className="dm-nav-tools">
        <button type="button" className="dm-command" onClick={openCommand} aria-label="Open command palette" aria-keyshortcuts="Control+K Meta+K">
          <Search size={15} aria-hidden="true" /><span>Commands</span><kbd>Ctrl / ⌘ K</kbd>
        </button>
        <ControlDisclosure label="More">
          {status === "authenticated" && (
            <Link className="dm-mobile-resource" href="/docs">Docs</Link>
          )}
          <Link className="dm-mobile-resource" href="/pricing">Pricing</Link>
          <Link className="dm-mobile-downloads" href="/downloads"><Download size={15} aria-hidden />Downloads</Link>
          {sections.map(([id, label]) => <Link key={id} href={"/#" + id}>{label}</Link>)}
          <button type="button" className="dm-compact-commands" onClick={openCommand}>Commands</button>
          <AudioSynthToggle />
          <button type="button" onClick={() => openModal("shortcuts")}>Keyboard shortcuts</button>
          <button type="button" onClick={() => openModal("tokens")}>Design tokens</button>
        </ControlDisclosure>
        {status === "authenticated" && billing && session?.user?.id && (
          <NotificationCenter key={session.user.id} />
        )}
        {status === "authenticated" ? (
          <ControlDisclosure label="Account">
            <span className="dm-account-name truncate">{session?.user?.email ?? session?.user?.name}</span>
            {billing && <>
              <Link href="/billing#subscription">My subscription</Link>
              <Link href="/billing#usage">Usage and limits</Link>
              <Link href="/billing">Billing</Link>
              <Link href="/pricing">Upgrade plan</Link>
              <Link href="/billing#credentials">API credentials</Link>
            </>}
            <Link href="/account">Account settings</Link>
            <Link href="/settings/developer-access">Developer access</Link>
            <button type="button" disabled={signingOut} onClick={() => {
              setSigningOut(true);
              void signOut({ redirectTo: "/workbench" }).finally(() => setSigningOut(false));
            }}>{signingOut ? "Signing out…" : "Sign out"}</button>
          </ControlDisclosure>
        ) : <Link className="dm-signin" href="/signin">Sign in</Link>}
        {pathname !== "/workbench" && <Link href="/workbench" className="dm-open" onClick={() => setCenterMode("table")}>Open workbench →</Link>}
      </div>
    </header>
  );
}
