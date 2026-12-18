import { PlaygroundClient } from "@/components/developer/playground-client";
import { SEO_METADATA } from "@/lib/seo/metadata";

export const metadata = SEO_METADATA.docsPlayground;

export default function DocsPlaygroundPage() {
  return <PlaygroundClient />;
}
