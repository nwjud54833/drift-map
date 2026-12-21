import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin/access";
import { ADMIN_PAGE_ROBOTS, maskEmail } from "@/lib/admin/helpers";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin · DriftMap",
  robots: ADMIN_PAGE_ROBOTS,
};

const ADMIN_NAV_ITEMS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/analytics", label: "Analytics" },
  { href: "/admin/ai", label: "Intelligence" },
  { href: "/admin/monitors", label: "Monitors" },
  { href: "/admin/commerce", label: "Subscriptions" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/workspaces", label: "Workspaces" },
  { href: "/admin/early-access", label: "Early access" },
  { href: "/admin/health", label: "Health" },
] as const;

export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const admin = await requireAdmin();

  return (
    <div className="min-h-screen bg-[#050505] text-[#F4F4F6] overflow-x-hidden">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-7 flex flex-col lg:flex-row gap-6 min-w-0">
        <aside className="lg:w-56 lg:shrink-0">
          <div className="obsidian-card rounded-2xl border border-white/[0.08] bg-[#090909] p-4 space-y-4">
            <div className="space-y-1 border-b border-white/[0.08] pb-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-white">
                DriftMap Admin
              </div>
              <div className="font-mono text-[11px] text-[#9496A1] truncate">
                Admin · {maskEmail(admin.email)}
              </div>
            </div>

            <nav aria-label="Admin sections" className="flex flex-row flex-wrap lg:flex-col gap-1.5">
              {ADMIN_NAV_ITEMS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 font-mono text-xs text-[#D4D4DA] transition-colors hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
        </aside>

        <section className="flex-1 min-w-0 space-y-6">{children}</section>
      </div>
    </div>
  );
}
