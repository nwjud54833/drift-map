import { IntegrationsClient } from "@/components/developer/integrations-client";
import { SEO_METADATA } from "@/lib/seo/metadata";

export const metadata = SEO_METADATA.docsIntegrations;

export default function DocsIntegrationsPage() {
  return <IntegrationsClient />;
}
