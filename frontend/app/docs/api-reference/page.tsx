import { ApiReferenceClient } from "@/components/developer/api-reference-client";
import { SEO_METADATA } from "@/lib/seo/metadata";

export const metadata = SEO_METADATA.docsApiReference;

export default function DocsApiReferencePage() {
  return <ApiReferenceClient />;
}
