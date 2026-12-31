import type { Metadata } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./tokens.css";
import "./globals.css";
import "./primitives.css";
import "./spinkit.css";
import "./workbench.css";
import "./landing-v4.css";
import "./product.css";
import "./studio.css";
import "./commercial.css";
import "./developer.css";
import "./motion.css";
import "./cinema.css";
import { Providers } from "./providers";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { dashboardEnabled } from "@/lib/saas/rollout";
import { ObsidianShell } from "@/components/driftmap/obsidian-shell";

// Only pages with visible display headings need the extra font.
const displayFont = localFont({
  src: "./fonts/space-grotesk-latin.woff2",
  variable: "--font-space-grotesk",
  weight: "300 700",
  display: "swap",
  preload: false,
});

/**
 * Pre-paint theme resolution. Runs in the document head before the first paint
 * so an explicitly chosen theme never flashes the wrong colours. It only adds
 * the attribute; the CSS default (system) applies when nothing is stored. Every
 * step is guarded because localStorage throws in some privacy modes.
 *
 * `class="dark"` stays on <html> unconditionally — the Obsidian surface is the
 * product's visual identity, and it is what makes `dark:` variants and the
 * `.dark` Tailwind strategy resolve. `data-theme` still selects which *token
 * set* the legacy light/dark stylesheets use.
 */
const themeInitScript = `(function(){try{var k="driftmap.theme";var v=localStorage.getItem(k);if(v==="light"||v==="dark"){document.documentElement.setAttribute("data-theme",v);}else if(v==="system"){document.documentElement.removeAttribute("data-theme");}}catch(e){}})();`;

export const metadata: Metadata = {
  metadataBase: new URL("https://driftmap.in"),
  title: "DriftMap API Contract Testing",
  description: "Compare JSON payloads and OpenAPI 3.0 or 3.1 contracts. DriftMap infers schemas, classifies compatibility changes, and supports browser review and CI.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "DriftMap",
    title: "DriftMap — API Contract Review",
    description: "See breaking, warning, safe, and informational API changes before they reach production.",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "DriftMap semantic API contract review: breaking, warning, safe, and info" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "DriftMap — API Contract Review",
    description: "Catch breaking API drift with four-tier semantic contract analysis.",
    images: ["/opengraph-image"],
  },
  icons: {
    icon: [
      { url: "/logos/driftmap-icon.svg", type: "image/svg+xml" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

// A per-request CSP nonce requires dynamic rendering so Next.js can attach it
// to its inline bootstrap scripts instead of serving nonce-less prerendered HTML.
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="en" className="dark scroll-smooth" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className={`${GeistSans.variable} ${GeistMono.variable} ${displayFont.variable} obsidian-surface min-h-screen flex flex-col selection:bg-white/20 selection:text-white`}>
        <ThemeProvider>
          <Providers>
            <ObsidianShell billing={dashboardEnabled()}>{children}</ObsidianShell>
          </Providers>
        </ThemeProvider>
      </body>
    </html>
  );
}
