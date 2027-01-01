import Link from "next/link";
import {Stack} from "./stack";
import "./stack.css";
import { PageMotion } from "@/components/motion/page-motion";
import { pageMetadata } from "@/lib/seo/metadata";
import { Catalog } from "../downloads/catalog";
import "../downloads/downloads.css";
import "../downloads/catalog.css";

export const metadata = pageMetadata({
  title: "Developer Integrations & SDKs | DriftMap",
  description:
    "Install local developer tools, connect an MCP client or run API contract comparisons in GitHub Actions with DriftMap.",
  canonical: "/integrations",
});
export default function Integrations() {
  return (
    <PageMotion variant="marketing">
      <main className="dm-downloads">
        <header className="dl-intro">
          <div className="dl-label">Developer integrations</div>
          <h1>One engine. Your workflow.</h1>
          <p>
            Start with two order responses. Inspect the missing currency field
            locally, then use the same comparison in a pull request.
          </p>
        </header>
        <Stack />
        <Catalog full />
        <footer>
          <Link href="/downloads">Downloads</Link>
          <Link href="/integrations/mcp">MCP setup</Link>
          <Link href="/docs/integrations">CI and webhooks</Link>
          <Link href="/privacy">Privacy</Link>
        </footer>
      </main>
    </PageMotion>
  );
}
