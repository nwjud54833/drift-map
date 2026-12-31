import Link from "next/link";
import { PageMotion } from "@/components/motion/page-motion";
import "./downloads.css";
import "./catalog.css";

export default function DownloadsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <PageMotion variant="marketing">
      <main className="dm-downloads">
        {children}
        <footer>
          <Link href="/downloads">Downloads</Link>
          <Link href="/docs">Documentation</Link>
          <a href="/downloads/SHA256SUMS.txt" download>
            SHA-256 checksums
          </a>
          <Link href="/privacy">Privacy</Link>
        </footer>
      </main>
    </PageMotion>
  );
}
