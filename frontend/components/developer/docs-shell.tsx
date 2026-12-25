"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, Braces, Code2, Menu, Plug, Terminal, X } from "lucide-react";
import { PageMotion } from "@/components/motion/page-motion";
import { ensureGsapCore, gsap, useGSAP } from "@/lib/motion/gsap-config";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";
import { getDocsByGroup } from "@/lib/developer/docs-content";

const QUICK_LINKS = [
  { href: "/docs", label: "Overview", icon: BookOpen },
  { href: "/docs/playground", label: "Playground", icon: Code2 },
  { href: "/docs/api-reference", label: "API Ref", icon: Braces },
  { href: "/docs/integrations", label: "Integrations", icon: Plug },
  { href: "/docs/cli", label: "CLI", icon: Terminal },
  { href: "/docs/sdk/javascript", label: "JS / TS", icon: Code2 },
] as const;

export function DocsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/docs";
  const [query, setQuery] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const groups = useMemo(() => getDocsByGroup(), []);

  useGSAP(
    () => {
      if (!drawerOpen || !sidebarRef.current || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
      ensureGsapCore();
      gsap.fromTo(
        sidebarRef.current,
        { opacity: 0, y: -6 },
        { opacity: 1, y: 0, duration: 0.22, ease: MOTION_EASE.primary, clearProps: "transform,opacity" },
      );
    },
    { dependencies: [drawerOpen] },
  );
  const totalGuides = useMemo(() => groups.reduce((sum, g) => sum + g.articles.length, 0), [groups]);

  const filteredGroups = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return groups;
    return groups
      .map(({ group, articles }) => ({
        group,
        articles: articles.filter(
          (article) =>
            article.title.toLowerCase().includes(normalized) ||
            article.lead.toLowerCase().includes(normalized) ||
            article.slug.toLowerCase().includes(normalized) ||
            group.toLowerCase().includes(normalized),
        ),
      }))
      .filter((entry) => entry.articles.length > 0);
  }, [groups, query]);

  return (
    <div className="dm-docs-shell">
      <div className="dm-docs-mobile-bar">
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-[#d4d4dc]">DriftMap Docs</span>
        <button
          type="button"
          className="dm-docs-pill-btn inline-flex items-center gap-1.5"
          aria-expanded={drawerOpen}
          aria-controls="dm-docs-sidebar-nav"
          onClick={() => setDrawerOpen((prev) => !prev)}
        >
          {drawerOpen ? <X size={14} aria-hidden /> : <Menu size={14} aria-hidden />}
          <span>{drawerOpen ? "Close menu" : "Browse docs"}</span>
        </button>
      </div>

      <aside ref={sidebarRef} id="dm-docs-sidebar-nav" className="dm-docs-sidebar" data-open={drawerOpen} aria-label="Documentation navigation">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={`Search ${totalGuides} guides…`}
          aria-label="Search documentation"
          className="dm-docs-search"
        />

        <nav className="dm-docs-tools" aria-label="Developer tools">
          {QUICK_LINKS.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              onClick={() => setDrawerOpen(false)}
            >
              <Icon size={13} aria-hidden />
              <span>{label}</span>
            </Link>
          ))}
        </nav>

        <nav aria-label="Documentation articles">
          {filteredGroups.length === 0 ? (
            <p className="px-2 py-4 text-xs text-[#8f8f99]">No guides match “{query}”.</p>
          ) : (
            filteredGroups.map(({ group, articles }) => (
              <div key={group} className="dm-docs-group">
                <div className="dm-docs-group-label">{group}</div>
                <ul className="dm-docs-nav-list">
                  {articles.map((article) => (
                    <li key={article.href}>
                      <Link
                        href={article.href}
                        aria-current={pathname === article.href ? "page" : undefined}
                        onClick={() => setDrawerOpen(false)}
                      >
                        {article.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </nav>
      </aside>

      <main className="dm-docs-main">
        <PageMotion key={pathname} variant="docs">{children}</PageMotion>
      </main>
    </div>
  );
}
